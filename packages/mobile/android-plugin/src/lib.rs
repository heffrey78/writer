//! Writer's Android plugin (#52). Its Kotlin (android/) seals and opens bytes with an AES key that
//! lives in Android's keystore and can't leave it, for the GitHub token; opens other sites in the
//! phone's browser; asks for the microphone, for dictation (#86), and keeps the screen on while it
//! listens (#97); adds Writer's actions on selected
//! text to Android's selection toolbar (#95); keeps what other apps share with Writer for the page
//! (#204); arms reminders' alarms and shows their notifications (#313); and, when the webview loads, keeps the page clear of the system's bars and gives
//! the page's service worker (packages/web/public/engine-sw.js) the same answers as the page, which
//! Android's webview otherwise asks the network for.

use serde::{Deserialize, Serialize};
use tauri::plugin::{Builder, TauriPlugin};
#[cfg(target_os = "android")]
use tauri::Manager;
use tauri::Runtime;

#[derive(Serialize, Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Bytes {
    /// Base64.
    data: String,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Address {
    url: String,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Ask {
    ask: bool,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Screen {
    on: bool,
}

#[derive(Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Allowed {
    state: String,
}

/// A microphone dictation can hear through (#261): its AudioDeviceInfo id, its name, and whether it's Bluetooth.
#[derive(Clone, Deserialize, Serialize)]
pub struct Input {
    pub id: i32,
    pub name: String,
    pub bluetooth: bool,
}

#[derive(Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Inputs {
    inputs: Vec<Input>,
}

#[derive(Serialize, Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct InputId {
    id: i32,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Background {
    on: bool,
    text: String,
}

#[derive(Deserialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct Asked {
    asked: bool,
}

/// One of Writer's actions on selected text, for Android's selection toolbar.
#[derive(Clone, Deserialize, Serialize)]
pub struct SelectionAction {
    pub id: String,
    pub label: String,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct ShareId {
    id: String,
}

#[derive(Serialize)]
#[cfg_attr(not(target_os = "android"), allow(dead_code))]
struct SelectionActions {
    items: Vec<SelectionAction>,
}

/// The plugin's Kotlin: the keystore's cipher, as the app's secrets store (secrets.rs there) uses
/// it, and the phone's browser.
pub struct Android<R: Runtime>(#[allow(dead_code)] tauri::plugin::PluginHandle<R>);

impl<R: Runtime> Android<R> {
    fn run(&self, op: &str, data: String) -> Result<String, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<Bytes>(op, Bytes { data }).map(|b| b.data).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Err(format!("No keystore here to {op} {} bytes: the keystore is Android's.", data.len()));
    }

    /// `plain` (base64) sealed with the keystore's key: base64 of the nonce and the ciphertext.
    pub fn seal(&self, plain: String) -> Result<String, String> {
        self.run("seal", plain)
    }

    /// What `seal` sealed, back; an error if the key that sealed it is gone.
    pub fn open(&self, sealed: String) -> Result<String, String> {
        self.run("open", sealed)
    }

    /// Whether the microphone may be used: "granted", "prompt" or "denied" (for good: only Android's
    /// settings can allow it now). With `ask`, Android's prompt first, where it would show one; it
    /// waits for the writer's answer, so not from the main thread.
    pub fn microphone(&self, ask: bool) -> Result<String, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<Allowed>("microphone", Ask { ask }).map(|a| a.state).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Err(format!("No microphone to ask for here (ask: {ask}): it's Android's."));
    }

