mod clipboard;
mod commands;
mod media;
mod server;

use commands::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

fn extract_cli_path() -> Option<String> {
    std::env::args()
        .skip(1)
        .find(|arg| !arg.starts_with('-'))
        .filter(|arg| std::path::Path::new(arg).exists())
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let server_info = server::start_media_server().expect("Failed to start Velox media server");
    let initial_path = extract_cli_path();

    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState {
            server: server_info,
            initial_path: Mutex::new(initial_path),
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_server_info,
            commands::take_initial_path,
            commands::scan_directory,
            commands::copy_text_to_clipboard,
            commands::copy_file_to_clipboard,
            commands::copy_image_to_clipboard,
            commands::copy_png_base64_to_clipboard,
            commands::reveal_in_finder,
            commands::open_with_default,
            commands::move_to_trash,
        ])
        .build(tauri::generate_context!())
        .expect("Failed to build Velox Tauri application");

    app.run(|app_handle, event| {
        #[cfg(target_os = "macos")]
        if let tauri::RunEvent::Opened { urls } = event {
            if let Some(first_url) = urls.first() {
                if let Ok(path_buf) = first_url.to_file_path() {
                    let path_str = path_buf.to_string_lossy().into_owned();
                    if let Some(state) = app_handle.try_state::<AppState>() {
                        if let Ok(mut guard) = state.initial_path.lock() {
                            *guard = Some(path_str.clone());
                        }
                    }
                    let _ = app_handle.emit("velox:open-path", path_str);
                }
            }
        }
    });
}
