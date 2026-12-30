//! Who keeps the screen on: dictation while it listens (#97), and the page while a recipe is cooked
//! (#494). Android has one flag for the window, so the screen goes back to timing out only when the
//! last of them lets go.

use std::collections::BTreeSet;
use std::sync::Mutex;

use tauri::{AppHandle, Manager, Runtime};

#[derive(Default)]
pub struct Awake(Mutex<Holds>);

#[derive(Default)]
struct Holds(BTreeSet<&'static str>);

impl Holds {
    /// `who` holds the screen on, or lets it go: whether anyone does now.
    fn set(&mut self, who: &'static str, on: bool) -> bool {
        if on {
            self.0.insert(who);
        } else {
            self.0.remove(who);
        }
        !self.0.is_empty()
    }
}

/// `who` keeps the screen on, or stops keeping it on. It waits for Android's main thread, so not from there.
pub fn hold<R: Runtime>(app: &AppHandle<R>, who: &'static str, on: bool) -> Result<(), String> {
    let awake = app.state::<Awake>();
    // Kept until Android has been told, so two at once reach it in order.
    let mut holds = awake.0.lock().unwrap();
    let on = holds.set(who, on);
    app.try_state::<writer_android::Android<R>>().map_or(Ok(()), |android| android.keep_screen_on(on))
}

#[cfg(test)]
mod tests {
    use super::Holds;

    #[test]
    fn the_screen_is_let_go_by_the_last_to_hold_it() {
        let mut holds = Holds::default();
        assert!(holds.set("page", true));
        assert!(holds.set("page", true));
        assert!(holds.set("dictation", true));
        assert!(holds.set("page", false));
        assert!(!holds.set("dictation", false));
        assert!(!holds.set("dictation", false));
    }
}
