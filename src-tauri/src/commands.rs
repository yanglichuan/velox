use crate::clipboard;
use crate::media::{self, DirectoryScanResult};
use crate::server::ServerInfo;
use std::sync::Mutex;
use tauri::State;

pub struct AppState {
    pub server: ServerInfo,
    pub initial_path: Mutex<Option<String>>,
}

#[tauri::command]
pub fn get_server_info(state: State<'_, AppState>) -> ServerInfo {
    state.server.clone()
}

#[tauri::command]
pub fn take_initial_path(state: State<'_, AppState>) -> Option<String> {
    state.initial_path.lock().ok().and_then(|mut guard| guard.take())
}

#[tauri::command]
pub fn scan_directory(target_path: String) -> Result<DirectoryScanResult, String> {
    media::scan_directory_for_target(&target_path)
}

#[tauri::command]
pub fn copy_text_to_clipboard(text: String) -> Result<(), String> {
    clipboard::copy_text(&text)
}

#[tauri::command]
pub fn copy_file_to_clipboard(path: String) -> Result<(), String> {
    clipboard::copy_file_reference(&path)
}

#[tauri::command]
pub fn copy_image_to_clipboard(path: String) -> Result<(), String> {
    clipboard::copy_image_pixels(&path)
}

#[tauri::command]
pub fn copy_png_base64_to_clipboard(png_base64: String) -> Result<(), String> {
    clipboard::copy_png_base64(&png_base64)
}

#[tauri::command]
pub fn reveal_in_finder(path: String) -> Result<(), String> {
    clipboard::reveal_in_finder(&path)
}

#[tauri::command]
pub fn open_with_default(path: String) -> Result<(), String> {
    clipboard::open_with_default(&path)
}

#[tauri::command]
pub fn move_to_trash(path: String) -> Result<(), String> {
    clipboard::move_to_trash(&path)
}