    /// The screen kept on, or let time out again: while dictation listens (#97).
    pub fn keep_screen_on(&self, on: bool) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>("keepScreenOn", Screen { on }).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = on;
            Ok(())
        };
    }

    /// The microphones connected now: the phone's, and any headset (#261).
    pub fn inputs(&self) -> Result<Vec<Input>, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<Inputs>("inputs", ()).map(|i| i.inputs).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Ok(vec![]);
    }

    /// Before listening: the input to hear through (`chosen`, else a headset), routed to where it's
    /// Bluetooth, and audio focus held. Its id, or -1 for Android's default.
    pub fn use_input(&self, chosen: Option<i32>) -> Result<i32, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<InputId>("useInput", InputId { id: chosen.unwrap_or(-1) }).map(|i| i.id).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Ok(chosen.unwrap_or(-1));
    }

    /// After listening: the headset's voice link and audio focus let go.
    pub fn release_input(&self) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>("releaseInput", ()).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Ok(());
    }

    /// Dictation listening with the screen locked (#262): the microphone service started, its
    /// notification given `text` (the last phrase kept), or (`on` false) stopped.
    pub fn listen_in_background(&self, on: bool, text: String) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>("listenInBackground", Background { on, text }).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = Background { on, text };
            Ok(())
        };
    }

    /// Whether Writer may show its notification while it listens: "granted", "prompt" or "denied".
    /// With `ask`, Android's prompt first; it waits for the writer, so not from the main thread.
    pub fn notifications(&self, ask: bool) -> Result<String, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<Allowed>("notifications", Ask { ask }).map(|a| a.state).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = ask;
            Ok("granted".to_string())
        };
    }

    /// Whether the launcher's Dictate opened the app (#262), once.
    pub fn dictate_asked(&self) -> Result<bool, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<Asked>("dictateAsked", ()).map(|a| a.asked).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Ok(false);
    }

    /// The page's actions on selected text (#95), added to Android's own selection toolbar from now
    /// on; a tap on one is a `writer-selection-action` event in the page, with its id.
    pub fn selection_actions(&self, items: Vec<SelectionAction>) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>("selectionActions", SelectionActions { items }).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = items;
            Ok(())
        };
    }

    /// What other apps have shared with Writer and the page hasn't yet written into a book (#204):
    /// `{ shares: [{ id, received, text?, subject?, pictures: [{ name, type, data }] }] }`, the
    /// pictures' bytes base64. It reads files, so not from the main thread.
    pub fn shares(&self) -> Result<serde_json::Value, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<serde_json::Value>("shares", ()).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Ok(serde_json::json!({ "shares": [] }));
    }

    /// The share `id` written into a book: what was kept of it goes.
    pub fn share_done(&self, id: String) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>("shareDone", ShareId { id }).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = ShareId { id };
            Ok(())
        };
    }

    /// Reminders (#313): the plugin's `op` (setReminders, reminderTiming, notificationSettings,
    /// reminderOpened, notifications) with `args`, and its answer; or a recipe's timers' (#497:
    /// setTimers, timersLeft, timerSettings). Some wait on the writer, so not
    /// from the main thread.
    pub fn reminders(&self, op: &str, args: serde_json::Value) -> Result<serde_json::Value, String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<serde_json::Value>(op, args).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return {
            let _ = (op, args);
            Ok(serde_json::Value::Null)
        };
    }

    /// The picture menu (#371): the plugin's `op` (copyPicture, sharePicture) with `args` (the
    /// picture's bytes, base64, and its file's name).
    pub fn pictures(&self, op: &str, args: serde_json::Value) -> Result<(), String> {
        #[cfg(target_os = "android")]
        return self.0.run_mobile_plugin::<()>(op, args).map_err(|e| e.to_string());
        #[cfg(not(target_os = "android"))]
        return Err(format!("No {op} here: it's Android's (given {} bytes).", args.to_string().len()));
    }

    /// `url` opened by the phone (its browser), from a thread of its own: the Kotlin runs on the
    /// main thread, which a navigation is decided on.
    #[cfg(target_os = "android")]
    fn view(&self, url: String) {
        let handle = self.0.clone();
        std::thread::spawn(move || drop(handle.run_mobile_plugin::<()>("view", Address { url })));
    }
}

pub fn init<R: Runtime>() -> TauriPlugin<R> {
    Builder::new("writer-android")
        // The app's own pages stay in its webview. Another site (GitHub's sign-in page, a link in a
        // note) opens in the phone's browser: in the webview it would take the place of the app,
        // and the app's engine with it.
        .on_navigation(|webview, url| {
            let elsewhere = matches!(url.scheme(), "http" | "https") && url.host_str() != Some("tauri.localhost");
            #[cfg(target_os = "android")]
            if elsewhere {
                if let Some(android) = webview.try_state::<Android<R>>() {
                    android.view(url.to_string());
                }
                return false;
            }
            let _ = (webview, elsewhere);
            true
        })
        .setup(|app, api| {
            #[cfg(target_os = "android")]
            app.manage(Android(api.register_android_plugin("io.github.heffrey78.writer.android", "WriterPlugin")?));
            // Elsewhere, no keystore: the app's secrets say so.
            #[cfg(not(target_os = "android"))]
            let _ = (app, api);
            Ok(())
        })
        .build()
}
