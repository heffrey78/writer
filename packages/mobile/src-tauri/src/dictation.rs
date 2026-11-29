//! Dictation on Android (#86, D17): the page's Dictate, heard on the phone by Writer's speech crate
//! (packages/dictation) through its microphone (AAudio), with the commands and events the desktop
//! shell has (DEVELOPER.md, *Dictation*). The model is downloaded into the app's folder the first
//! time the writer wants it. The microphone is Android's to allow: until it is, `dictate_start`
//! fails with `permission`, and the page says why it's wanted before `dictation_allow_microphone`
//! shows Android's prompt. No audio is kept, and nothing heard leaves the phone.
//!
//! For the e2e, `WRITER_DICTATION_CLIP` in env.json names a WAV in the app's folder to hear in place
//! of the microphone (mic::Dictation::play).

use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};

use dictation::mic::{self, Dictation, Failure, Update};
use dictation::{download, kept, model, Event, Listener, Options};
use serde_json::{json, Value};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, Runtime};

#[derive(Default)]
pub struct Dictating {
    /// The model, opened once and kept between dictations: opening it takes seconds.
    listener: Mutex<Option<Listener>>,
    running: Mutex<Option<Running>>,
    /// Set to stop the download under way.
    cancel: Mutex<Option<Arc<AtomicBool>>>,
    /// The dictation the page handed over on going to the background (#262): settled phrases are
    /// added to its file here, not sent to the page, until the page takes it back.
    sink: Arc<Mutex<Option<PathBuf>>>,
}

struct Running {
    dictation: Dictation,
    events: Channel<Value>,
}

fn root<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    app.path().app_data_dir().map_err(|e| e.to_string())
}

fn models<R: Runtime>(app: &AppHandle<R>) -> Result<PathBuf, String> {
    root(app).map(|dir| dir.join("models"))
}

/// Whether the microphone may be used, or (`ask`) Android's prompt for it first.
/// The screen kept on while listening (#97): set down, the phone would time out and stop it.
fn keep_screen_on<R: Runtime>(app: &AppHandle<R>, on: bool) {
    if let Some(android) = app.try_state::<writer_android::Android<R>>() {
        let _ = android.keep_screen_on(on);
    }
}

fn microphone<R: Runtime>(app: &AppHandle<R>, ask: bool) -> Result<String, String> {
    app.try_state::<writer_android::Android<R>>().ok_or("No microphone to ask for here: it's Android's.")?.microphone(ask)
}

#[tauri::command]
pub fn dictation_available() -> bool {
    true
}

/// Start hearing. Every outcome comes as events on `events`, a failure too.
#[tauri::command]
pub async fn dictate_start<R: Runtime>(app: AppHandle<R>, language: String, hints: Vec<String>, events: Channel<Value>) {
    // The book's names are put right in the page, after a phrase is settled (#81).
    let _ = hints;
    let _ = tauri::async_runtime::spawn_blocking(move || start(&app, language, events)).await;
}

fn start<R: Runtime>(app: &AppHandle<R>, language: String, events: Channel<Value>) {
    let failed = |reason: &str, message: Option<String>| drop(events.send(json!({ "kind": "failed", "reason": reason, "message": message })));
    stop_running(app);
    match microphone(app, false) {
        Ok(state) if state == "granted" => {}
        Ok(state) => return failed("permission", Some(state)),
        Err(e) => return failed("microphone", Some(e)),
    }
    let state = app.state::<Dictating>();
    let kept = state.listener.lock().unwrap().take();
    let listener = match kept {
        Some(listener) => listener,
        None => match models(app).and_then(|dir| Listener::open(&dir, &Options { language, threads: 1 }).map_err(|e| e.to_string())) {
            Ok(listener) => listener,
            Err(message) => {
                let model = models(app).map(|dir| download::State::of(&dir) != download::State::Ready).unwrap_or(false);
                return failed(if model { "model" } else { "other" }, Some(message));
            }
        },
    };
    let on = || {
        let sender = events.clone();
        let sink = state.sink.clone();
        let app = app.clone();
        move |update: Update| {
            let kept = sink.lock().unwrap().clone();
            let event = match update {
                // Handed over (#262): the page is asleep; what it would have shown is nothing to it.
                Update::Event(Event::Heard(_)) if kept.is_some() => return,
                Update::Event(Event::Heard(text)) => json!({ "kind": "heard", "text": text }),
                Update::Event(Event::Settled(text)) => {
                    notify(&app, &text);
                    match kept {
                        Some(file) => {
                            if let Err(e) = kept::add_phrase(&file, &text) {
                                eprintln!("Couldn't keep a dictated phrase: {e}");
                            }
                            return;
                        }
                        None => json!({ "kind": "settled", "text": text }),
                    }
                }
                Update::Failed(failure) => failure_event(&failure),
            };
            let _ = sender.send(event);
        }
    };
    // The microphone chosen, else a headset, else the phone's (#261), with audio focus held: for a
    // recording too, so a call pauses it as it would the microphone.
    let chosen = input(app);
    let started = match test_clip(app) {
        Some(Ok(samples)) => Dictation::play(listener, samples, on()),
        Some(Err(e)) => Err((Failure::Other(e), listener)),
        // One that's gone since: Android's default.
        None => match chosen {
            Some(chosen) => Dictation::start(listener, Some(chosen), on()).or_else(|(failure, listener)| match failure {
                Failure::NotConnected(_) => Dictation::start(listener, None, on()),
                failure => Err((failure, listener)),
            }),
            None => Dictation::start(listener, None, on()),
        },
    };
    match started {
        Ok(dictation) => {
            *state.running.lock().unwrap() = Some(Running { dictation, events });
            keep_screen_on(app, true);
            // Listening on if the screen's locked or the app goes (#262): started now, while it's in front.
            if let Some(android) = app.try_state::<writer_android::Android<R>>() {
                let _ = android.listen_in_background(true, String::new());
            }
        }
        Err((failure, listener)) => {
            *state.listener.lock().unwrap() = Some(listener);
            if let Some(android) = app.try_state::<writer_android::Android<R>>() {
                let _ = android.release_input();
            }
            let _ = events.send(failure_event(&failure));
        }
    }
}

