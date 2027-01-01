//! A see-through strip above all other windows. Clicks go through it unless it is being moved.

use tauri::{
    AppHandle, Manager, PhysicalPosition, Result, WebviewUrl, WebviewWindow, WebviewWindowBuilder,
};

pub const LABEL: &str = "overlay";
const WIDTH: f64 = 1000.0;
const HEIGHT: f64 = 190.0;
const BOTTOM_MARGIN: f64 = 24.0;

/// Must run off the main thread: creating a window there would deadlock on Windows.
pub fn open(app: &AppHandle, saved: Option<(i32, i32)>) -> Result<()> {
    if app.get_webview_window(LABEL).is_some() {
        return Ok(());
    }
    let window = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::App("index.html".into()))
        .title("Lyric Visualizer overlay")
        .inner_size(WIDTH, HEIGHT)
        .decorations(false)
        .transparent(true)
        .shadow(false)
        .resizable(false)
        .always_on_top(true)
        .skip_taskbar(true)
        .focused(false)
        .visible(false)
        .build()?;
    window.set_ignore_cursor_events(true)?;
    match saved {
        Some((x, y)) if is_on_screen(&window, x, y)? => {
            window.set_position(PhysicalPosition::new(x, y))?
        }
        _ => move_to_default(&window)?,
    }
    window.show()
}

pub fn close(app: &AppHandle) -> Result<()> {
    match app.get_webview_window(LABEL) {
        Some(window) => window.destroy(),
        None => Ok(()),
    }
}

pub fn set_movable(app: &AppHandle, movable: bool) -> Result<()> {
    match app.get_webview_window(LABEL) {
        Some(window) => window.set_ignore_cursor_events(!movable),
        None => Ok(()),
    }
}

/// The saved place may be on a monitor that is gone.
fn is_on_screen(window: &WebviewWindow, x: i32, y: i32) -> Result<bool> {
    let size = window.outer_size()?;
    let (center_x, center_y) = (x + size.width as i32 / 2, y + size.height as i32 / 2);
    Ok(window.available_monitors()?.iter().any(|monitor| {
        let (from, size) = (monitor.position(), monitor.size());
        (from.x..from.x + size.width as i32).contains(&center_x)
            && (from.y..from.y + size.height as i32).contains(&center_y)
    }))
}

/// Bottom center of the main monitor, above the taskbar.
fn move_to_default(window: &WebviewWindow) -> Result<()> {
    let Some(monitor) = window.primary_monitor()? else {
        return Ok(());
    };
    let area = monitor.work_area();
    let size = window.outer_size()?;
    let margin = (BOTTOM_MARGIN * monitor.scale_factor()) as i32;
    window.set_position(PhysicalPosition::new(
        area.position.x + (area.size.width as i32 - size.width as i32) / 2,
        area.position.y + area.size.height as i32 - size.height as i32 - margin,
    ))
}
