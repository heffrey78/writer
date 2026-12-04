//! Reminders (#312, D26): the shelf's tasks' reminders as the system's notifications, while Writer
//! runs. The page works them out (the engine's `/api/tasks/reminders`, made instants in the device's
//! zone) and hands the shell the next ones, each with its words; the shell keeps one timer, for the
//! earliest, and fires it. The page hands them over again when tasks change, on waking, every so often
//! and when the zone changes, so the shell never works out a time itself.
//!
//! A notification's Open brings the book's window forward on the task; its Done and Snooze go to a
//! page, which ticks the occurrence or keeps the snooze on this device (the config folder, never the
//! book). What passed while Writer was closed isn't fired late: the page asks once, at launch, since
//! when (`reminders_missed_since`), and lists them in one note.

use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Condvar, Mutex};
use std::thread;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Manager};

use crate::{deliver, open_window, PageCommand, Shell, LIBRARY};

/// A reminder a little late still fires (the timer woke late, or the page handed it over just after
/// its time); one later than this passed while the computer slept, and is only listed.
const LATE_MS: i64 = 5 * 60 * 1000;
/// The timer looks at the clock at least this often: a computer's sleep, or the clock set, isn't
/// counted by a thread's wait.
const LOOK_AGAIN: Duration = Duration::from_secs(20);
/// How often, at most, the time Writer last reminded up to is written down.
const KEEP_EVERY_MS: i64 = 10 * 60 * 1000;
/// Fired reminders are remembered this long, so a schedule handed over again doesn't fire them twice.
const FIRED_KEPT_MS: i64 = 24 * 60 * 60 * 1000;

/// One reminder, as the page hands it over: when (`at`, ms), its words, and what it's about. `data`
/// is the page's own, given back to it with Done, Snooze and Open.
#[derive(Clone, Debug, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    /// The same for the same occurrence's reminder at the same time, whoever hands it over.
    pub id: String,
    pub at: i64,
    /// "To do: Morning pages"
    pub title: String,
    /// "A Year at the Estuary · 07:30"
    pub body: String,
    /// The library book, and the task in it.
    pub book: String,
    pub task: String,
    #[serde(default)]
    pub data: serde_json::Value,
}

/// What's due when the timer looks: to fire, and those that passed too long ago to fire now.
#[derive(Debug, Default, PartialEq)]
pub struct Due {
    pub fire: Vec<Reminder>,
    pub late: Vec<Reminder>,
}

/// The reminders still to come, soonest first, and those fired lately.
#[derive(Default)]
pub struct Schedule {
    pending: Vec<Reminder>,
    fired: HashMap<String, i64>,
}

impl Schedule {
    /// Replace what's to come with `reminders`, leaving out any already fired.
    pub fn set(&mut self, mut reminders: Vec<Reminder>, now: i64) {
        self.fired.retain(|_, at| *at > now - FIRED_KEPT_MS);
        reminders.retain(|r| !self.fired.contains_key(&r.id));
        reminders.sort_by(|a, b| a.at.cmp(&b.at).then_with(|| a.id.cmp(&b.id)));
        reminders.dedup_by(|a, b| a.id == b.id);
        self.pending = reminders;
    }

    /// Take what's due at `now`: each to fire, unless it's more than LATE_MS past.
    pub fn take_due(&mut self, now: i64) -> Due {
        let split = self.pending.partition_point(|r| r.at <= now);
        let mut due = Due::default();
        for r in self.pending.drain(..split) {
            self.fired.insert(r.id.clone(), r.at);
            if now - r.at > LATE_MS { due.late.push(r) } else { due.fire.push(r) }
        }
        due
    }

    /// When the next one is due.
    pub fn next_at(&self) -> Option<i64> {
        self.pending.first().map(|r| r.at)
    }
}