/// cpal's name for an Android input, by its AudioDeviceInfo id: what the settings keep.
fn input_id(id: i32) -> String {
    format!("aaudio:{id}")
}

/// The AudioDeviceInfo id in what the settings keep, if it's one of the phone's.
fn chosen_input(kept: &Value) -> Option<i32> {
    kept.get("microphone")?.get("id")?.as_str()?.strip_prefix("aaudio:")?.parse().ok()
}

/// The input to hear through (#261), routed by the plugin: the one chosen, else a headset; none
/// for Android's default, the phone's own. Audio focus is held from here, so a call pauses dictation.
fn input<R: Runtime>(app: &AppHandle<R>) -> Option<mic::Chosen> {
    let android = app.try_state::<writer_android::Android<R>>()?;
    let kept = root(app).ok().and_then(|root| fs::read_to_string(settings_file(&root)).ok()).and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let id = android.use_input(kept.as_ref().and_then(chosen_input)).ok()?;
    (id >= 0).then(|| mic::Chosen { id: input_id(id), name: format!("microphone {id}") })
}

/// The e2e's recording, if env.json names one, to hear in place of the microphone.
fn test_clip<R: Runtime>(app: &AppHandle<R>) -> Option<Result<Vec<f32>, String>> {
    let root = root(app).ok()?;
    let env: Value = serde_json::from_str(&fs::read_to_string(root.join("env.json")).ok()?).ok()?;
    let clip = env.get("WRITER_DICTATION_CLIP")?.as_str()?;
    Some(mic::clip(&root.join(clip)))
}

fn failure_event(failure: &Failure) -> Value {
    match failure {
        Failure::NoMicrophone | Failure::NotConnected(_) => json!({ "kind": "failed", "reason": "no-microphone" }),
        Failure::Microphone(e) => json!({ "kind": "failed", "reason": "microphone", "message": format!("Writer couldn't use the microphone ({e}). Check that no other app is using it, then dictate again.") }),
        Failure::Other(e) => json!({ "kind": "failed", "reason": "other", "message": e }),
    }
}

/// The notification's last phrase kept, while listening.
fn notify<R: Runtime>(app: &AppHandle<R>, text: &str) {
    if let Some(android) = app.try_state::<writer_android::Android<R>>() {
        let _ = android.listen_in_background(true, text.to_string());
    }
}

/// A dictation's file: `dictations/<id>.md` in the engine's config folder (D25).
fn dictation_file<R: Runtime>(app: &AppHandle<R>, id: &str) -> Result<PathBuf, String> {
    if id.is_empty() || id.len() > 64 || !id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '_') {
        return Err("That isn't a dictation.".into());
    }
    Ok(root(app)?.join("config").join("dictations").join(format!("{id}.md")))
}

/// The page going to the background hands its dictation over (#262): its words written to the
/// file as it has them, and from now each settled phrase added to the file here, until it's taken back.
#[tauri::command]
pub async fn dictation_hand_over<R: Runtime>(app: AppHandle<R>, id: String, text: String, created: String) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let file = dictation_file(&app, &id)?;
        let state = app.state::<Dictating>();
        // Under the sink's lock: a phrase settles into the page's words or after them, never lost between.
        let mut sink = state.sink.lock().unwrap();
        kept::write_text(&file, &created, &text).map_err(|e| format!("Couldn't keep the dictation: {e}"))?;
        *sink = Some(file);
        Ok(())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// Back in front: phrases go to the page again, which reads the file for those kept meanwhile.
#[tauri::command]
pub fn dictation_take_back<R: Runtime>(app: AppHandle<R>) {
    app.state::<Dictating>().sink.lock().unwrap().take();
}

/// Whether Writer may show its notification while it listens; with `ask`, Android's prompt.
#[tauri::command]
pub async fn dictation_notifications<R: Runtime>(app: AppHandle<R>, ask: bool) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || app.try_state::<writer_android::Android<R>>().ok_or("No notifications here.")?.notifications(ask)).await.map_err(|e| e.to_string())?
}

