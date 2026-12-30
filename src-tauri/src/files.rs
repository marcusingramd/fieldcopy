//! Saves files where the user wants them, and opens links in the browser.

use std::io::Write;

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;
use tauri_plugin_fs::{FsExt, OpenOptions};
use tauri_plugin_opener::OpenerExt;

/// Asks where to save a file, given as text or in base64. False if it was cancelled.
#[tauri::command]
pub async fn save(app: AppHandle, name: String, content: String, encoded: bool) -> Result<bool, String> {
    let content = if encoded { STANDARD.decode(content).map_err(|e| e.to_string())? } else { content.into_bytes() };
    let mut dialog = app.dialog().file().set_file_name(&name);
    if let Some((_, extension)) = name.rsplit_once('.') {
        dialog = dialog.add_filter(extension.to_uppercase(), &[extension]);
    }
    let Some(path) = dialog.blocking_save_file() else {
        return Ok(false);
    };
    let mut options = OpenOptions::new();
    options.write(true).create(true).truncate(true);
    let mut file = app.fs().open(path, options).map_err(|e| e.to_string())?;
    file.write_all(&content).map_err(|e| e.to_string())?;
    Ok(true)
}

#[tauri::command]
pub fn open_link(app: AppHandle, url: String) -> Result<(), String> {
    if !url.starts_with("https://") {
        return Err("not a web address".into());
    }
    app.opener().open_url(url, None::<&str>).map_err(|e| e.to_string())
}