/// How long the timer waits from `now`: until the next reminder, but never longer than LOOK_AGAIN.
pub fn wait(next: Option<i64>, now: i64) -> Duration {
    next.map_or(LOOK_AGAIN, |at| Duration::from_millis(at.saturating_sub(now).max(0) as u64).min(LOOK_AGAIN))
}

/// The shell's reminders: the schedule, the timer's bell, and since when they were missed.
#[derive(Default)]
pub struct Reminders {
    schedule: Mutex<Schedule>,
    bell: Condvar,
    /// The time Writer had reminded up to when it last ran, for the page's note; taken by the first page that asks.
    missed_since: Mutex<Option<i64>>,
    kept: Mutex<i64>,
}

pub fn now_ms() -> i64 {
    SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_millis() as i64)
}

fn kept_file(dir: &Path) -> PathBuf {
    dir.join("reminders.json")
}

#[derive(Deserialize, Serialize)]
struct Kept {
    /// Reminders up to this instant were fired or listed.
    until: i64,
}

/// The time Writer last reminded up to, kept in `dir` (the config folder), if it has run before.
pub fn load_until(dir: &Path) -> Option<i64> {
    fs::read_to_string(kept_file(dir)).ok().and_then(|text| serde_json::from_str::<Kept>(&text).ok()).map(|k| k.until)
}

pub fn save_until(dir: &Path, until: i64) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    fs::write(kept_file(dir), serde_json::to_string(&Kept { until }).unwrap_or_default()).map_err(|e| format!("Couldn't keep when Writer last reminded: {e}"))
}

/// Keep the time reminded up to (at most every KEEP_EVERY_MS, unless `now` is asked for).
fn keep(app: &AppHandle, now: i64, always: bool) {
    let reminders = app.state::<Reminders>();
    let mut kept = reminders.kept.lock().unwrap();
    if !always && now - *kept < KEEP_EVERY_MS {
        return;
    }
    *kept = now;
    if let Ok(dir) = app.path().app_config_dir() {
        if let Err(e) = save_until(&dir, now) {
            eprintln!("Writer: {e}");
        }
    }
}

/// At launch: read since when reminders were missed, then start the timer.
pub fn start(app: &AppHandle) {
    if let Ok(dir) = app.path().app_config_dir() {
        *app.state::<Reminders>().missed_since.lock().unwrap() = load_until(&dir);
    }
    keep(app, now_ms(), true);
    let app = app.clone();
    thread::spawn(move || run(app));
}

/// On quitting: reminders up to now were seen.
pub fn stop(app: &AppHandle) {
    keep(app, now_ms(), true);
}

fn run(app: AppHandle) {
    let reminders = app.state::<Reminders>();
    let mut schedule = reminders.schedule.lock().unwrap();
    loop {
        if app.state::<Shell>().quitting.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let now = now_ms();
        let due = schedule.take_due(now);
        if !due.fire.is_empty() || !due.late.is_empty() {
            drop(schedule);
            for r in &due.fire {
                fire(&app, r);
            }
            if !due.late.is_empty() {
                slept_through(&app, &due.late);
            }
            keep(&app, now, true);
            schedule = reminders.schedule.lock().unwrap();
            continue;
        }
        keep(&app, now, false);
        let wait = wait(schedule.next_at(), now);
        schedule = reminders.bell.wait_timeout(schedule, wait).unwrap().0;
    }
}

/// The page's next reminders, replacing those handed over before.
#[tauri::command]
pub fn reminders_schedule(app: AppHandle, reminders: Vec<Reminder>) {
    let state = app.state::<Reminders>();
    state.schedule.lock().unwrap().set(reminders, now_ms());
    state.bell.notify_all();
}

/// Since when reminders were missed while Writer was closed: the first page to ask gets it, once.
#[tauri::command]
pub fn reminders_missed_since(app: AppHandle) -> Option<i64> {
    app.state::<Reminders>().missed_since.lock().unwrap().take()
}

/// The device's own IANA zone, read now (the page's may be the one it started with).
#[tauri::command]
pub fn device_zone() -> Option<String> {
    iana_time_zone::get_timezone().ok()
}

