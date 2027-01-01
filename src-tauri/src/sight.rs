//! Tells the window whether anyone can see it, so it can stop drawing while it is minimized or
//! behind another window. The webview itself only knows about some of these cases.

use std::{ffi::c_void, thread, time::Duration};

use tauri::{AppHandle, Emitter, Manager};
use windows::Win32::{
    Foundation::{HWND, RECT},
    Graphics::Dwm::{
        DWMWA_CLOAKED, DWMWA_EXTENDED_FRAME_BOUNDS, DWMWINDOWATTRIBUTE, DwmGetWindowAttribute,
    },
    UI::WindowsAndMessaging::{
        GW_HWNDPREV, GWL_EXSTYLE, GetLayeredWindowAttributes, GetWindow, GetWindowLongW, IsIconic,
        IsWindowVisible, LWA_ALPHA, WINDOW_EX_STYLE, WS_EX_LAYERED, WS_EX_TOOLWINDOW,
        WS_EX_TOPMOST, WS_EX_TRANSPARENT,
    },
};

const POLL: Duration = Duration::from_millis(200);
/// Windows with any of these may be see-through, such as the overlays of games and graphics cards.
const MAYBE_CLEAR: WINDOW_EX_STYLE =
    WINDOW_EX_STYLE(WS_EX_TRANSPARENT.0 | WS_EX_TOPMOST.0 | WS_EX_TOOLWINDOW.0);

pub fn spawn(app: AppHandle) {
    let Some(window) = app.get_webview_window("main") else {
        return;
    };
    // Window handles are plain numbers, but the type does not say that it may change threads.
    let Ok(handle) = window.hwnd().map(|hwnd| hwnd.0 as isize) else {
        return;
    };
    thread::spawn(move || {
        loop {
            // Sent every time, because the page may not have been listening yet.
            let _ = app.emit("seen", is_seen(HWND(handle as *mut c_void)));
            thread::sleep(POLL);
        }
    });
}

fn is_seen(window: HWND) -> bool {
    // SAFETY: these calls only read, and fail cleanly for windows that are gone.
    unsafe {
        if IsIconic(window).as_bool() || is_cloaked(window) {
            return false;
        }
        let Some(own) = bounds(window) else {
            return true;
        };
        let mut above = window;
        while let Ok(next) = GetWindow(above, GW_HWNDPREV) {
            above = next;
            if is_solid(above)
                && IsWindowVisible(above).as_bool()
                && !IsIconic(above).as_bool()
                && !is_cloaked(above)
                && bounds(above).is_some_and(|other| covers(&other, &own))
            {
                return false;
            }
        }
        true
    }
}

fn is_solid(window: HWND) -> bool {
    // SAFETY: as in `is_seen`.
    unsafe {
        let style = GetWindowLongW(window, GWL_EXSTYLE) as u32;
        if style & MAYBE_CLEAR.0 != 0 {
            return false;
        }
        if style & WS_EX_LAYERED.0 == 0 {
            return true;
        }
        // Layered windows are solid if they say so, as some apps do for their normal window.
        let (mut alpha, mut flags) = (0, LWA_ALPHA);
        GetLayeredWindowAttributes(window, None, Some(&mut alpha), Some(&mut flags)).is_ok()
            && flags == LWA_ALPHA
            && alpha == u8::MAX
    }
}

fn covers(front: &RECT, back: &RECT) -> bool {
    front.left <= back.left
        && front.top <= back.top
        && front.right >= back.right
        && front.bottom >= back.bottom
}

/// Cloaked windows count as visible but are not shown, for example on another virtual desktop.
fn is_cloaked(window: HWND) -> bool {
    attribute::<u32>(window, DWMWA_CLOAKED).is_some_and(|cloaked| cloaked != 0)
}

/// The visible frame, without the invisible border that Windows adds for resizing.
fn bounds(window: HWND) -> Option<RECT> {
    attribute(window, DWMWA_EXTENDED_FRAME_BOUNDS)
}

/// `T` must be the type that Windows documents for this attribute.
fn attribute<T: Default>(window: HWND, name: DWMWINDOWATTRIBUTE) -> Option<T> {
    let mut value = T::default();
    let size = size_of::<T>() as u32;
    // SAFETY: the pointer and the size describe `value`.
    let read = unsafe { DwmGetWindowAttribute(window, name, (&raw mut value).cast(), size) };
    read.ok().map(|()| value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_window_over_everything_covers() {
        let rect = |left, top, right, bottom| RECT {
            left,
            top,
            right,
            bottom,
        };
        let own = rect(100, 100, 500, 400);
        assert!(covers(&rect(0, 0, 1920, 1080), &own));
        assert!(covers(&own, &own));
        assert!(!covers(&rect(101, 0, 1920, 1080), &own));
        assert!(!covers(&rect(0, 0, 1920, 399), &own));
    }
}
