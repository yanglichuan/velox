use base64::Engine;
use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};

/// Copies plain UTF-8 text to the macOS clipboard via `pbcopy`.
pub fn copy_text(text: &str) -> Result<(), String> {
    let mut child = Command::new("/usr/bin/pbcopy")
        .stdin(Stdio::piped())
        .spawn()
        .map_err(|err| format!("Failed to launch pbcopy: {}", err))?;

    if let Some(mut stdin) = child.stdin.take() {
        stdin
            .write_all(text.as_bytes())
            .map_err(|err| format!("Failed to write to pbcopy: {}", err))?;
    }

    let status = child
        .wait()
        .map_err(|err| format!("Failed waiting for pbcopy: {}", err))?;
    if !status.success() {
        return Err("pbcopy exited with a non-zero status".to_string());
    }
    Ok(())
}

/// Copies a file reference (NSURL / POSIX file) to the macOS clipboard so Cmd+V pastes the file.
pub fn copy_file_reference(path: &str) -> Result<(), String> {
    ensure_existing_path(path)?;
    run_osascript(
        "on run argv\nset the clipboard to (POSIX file (item 1 of argv))\nend run",
        &[path],
    )
}

/// Copies an image file's pixel data as PNG to the macOS clipboard.
pub fn copy_image_pixels(path: &str) -> Result<(), String> {
    let target = ensure_existing_path(path)?;
    let ext = target
        .extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
        .unwrap_or_default();

    if ext == "png" {
        return set_clipboard_png(path);
    }

    let tmp_png = std::env::temp_dir().join(format!("velox-clip-{}.png", std::process::id()));
    let status = Command::new("/usr/bin/sips")
        .args(["-s", "format", "png"])
        .arg(&target)
        .arg("--out")
        .arg(&tmp_png)
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .status()
        .map_err(|err| format!("Failed to convert image with sips: {}", err))?;

    if !status.success() || !tmp_png.is_file() {
        return Err("Unable to convert image to PNG for clipboard".to_string());
    }

    let result = set_clipboard_png(&tmp_png.to_string_lossy());
    let _ = fs::remove_file(&tmp_png);
    result
}

/// Copies a base64-encoded PNG (e.g., video frame snapshot) to the macOS clipboard.
pub fn copy_png_base64(png_base64: &str) -> Result<(), String> {
    let stripped = png_base64
        .strip_prefix("data:image/png;base64,")
        .unwrap_or(png_base64);
    let bytes = base64::engine::general_purpose::STANDARD
        .decode(stripped)
        .map_err(|err| format!("Invalid PNG base64 payload: {}", err))?;

    let tmp_png = std::env::temp_dir().join(format!("velox-frame-{}.png", std::process::id()));
    fs::write(&tmp_png, bytes).map_err(|err| format!("Failed to write temp PNG: {}", err))?;
    let result = set_clipboard_png(&tmp_png.to_string_lossy());
    let _ = fs::remove_file(&tmp_png);
    result
}

/// Reveals the given file or folder in macOS Finder.
pub fn reveal_in_finder(path: &str) -> Result<(), String> {
    ensure_existing_path(path)?;
    let status = Command::new("/usr/bin/open")
        .arg("-R")
        .arg(path)
        .status()
        .map_err(|err| format!("Failed to reveal in Finder: {}", err))?;
    if !status.success() {
        return Err("Finder reveal command failed".to_string());
    }
    Ok(())
}

/// Opens the file using macOS default application.
pub fn open_with_default(path: &str) -> Result<(), String> {
    ensure_existing_path(path)?;
    let status = Command::new("/usr/bin/open")
        .arg(path)
        .status()
        .map_err(|err| format!("Failed to open file: {}", err))?;
    if !status.success() {
        return Err("Default app open command failed".to_string());
    }
    Ok(())
}

/// Safely moves a file to macOS Trash via Finder AppleScript.
pub fn move_to_trash(path: &str) -> Result<(), String> {
    ensure_existing_path(path)?;
    run_osascript(
        "on run argv\ntell application \"Finder\" to delete POSIX file (item 1 of argv)\nend run",
        &[path],
    )
}

fn set_clipboard_png(png_path: &str) -> Result<(), String> {
    run_osascript(
        "on run argv\nset the clipboard to (read (POSIX file (item 1 of argv)) as «class PNGf»)\nend run",
        &[png_path],
    )
}

fn run_osascript(script: &str, args: &[&str]) -> Result<(), String> {
    let output = Command::new("/usr/bin/osascript")
        .arg("-e")
        .arg(script)
        .arg("--")
        .args(args)
        .output()
        .map_err(|err| format!("Failed to run osascript: {}", err))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr);
        return Err(format!("macOS system action failed: {}", stderr.trim()));
    }
    Ok(())
}

fn ensure_existing_path(path: &str) -> Result<PathBuf, String> {
    let p = Path::new(path);
    if !p.exists() {
        return Err(format!("Path does not exist: {}", path));
    }
    Ok(p.to_path_buf())
}