/// What a page is told about a reminder: fired (shown as a banner where the app is in front), or the
/// writer's Done, Snooze or Open on its notification, or those that passed while the computer slept.
#[derive(Serialize)]
struct ReminderCommand<'a> {
    action: &'a str,
    reminders: Vec<&'a serde_json::Value>,
}

fn tell(app: &AppHandle, label: &str, action: &str, reminders: &[&Reminder]) {
    let arg = serde_json::to_string(&ReminderCommand { action, reminders: reminders.iter().map(|r| &r.data).collect() }).unwrap_or_default();
    deliver(app, label, PageCommand { name: "reminder", arg: Some(arg) });
}

/// The window to tell: the one in front, else the book's own, else the shelf's, else any.
fn listener(app: &AppHandle, book: Option<&str>) -> Option<String> {
    let windows = app.webview_windows();
    if let Some((label, _)) = windows.iter().find(|(_, w)| w.is_focused().unwrap_or(false)) {
        return Some(label.clone());
    }
    let own = book.and_then(crate::novel_label);
    own.filter(|l| windows.contains_key(l)).or_else(|| windows.contains_key(LIBRARY).then(|| LIBRARY.to_string())).or_else(|| windows.keys().next().cloned())
}

/// Fire one: the system's notification, and the page told (its banner, and Reminders… in the palette).
fn fire(app: &AppHandle, r: &Reminder) {
    show(app, r);
    if let Some(label) = listener(app, Some(&r.book)) {
        tell(app, &label, "fired", &[r]);
    }
}

/// Reminders that passed while the computer slept: one notification says how many, and the page lists them.
fn slept_through(app: &AppHandle, late: &[Reminder]) {
    let n = late.len();
    let title = format!("While the computer was asleep: {n} reminder{}", if n == 1 { "" } else { "s" });
    show_plain(app, &title, "Reminders… in Writer's palette lists them.");
    if let Some(label) = listener(app, None) {
        tell(app, &label, "missed", &late.iter().collect::<Vec<_>>());
    }
}

/// The writer chose Open, Done or Snooze on a reminder's notification.
fn acted(app: &AppHandle, r: &Reminder, action: &str) {
    match action {
        // Open (or a click on the notification): the book's window in front on the task, its banner
        // offering Done and Snooze first.
        "default" | "open" => {
            if let Some(label) = crate::novel_label(&r.book) {
                let path = format!("/novels/{}/tasks/{}", r.book, r.task);
                let open = app.get_webview_window(&label).is_some();
                let _ = open_window(app, &label, &path);
                if open {
                    deliver(app, &label, PageCommand { name: "go", arg: Some(path) });
                }
                tell(app, &label, "open", &[r]);
            }
        }
        "done" | "snooze" => {
            if let Some(label) = listener(app, Some(&r.book)) {
                tell(app, &label, action, &[r]);
            }
        }
        _ => {}
    }
}

#[cfg(target_os = "linux")]
fn show(app: &AppHandle, r: &Reminder) {
    let mut n = notify_rust::Notification::new();
    n.appname("Writer").summary(&r.title).body(&r.body).icon("writer");
    n.action("default", "Open").action("done", "Done").action("snooze", "Snooze 10 minutes");
    match n.show() {
        Ok(handle) => {
            let (app, r) = (app.clone(), r.clone());
            thread::spawn(move || handle.wait_for_action(|action| acted(&app, &r, action)));
        }
        Err(e) => eprintln!("Writer: couldn't show a reminder: {e}"),
    }
}

#[cfg(target_os = "linux")]
fn show_plain(app: &AppHandle, title: &str, body: &str) {
    let mut n = notify_rust::Notification::new();
    n.appname("Writer").summary(title).body(body).icon("writer").action("default", "Open");
    if let Ok(handle) = n.show() {
        let app = app.clone();
        thread::spawn(move || {
            handle.wait_for_action(|action| {
                if action == "default" {
                    let _ = open_window(&app, LIBRARY, "/");
                    deliver(&app, LIBRARY, PageCommand { name: "command", arg: Some("app.reminders".into()) });
                }
            })
        });
    }
}

