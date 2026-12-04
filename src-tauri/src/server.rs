use crate::media::{classify_extension, MediaKind};
use percent_encoding::percent_decode_str;
use serde::Serialize;
use std::collections::hash_map::DefaultHasher;
use std::fs::{self, File};
use std::hash::{Hash, Hasher};
use std::io::{BufRead, BufReader, Read, Seek, SeekFrom, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::Arc;
use std::thread;
use std::time::UNIX_EPOCH;

const STREAM_CHUNK_BYTES: usize = 256 * 1024;
const SMALL_IMAGE_THRESHOLD_BYTES: u64 = 180 * 1024;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ServerInfo {
    pub port: u16,
    pub token: String,
}

/// Starts a lightweight local HTTP/1.1 Range-capable media and thumbnail server on 127.0.0.1.
pub fn start_media_server() -> Result<ServerInfo, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|err| format!("Failed to bind local media server: {}", err))?;
    let port = listener
        .local_addr()
        .map_err(|err| format!("Failed to read server address: {}", err))?
        .port();
    let token = generate_session_token(port);
    let shared_token = Arc::new(token.clone());

    thread::spawn(move || {
        for stream in listener.incoming().flatten() {
            let tok = Arc::clone(&shared_token);
            thread::spawn(move || {
                let _ = handle_connection(stream, &tok);
            });
        }
    });

    Ok(ServerInfo { port, token })
}

fn generate_session_token(port: u16) -> String {
    let mut hasher = DefaultHasher::new();
    port.hash(&mut hasher);
    std::process::id().hash(&mut hasher);
    if let Ok(dur) = std::time::SystemTime::now().duration_since(UNIX_EPOCH) {
        dur.as_nanos().hash(&mut hasher);
    }
    format!("{:016x}", hasher.finish())
}

fn handle_connection(mut stream: TcpStream, expected_token: &str) -> std::io::Result<()> {
    let mut reader = BufReader::new(stream.try_clone()?);
    let mut request_line = String::new();
    if reader.read_line(&mut request_line)? == 0 {
        return Ok(());
    }

    let mut range_header: Option<String> = None;
    loop {
        let mut line = String::new();
        let bytes = reader.read_line(&mut line)?;
        if bytes == 0 || line == "\r\n" || line == "\n" {
            break;
        }
        if let Some((key, value)) = line.split_once(':') {
            if key.trim().eq_ignore_ascii_case("range") {
                range_header = Some(value.trim().to_string());
            }
        }
    }

    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("");
    let target = parts.next().unwrap_or("");

    if method == "OPTIONS" {
        return write_cors_preflight(&mut stream);
    }
    if method != "GET" && method != "HEAD" {
        return write_status(&mut stream, "405 Method Not Allowed", "Method Not Allowed");
    }

    let (route, query) = target.split_once('?').unwrap_or((target, ""));
    let token = extract_query_param(query, "token").unwrap_or_default();
    if token != expected_token {
        return write_status(&mut stream, "403 Forbidden", "Forbidden");
    }

    let raw_path = match extract_query_param(query, "path") {
        Some(path) if !path.is_empty() => path,
        _ => return write_status(&mut stream, "400 Bad Request", "Missing path"),
    };

    let file_path = PathBuf::from(&raw_path);
    if !file_path.is_file() {
        return write_status(&mut stream, "404 Not Found", "File not found");
    }

    let ext = file_path
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    let Some((kind, mime)) = classify_extension(&ext) else {
        return write_status(&mut stream, "415 Unsupported Media Type", "Unsupported");
    };

    match route {
        "/media" => serve_file(&mut stream, &file_path, mime, range_header.as_deref(), method == "HEAD"),
        "/thumb" => serve_thumbnail(&mut stream, &file_path, kind, mime, &ext, method == "HEAD"),
        _ => write_status(&mut stream, "404 Not Found", "Unknown endpoint"),
    }
}

fn extract_query_param(query: &str, key: &str) -> Option<String> {
    for pair in query.split('&') {
        if let Some((k, v)) = pair.split_once('=') {
            if k == key {
                return percent_decode_str(v).decode_utf8().ok().map(|s| s.into_owned());
            }
        }
    }
    None
}

fn serve_thumbnail(
    stream: &mut TcpStream,
    path: &Path,
    kind: MediaKind,
    mime: &str,
    ext: &str,
    head_only: bool,
) -> std::io::Result<()> {
    if kind != MediaKind::Image {
        return write_status(stream, "404 Not Found", "No thumbnail");
    }

    let meta = fs::metadata(path)?;
    let is_passthrough = matches!(ext, "svg" | "gif" | "ico" | "webp" | "avif")
        || meta.len() <= SMALL_IMAGE_THRESHOLD_BYTES;

    if is_passthrough {
        return serve_file(stream, path, mime, None, head_only);
    }

    if let Some(thumb_path) = ensure_cached_thumbnail(path, &meta) {
        return serve_file(stream, &thumb_path, "image/jpeg", None, head_only);
    }

    serve_file(stream, path, mime, None, head_only)
}

