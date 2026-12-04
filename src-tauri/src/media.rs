use serde::Serialize;
use std::cmp::Ordering;
use std::fs;
use std::path::{Path, PathBuf};
use std::time::UNIX_EPOCH;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum MediaKind {
    Image,
    Video,
    Audio,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct MediaItem {
    pub path: String,
    pub name: String,
    pub extension: String,
    pub kind: MediaKind,
    pub mime: String,
    pub size: u64,
    pub modified_ms: u64,
    pub created_ms: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct DirectoryScanResult {
    pub directory: String,
    pub selected_path: Option<String>,
    pub items: Vec<MediaItem>,
}

/// Classifies a lowercase file extension into its supported media kind and MIME type.
pub fn classify_extension(ext: &str) -> Option<(MediaKind, &'static str)> {
    match ext {
        "jpg" | "jpeg" => Some((MediaKind::Image, "image/jpeg")),
        "png" => Some((MediaKind::Image, "image/png")),
        "webp" => Some((MediaKind::Image, "image/webp")),
        "gif" => Some((MediaKind::Image, "image/gif")),
        "avif" => Some((MediaKind::Image, "image/avif")),
        "svg" => Some((MediaKind::Image, "image/svg+xml")),
        "bmp" => Some((MediaKind::Image, "image/bmp")),
        "ico" => Some((MediaKind::Image, "image/x-icon")),
        "tif" | "tiff" => Some((MediaKind::Image, "image/tiff")),
        "heic" | "heif" => Some((MediaKind::Image, "image/heic")),
        "mp4" | "m4v" => Some((MediaKind::Video, "video/mp4")),
        "mov" => Some((MediaKind::Video, "video/quicktime")),
        "webm" => Some((MediaKind::Video, "video/webm")),
        "mkv" => Some((MediaKind::Video, "video/x-matroska")),
        "ogv" => Some((MediaKind::Video, "video/ogg")),
        "mp3" => Some((MediaKind::Audio, "audio/mpeg")),
        "flac" => Some((MediaKind::Audio, "audio/flac")),
        "wav" => Some((MediaKind::Audio, "audio/wav")),
        "m4a" | "aac" => Some((MediaKind::Audio, "audio/mp4")),
        "ogg" | "opus" => Some((MediaKind::Audio, "audio/ogg")),
        _ => None,
    }
}

/// Natural numeric-aware comparison (e.g. "img2.png" < "img10.png").
pub fn natural_cmp(left: &str, right: &str) -> Ordering {
    let mut left_chars = left.chars().peekable();
    let mut right_chars = right.chars().peekable();

    while let (Some(&lc), Some(&rc)) = (left_chars.peek(), right_chars.peek()) {
        if lc.is_ascii_digit() && rc.is_ascii_digit() {
            let lnum = take_number(&mut left_chars);
            let rnum = take_number(&mut right_chars);
            match lnum.cmp(&rnum) {
                Ordering::Equal => continue,
                ord => return ord,
            }
        }
        let l_low = lc.to_ascii_lowercase();
        let r_low = rc.to_ascii_lowercase();
        match l_low.cmp(&r_low) {
            Ordering::Equal => {
                left_chars.next();
                right_chars.next();
            }
            ord => return ord,
        }
    }
    left_chars.next().is_some().cmp(&right_chars.next().is_some())
}

fn take_number(chars: &mut std::iter::Peekable<std::str::Chars<'_>>) -> u128 {
    let mut value: u128 = 0;
    while let Some(&ch) = chars.peek() {
        if let Some(digit) = ch.to_digit(10) {
            value = value.saturating_mul(10).saturating_add(digit as u128);
            chars.next();
        } else {
            break;
        }
    }
    value
}

fn system_time_to_ms(time: std::io::Result<std::time::SystemTime>) -> u64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

fn build_media_item(path: &Path) -> Option<MediaItem> {
    let name = path.file_name()?.to_str()?.to_string();
    if name.starts_with('.') {
        return None;
    }
    let ext = path.extension()?.to_str()?.to_ascii_lowercase();
    let (kind, mime) = classify_extension(&ext)?;
    let meta = fs::metadata(path).ok()?;
    if !meta.is_file() {
        return None;
    }
    Some(MediaItem {
        path: path.to_string_lossy().into_owned(),
        name,
        extension: ext,
        kind,
        mime: mime.to_string(),
        size: meta.len(),
        modified_ms: system_time_to_ms(meta.modified()),
        created_ms: system_time_to_ms(meta.created()),
    })
}

/// Scans the directory containing `target_path` (or `target_path` itself if it is a directory).
pub fn scan_directory_for_target(target_path: &str) -> Result<DirectoryScanResult, String> {
    let raw = PathBuf::from(target_path);
    let canonical = fs::canonicalize(&raw)
        .map_err(|err| format!("Failed to resolve path '{}': {}", target_path, err))?;

    let (dir_path, selected) = if canonical.is_dir() {
        (canonical, None)
    } else {
        let parent = canonical
            .parent()
            .ok_or_else(|| "Target file has no parent directory".to_string())?
            .to_path_buf();
        (parent, Some(canonical.to_string_lossy().into_owned()))
    };

    let entries = fs::read_dir(&dir_path)
        .map_err(|err| format!("Failed to read directory '{}': {}", dir_path.display(), err))?;

    let mut items: Vec<MediaItem> = entries
        .filter_map(|entry| entry.ok())
        .filter_map(|entry| build_media_item(&entry.path()))
        .collect();

    items.sort_by(|a, b| natural_cmp(&a.name, &b.name));

    let selected_path = selected.or_else(|| items.first().map(|item| item.path.clone()));

    Ok(DirectoryScanResult {
        directory: dir_path.to_string_lossy().into_owned(),
        selected_path,
        items,
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn natural_sort_handles_numbers() {
        assert_eq!(natural_cmp("photo2.jpg", "photo10.jpg"), Ordering::Less);
        assert_eq!(natural_cmp("IMG_100.png", "IMG_20.png"), Ordering::Greater);
        assert_eq!(natural_cmp("Track01.mp3", "track1.mp3"), Ordering::Equal);
    }

    #[test]
    fn classifies_multimedia_extensions() {
        assert_eq!(classify_extension("webp"), Some((MediaKind::Image, "image/webp")));
        assert_eq!(classify_extension("mp4"), Some((MediaKind::Video, "video/mp4")));
        assert_eq!(classify_extension("flac"), Some((MediaKind::Audio, "audio/flac")));
        assert_eq!(classify_extension("txt"), None);
    }
}