// Elsewhere the plugin shows them, without buttons (macOS and Windows show them only from a signed app, #74).
#[cfg(not(target_os = "linux"))]
fn show(app: &AppHandle, r: &Reminder) {
    show_plain(app, &r.title, &r.body);
    let _ = acted;
}

#[cfg(not(target_os = "linux"))]
fn show_plain(app: &AppHandle, title: &str, body: &str) {
    use tauri_plugin_notification::NotificationExt;
    if let Err(e) = app.notification().builder().title(title).body(body).show() {
        eprintln!("Writer: couldn't show a reminder: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::{load_until, save_until, wait, Reminder, Schedule, LATE_MS, LOOK_AGAIN};
    use std::time::Duration;

    fn reminder(id: &str, at: i64) -> Reminder {
        Reminder { id: id.into(), at, title: format!("To do: {id}"), body: "Journal · 07:30".into(), book: "lib_j0urn1".into(), task: "task_m0rn1n".into(), data: serde_json::Value::Null }
    }

    #[test]
    fn fires_each_reminder_once_at_its_time_soonest_first() {
        let mut s = Schedule::default();
        s.set(vec![reminder("b", 2_000), reminder("a", 1_000), reminder("a", 1_000)], 0);
        assert_eq!(s.next_at(), Some(1_000));
        assert!(s.take_due(999).fire.is_empty());
        assert_eq!(s.take_due(1_000).fire, vec![reminder("a", 1_000)]);
        // The page hands the same ones over again: what fired doesn't fire twice.
        s.set(vec![reminder("a", 1_000), reminder("b", 2_000)], 1_500);
        assert_eq!(s.take_due(2_500).fire, vec![reminder("b", 2_000)]);
        assert_eq!(s.next_at(), None);
    }

    #[test]
    fn a_reminder_long_past_is_listed_not_fired() {
        let mut s = Schedule::default();
        let now = 10 * 60 * 60 * 1000;
        s.set(vec![reminder("slept", now - LATE_MS - 1), reminder("just", now - 60_000), reminder("later", now + 1)], now);
        let due = s.take_due(now);
        assert_eq!(due.fire, vec![reminder("just", now - 60_000)]);
        assert_eq!(due.late, vec![reminder("slept", now - LATE_MS - 1)]);
        assert_eq!(s.next_at(), Some(now + 1));
    }

    #[test]
    fn a_new_schedule_replaces_the_old() {
        let mut s = Schedule::default();
        s.set(vec![reminder("a", 1_000)], 0);
        // The task was ticked: the page's next schedule hasn't it.
        s.set(vec![reminder("b", 3_000)], 0);
        assert!(s.take_due(2_000).fire.is_empty());
        assert_eq!(s.take_due(3_000).fire.len(), 1);
    }

    #[test]
    fn the_timer_looks_at_the_clock_often_enough_to_see_a_sleep() {
        assert_eq!(wait(None, 0), LOOK_AGAIN);
        assert_eq!(wait(Some(5_000), 0), Duration::from_secs(5));
        assert_eq!(wait(Some(10 * 60_000), 0), LOOK_AGAIN);
        assert_eq!(wait(Some(0), 5_000), Duration::ZERO);
    }

    #[test]
    fn keeps_when_it_last_reminded() {
        let dir = std::env::temp_dir().join(format!("writer-reminders-{}", std::process::id()));
        assert_eq!(load_until(&dir), None);
        save_until(&dir, 1_764_745_200_000).unwrap();
        assert_eq!(load_until(&dir), Some(1_764_745_200_000));
        std::fs::remove_dir_all(&dir).unwrap();
    }
}
