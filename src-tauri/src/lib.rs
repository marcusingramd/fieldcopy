//! The Fieldcopy app: the site's decoder and logbook with sound and decoding in native code.

mod files;
mod listen;
mod outbox;
mod sound;

#[derive(serde::Serialize)]
struct Device {
    version: String,
    os: &'static str,
    arch: &'static str,
}

#[tauri::command]
fn device(app: tauri::AppHandle) -> Device {
    let version = app.package_info().version.to_string();
    Device { version, os: std::env::consts::OS, arch: std::env::consts::ARCH }
}

/// Fills the screen, or stops if it does unless told what to do.
#[tauri::command]
fn full_screen(window: tauri::WebviewWindow, on: Option<bool>) {
    let on = on.unwrap_or_else(|| !window.is_fullscreen().unwrap_or(false));
    let _ = window.set_fullscreen(on);
}

pub fn run() {
    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_fs::init())
        .plugin(tauri_plugin_opener::init())
        .manage(listen::Listener::default())
        .manage(sound::Open::default())
        .invoke_handler(tauri::generate_handler![
            listen::load,
            listen::slow_modes,
            listen::configure,
            listen::unload,
            listen::inputs,
            listen::start,
            listen::stop,
            listen::record,
            listen::take,
            listen::read,
            files::save,
            files::open_link,
            device,
            full_screen,
        ])
        .run(tauri::generate_context!())
        .expect("the app could not start");
}
