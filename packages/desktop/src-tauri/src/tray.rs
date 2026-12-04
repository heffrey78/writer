//! *Keep Writer running in the tray* (#312, D26): off by default, kept in the app's settings on this
//! computer, never in a book. With it on, closing the last window hides Writer to the tray instead of
//! quitting, so the server and the reminders' timer keep running; the tray's menu has Open and Quit.
//! Opening Writer again from the launcher shows it too (the single-instance plugin hands it over).
//!
//! On Linux the tray is an AppIndicator, which tray-icon loads at run time from
//! libayatana-appindicator3 (or libappindicator3), and which shows only on a desktop that hosts such
//! icons: KDE does, and GNOME with the AppIndicator extension. Where either is missing the setting
//! says so and stays off; tray-icon would panic without the library.

use serde::Serialize;
use tauri::menu::{MenuBuilder, MenuItemBuilder};
use tauri::tray::TrayIconBuilder;
use tauri::{AppHandle, Manager};

use crate::Shell;

const TRAY: &str = "writer-tray";

/// Whether this computer can show Writer in the tray, and if not, why and what to do.
#[derive(Clone, Debug, PartialEq)]
pub enum Availability {
    Ready,
    Unavailable(&'static str),
}

pub const NO_LIBRARY: &str = "Writer can't show an icon in the tray here: the AppIndicator library (libayatana-appindicator) isn't installed. Install it, then try again.";
pub const NO_HOST: &str = "This desktop doesn't show tray icons. On GNOME, add the AppIndicator and KStatusNotifierItem Support extension, then try again.";

#[cfg(target_os = "linux")]
pub fn availability() -> Availability {
    // The names tray-icon's libappindicator-sys tries, in its order.
    let names = ["libayatana-appindicator3.so.1", "libappindicator3.so.1", "libayatana-appindicator3.so", "libappindicator3.so"];
    // SAFETY: these libraries only register GObject types when loaded; nothing of theirs is called here.
    if !names.iter().any(|name| unsafe { libloading::Library::new(name) }.is_ok()) {
        return Availability::Unavailable(NO_LIBRARY);
    }
    if !has_host() {
        return Availability::Unavailable(NO_HOST);
    }
    Availability::Ready
}

/// Whether something on the session bus shows AppIndicators (StatusNotifierItems).
#[cfg(target_os = "linux")]
fn has_host() -> bool {
    let ask = || -> zbus::Result<bool> {
        let bus = zbus::blocking::Connection::session()?;
        let names = zbus::blocking::fdo::DBusProxy::new(&bus)?;
        Ok(names.name_has_owner("org.kde.StatusNotifierWatcher".try_into()?)?)
    };
    ask().unwrap_or(false)
}

#[cfg(not(target_os = "linux"))]
pub fn availability() -> Availability {
    Availability::Ready
}

/// What the page shows: the setting, whether it can be on here, and why not.
#[derive(Clone, Debug, PartialEq, Serialize)]
pub struct TrayState {
    pub on: bool,
    pub available: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub why: Option<&'static str>,
}

pub fn state(setting: bool, availability: &Availability) -> TrayState {
    match availability {
        Availability::Ready => TrayState { on: setting, available: true, why: None },
        Availability::Unavailable(why) => TrayState { on: false, available: false, why: Some(why) },
    }
}

/// What closing a window does: hide it to the tray (the last one shown, with the tray on), or close it.
#[derive(Debug, PartialEq)]
pub enum OnClose {
    Hide,
    Close,
}

pub fn on_close(tray_on: bool, others_shown: usize) -> OnClose {
    if tray_on && others_shown == 0 { OnClose::Hide } else { OnClose::Close }
}

/// Whether the tray is showing now.
pub fn showing(app: &AppHandle) -> bool {
    app.tray_by_id(TRAY).is_some()
}

/// Show the tray's icon, with Open and Quit (their ids are the app menu's, so on_menu runs them).
fn add(app: &AppHandle) -> tauri::Result<()> {
    if showing(app) {
        return Ok(());
    }
    let menu = MenuBuilder::new(app)
        .item(&MenuItemBuilder::with_id("tray-open", "Open Writer").build(app)?)
        .separator()
        .item(&MenuItemBuilder::with_id("quit", "Quit Writer").build(app)?)
        .build()?;
    let mut tray = TrayIconBuilder::with_id(TRAY).tooltip("Writer").menu(&menu).show_menu_on_left_click(true);
    if let Some(icon) = app.default_window_icon() {
        tray = tray.icon(icon.clone());
    }
    tray.build(app)?;
    Ok(())
}

/// At launch: the tray, if it's on and can be shown.
pub fn start(app: &AppHandle) {
    let on = app.state::<Shell>().settings.lock().unwrap().tray;
    if on && availability() == Availability::Ready {
        if let Err(e) = add(app) {
            eprintln!("Writer: couldn't show the tray's icon: {e}");
        }
    }
}

/// Turn the setting on or off, keep it, and show or take away the icon. Turned on where it can't be, it stays off.
pub fn set(app: &AppHandle, on: bool) -> TrayState {
    let available = availability();
    let on = on && available == Availability::Ready;
    let shell = app.state::<Shell>();
    let settings = {
        let mut settings = shell.settings.lock().unwrap();
        settings.tray = on;
        settings.clone()
    };
    if let Ok(dir) = app.path().app_config_dir() {
        if let Err(e) = settings.save(&dir) {
            eprintln!("Writer: {e}");
        }
    }
    if on {
        if let Err(e) = add(app) {
            eprintln!("Writer: couldn't show the tray's icon: {e}");
        }
    } else {
        let _ = app.remove_tray_by_id(TRAY);
    }
    if let Some(item) = shell.tray_item.lock().unwrap().as_ref() {
        let _ = item.set_checked(on);
    }
    state(on, &available)
}

/// The setting, and whether it can be on here.
#[tauri::command]
pub fn tray_setting(app: AppHandle) -> TrayState {
    let on = app.state::<Shell>().settings.lock().unwrap().tray;
    state(on && showing(&app), &availability())
}

#[tauri::command]
pub fn set_tray(app: AppHandle, on: bool) -> TrayState {
    set(&app, on)
}

#[cfg(test)]
mod tests {
    use super::{on_close, state, Availability, OnClose, TrayState, NO_HOST};

    #[test]
    fn closing_the_last_window_hides_it_only_with_the_tray_on() {
        assert_eq!(on_close(true, 0), OnClose::Hide);
        assert_eq!(on_close(true, 1), OnClose::Close);
        assert_eq!(on_close(false, 0), OnClose::Close);
        assert_eq!(on_close(false, 2), OnClose::Close);
    }

    #[test]
    fn where_no_tray_can_be_shown_the_setting_says_why_and_stays_off() {
        assert_eq!(state(true, &Availability::Ready), TrayState { on: true, available: true, why: None });
        assert_eq!(state(false, &Availability::Ready), TrayState { on: false, available: true, why: None });
        assert_eq!(state(true, &Availability::Unavailable(NO_HOST)), TrayState { on: false, available: false, why: Some(NO_HOST) });
        let json = serde_json::to_value(state(false, &Availability::Ready)).unwrap();
        assert_eq!(json, serde_json::json!({ "on": false, "available": true }));
    }
}