fn ensure_cached_thumbnail(path: &Path, meta: &fs::Metadata) -> Option<PathBuf> {
    let cache_dir = std::env::temp_dir().join("velox-thumbs");
    fs::create_dir_all(&cache_dir).ok()?;

    let mut hasher = DefaultHasher::new();
    path.to_string_lossy().hash(&mut hasher);
    meta.len().hash(&mut hasher);
    if let Ok(modified) = meta.modified() {
        if let Ok(dur) = modified.duration_since(UNIX_EPOCH) {
            dur.as_millis().hash(&mut hasher);
        }
    }
    let thumb_path = cache_dir.join(format!("{:016x}.jpg", hasher.finish()));
    if thumb_path.is_file() {
        return Some(thumb_path);
    }

    let status = Command::new("/usr/bin/sips")
        .args([
            "-Z",
            "320",
            "-s",
            "format",
            "jpeg",
            "-s",
            "formatOptions",
            "78",
        ])
        .arg(path)
        .arg("--out")
        .arg(&thumb_path)
        .stdout(std::process::Stdio::null())
        .stderr(std::process::Stdio::null())
        .status()
        .ok()?;

    if status.success() && thumb_path.is_file() {
        Some(thumb_path)
    } else {
        None
    }
}

fn parse_byte_range(header: &str, total_len: u64) -> Option<(u64, u64)> {
    let range_spec = header.strip_prefix("bytes=")?;
    let first_range = range_spec.split(',').next()?.trim();
    let (start_str, end_str) = first_range.split_once('-')?;

    if start_str.is_empty() {
        let suffix: u64 = end_str.parse().ok()?;
        let start = total_len.saturating_sub(suffix);
        return Some((start, total_len.saturating_sub(1)));
    }

    let start: u64 = start_str.parse().ok()?;
    if start >= total_len {
        return None;
    }
    let end = if end_str.is_empty() {
        total_len.saturating_sub(1)
    } else {
        end_str.parse::<u64>().ok()?.min(total_len.saturating_sub(1))
    };
    if end < start {
        return None;
    }
    Some((start, end))
}

fn serve_file(
    stream: &mut TcpStream,
    path: &Path,
    mime: &str,
    range_header: Option<&str>,
    head_only: bool,
) -> std::io::Result<()> {
    let mut file = File::open(path)?;
    let total_len = file.metadata()?.len();

    if total_len == 0 {
        let header = format!(
            "HTTP/1.1 200 OK\r\nContent-Type: {}\r\nContent-Length: 0\r\nAccept-Ranges: bytes\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n",
            mime
        );
        return stream.write_all(header.as_bytes());
    }

    let (status_line, start, end) = if let Some(rh) = range_header {
        match parse_byte_range(rh, total_len) {
            Some((s, e)) => ("206 Partial Content", s, e),
            None => {
                let err_resp = format!(
                    "HTTP/1.1 416 Range Not Satisfiable\r\nContent-Range: bytes */{}\r\nConnection: close\r\n\r\n",
                    total_len
                );
                return stream.write_all(err_resp.as_bytes());
            }
        }
    } else {
        ("200 OK", 0, total_len - 1)
    };

    let content_len = end - start + 1;
    let mut headers = format!(
        "HTTP/1.1 {}\r\nContent-Type: {}\r\nContent-Length: {}\r\nAccept-Ranges: bytes\r\nCache-Control: private, max-age=3600\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n",
        status_line, mime, content_len
    );
    if status_line.starts_with("206") {
        headers.push_str(&format!(
            "Content-Range: bytes {}-{}/{}\r\n",
            start, end, total_len
        ));
    }
    headers.push_str("\r\n");
    stream.write_all(headers.as_bytes())?;

    if head_only {
        return Ok(());
    }

    file.seek(SeekFrom::Start(start))?;
    let mut remaining = content_len;
    let mut buffer = vec![0u8; STREAM_CHUNK_BYTES];
    while remaining > 0 {
        let to_read = (remaining as usize).min(buffer.len());
        let read_now = file.read(&mut buffer[..to_read])?;
        if read_now == 0 {
            break;
        }
        stream.write_all(&buffer[..read_now])?;
        remaining -= read_now as u64;
    }
    Ok(())
}

fn write_cors_preflight(stream: &mut TcpStream) -> std::io::Result<()> {
    stream.write_all(
        b"HTTP/1.1 204 No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Methods: GET, HEAD, OPTIONS\r\nAccess-Control-Allow-Headers: Range\r\nConnection: close\r\n\r\n",
    )
}

fn write_status(stream: &mut TcpStream, status: &str, body: &str) -> std::io::Result<()> {
    let response = format!(
        "HTTP/1.1 {}\r\nContent-Type: text/plain\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n{}",
        status,
        body.len(),
        body
    );
    stream.write_all(response.as_bytes())
}
