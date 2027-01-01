#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod audio;
mod lyrics;
mod media;
mod overlay;
mod sight;
mod spectrum;

use tauri::{AppHandle, Manager, State, WindowEvent};

#[tauri::command]
fn snapshot(now: State<media::Now>) -> media::Snapshot {
    now.snapshot()
}

// The commands below wait for another app or create a window, so they must not block the main thread.

#[tauri::command(async)]
fn control(action: media::Action) -> Result<bool, String> {
    media::control(action).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn seek(position_ms: u64) -> Result<bool, String> {
    media::seek(position_ms).map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn set_overlay(app: AppHandle, on: bool, position: Option<(i32, i32)>) -> Result<(), String> {
    let result = if on {
        overlay::open(&app, position)
    } else {
        overlay::close(&app)
    };
    result.map_err(|error| error.to_string())
}

#[tauri::command(async)]
fn set_overlay_movable(app: AppHandle, movable: bool) -> Result<(), String> {
    overlay::set_movable(&app, movable).map_err(|error| error.to_string())
}

fn main() {
    tauri::Builder::default()
        .manage(media::Now::default())
        .invoke_handler(tauri::generate_handler![
            snapshot,
            control,
            seek,
            set_overlay,
            set_overlay_movable
        ])
        .setup(|app| {
            audio::spawn(app.handle().clone());
            media::spawn(app.handle().clone());
            sight::spawn(app.handle().clone());
            Ok(())
        })
        .on_window_event(|window, event| {
            // The overlay has no close button of its own, so it must not outlive the main window.
            if window.label() == "main" && matches!(event, WindowEvent::Destroyed) {
                window.app_handle().exit(0);
            }
        })
        .run(tauri::generate_context!())
        .expect("could not start the app");
}