/// Whether the launcher's Dictate opened the app (#262), once.
#[tauri::command]
pub fn dictate_asked<R: Runtime>(app: AppHandle<R>) -> bool {
    app.try_state::<writer_android::Android<R>>().and_then(|a| a.dictate_asked().ok()).unwrap_or(false)
}

/// Stop hearing: the phrase being heard is settled and sent, then `stopped`.
#[tauri::command]
pub async fn dictate_stop<R: Runtime>(app: AppHandle<R>) {
    let _ = tauri::async_runtime::spawn_blocking(move || stop_running(&app)).await;
}

fn stop_running<R: Runtime>(app: &AppHandle<R>) {
    let state = app.state::<Dictating>();
    let running = state.running.lock().unwrap().take();
    if let Some(running) = running {
        keep_screen_on(app, false);
        if let Some(android) = app.try_state::<writer_android::Android<R>>() {
            let _ = android.release_input();
        }
        // The last phrase settles as it stops: into the file still, if it's handed over.
        *state.listener.lock().unwrap() = Some(running.dictation.stop());
        if let Some(android) = app.try_state::<writer_android::Android<R>>() {
            let _ = android.listen_in_background(false, String::new());
        }
        let _ = running.events.send(json!({ "kind": "stopped" }));
    }
}

/// Android's prompt for the microphone, after the page has said why it's wanted: "granted",
/// "prompt" (not allowed, and Android would ask again) or "denied" (only its settings can allow it).
#[tauri::command]
pub async fn dictation_allow_microphone<R: Runtime>(app: AppHandle<R>) -> Result<String, String> {
    tauri::async_runtime::spawn_blocking(move || microphone(&app, true)).await.map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn dictation_model<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let dir = models(&app)?;
    Ok(json!({ "state": download::State::of(&dir).as_str(), "installedBytes": model::installed_bytes(), "downloadBytes": download::left(&dir) }))
}

#[tauri::command]
pub async fn dictation_download<R: Runtime>(app: AppHandle<R>, progress: Channel<Value>) -> Result<(), String> {
    let cancel = Arc::new(AtomicBool::new(false));
    *app.state::<Dictating>().cancel.lock().unwrap() = Some(cancel.clone());
    tauri::async_runtime::spawn_blocking(move || {
        let dir = models(&app)?;
        download::download(&dir, concat!("Writer/", env!("CARGO_PKG_VERSION")), &cancel, |done, total| {
            let _ = progress.send(json!({ "done": done, "total": total }));
        })
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn dictation_cancel_download<R: Runtime>(app: AppHandle<R>) {
    if let Some(cancel) = app.state::<Dictating>().cancel.lock().unwrap().as_ref() {
        cancel.store(true, Ordering::SeqCst);
    }
}

#[tauri::command]
pub fn dictation_remove_model<R: Runtime>(app: AppHandle<R>) -> Result<(), String> {
    stop_running(&app);
    app.state::<Dictating>().listener.lock().unwrap().take();
    match fs::remove_dir_all(models(&app)?) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

fn settings_file(root: &Path) -> PathBuf {
    root.join("dictation.json")
}

/// The settings kept (#80), the one recognizer, and the microphones to choose from.
#[tauri::command]
pub fn dictation_settings<R: Runtime>(app: AppHandle<R>) -> Result<Value, String> {
    let kept = fs::read_to_string(settings_file(&root(&app)?)).ok().and_then(|s| serde_json::from_str::<Value>(&s).ok());
    let mut settings = json!({ "recognizer": null, "microphone": null, "silenceSeconds": 60, "announce": false });
    if let (Some(Value::Object(kept)), Value::Object(settings)) = (kept, &mut settings) {
        for (k, v) in kept {
            if settings.contains_key(&k) {
                settings.insert(k, v);
            }
        }
    }
    // The phone's microphone and any headset connected now (#261), by cpal's names for them.
    let microphones: Vec<Value> = app
        .try_state::<writer_android::Android<R>>()
        .and_then(|android| android.inputs().ok())
        .unwrap_or_default()
        .into_iter()
        .map(|i| json!({ "id": input_id(i.id), "name": i.name, "bluetooth": i.bluetooth }))
        .collect();
    Ok(json!({ "settings": settings, "recognizers": [{ "id": "writer", "words": "On this phone, with Writer's speech model" }], "microphones": microphones }))
}

#[tauri::command]
pub fn dictation_save_settings<R: Runtime>(app: AppHandle<R>, settings: Value) -> Result<(), String> {
    let file = settings_file(&root(&app)?);
    let text = serde_json::to_string_pretty(&settings).map_err(|e| e.to_string())?;
    // Written whole, then put in place.
    let partial = file.with_extension("json.partial");
    fs::write(&partial, text).and_then(|_| fs::rename(&partial, &file)).map_err(|e| format!("Couldn't keep dictation's settings: {e}"))
}
