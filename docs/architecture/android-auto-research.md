# Dictating through Android Auto: research

December 2026. Research only: no code was changed. The question is what it would take for the owner to dictate while driving, through the car's Android Auto, and have the words kept in a book (a journal entry, a note, or the Dictate inbox), heard by Writer's own speech model on the phone as dictation already is.

## In short

It can be done, but not as an ordinary sideloaded APK, and not inside Android Auto's rules for apps on Play.

- **Android Auto has no category for a note or dictation app.** The categories are media, messaging, calling, navigation, points of interest, IoT, weather, and (parked only) games. A dictation app would be refused on Play's production track. On Play's internal testing track, though, the car form factor isn't reviewed at all.
- **The car's microphone can feed Writer's own model.** The Car App Library's `CarAudioRecord` hands an app raw audio from the car's microphone at 16 kHz (`audio/l16`). `packages/dictation`'s `Listener` hears 16 kHz samples (`Listener::feed(&[f32])`, `RATE = 16_000`). Neither Assistant/Gemini nor the system's recognizer is needed.
- **But a Car App Library app doesn't show in the car when sideloaded.** Google's testing page says Android Auto's *Unknown sources* developer setting applies to media, messaging notifications and parked apps, and "doesn't apply to apps built using the Android for Cars App Library". The app has to be installed by Play: from the internal testing track, or (for a phone of the owner's own) by adb with Play named as its installer, which needs a spike to confirm.

**Recommended:** a small Car App Library screen in the Android shell, "Dictate" on the car's screen, that reads the car's microphone through `CarAudioRecord`, hears it with Writer's model through a JNI bridge to `packages/dictation`, and keeps each settled phrase in the Dictate inbox (`dictations/<id>.md`, D25). The owner places those words into a journal entry or note later, on the phone, as they already do with a dictation from the shelf. It should be distributed through Play's internal testing track (owner only, no car review). This is a personal feature: it should never ship on Play's production track under a borrowed category.

A cheaper thing to try first, with no code: the existing dictation through the car's Bluetooth hands-free microphone (*Try first*, below).

## What exists today

- **Dictation on Android** (`packages/mobile/src-tauri/src/dictation.rs`, DEVELOPER.md *The Android app*): the page starts `dictate_start`, Rust opens the microphone through cpal/AAudio and hears it with `packages/dictation`. The plugin's `useInput` picks the input: the one chosen in settings, else a Bluetooth headset (opened as the communication device, SCO), else a wired one, else the phone's. It holds audio focus, so a call pauses dictation.
- **Listening in the background** (#262): `DictationService` is a microphone foreground service with Pause and Done in its notification. It's started while the app is in front, as Android 14 requires. Once the page sleeps, it hands the shelf's dictation to Rust (`dictation_hand_over`), and Rust adds each settled phrase to `config/dictations/<id>.md` itself (`dictation::kept::add_phrase`).
- **The Dictate inbox** (#254, D25): `dictations/<id>.md` files that the shelf lists (`/api/dictations`, `packages/web/src/dictation/`) until the writer places or discards them.
- **The launcher's Dictate** (`res/xml/writer_shortcuts.xml`): an intent to `MainActivity`, which the page reads (`dictate_asked`) and opens `/dictate`.

Every start goes through the page: the webview's JavaScript calls `dictate_start`. Nothing in the app can listen unless `MainActivity` and its webview are running. That matters for the car, where the phone is locked in a pocket or a cradle and Writer's activity isn't open.

## What Android Auto allows

### Categories

Android Auto supports only certain kinds of app ([Android for Cars overview](https://developer.android.com/training/cars), [Google I/O 2025 post](https://android-developers.googleblog.com/2025/05/android-for-cars-google-io-2025.html)):

| Category | Built with | On Android Auto | Play tracks |
|---|---|---|---|
| Media (audio) | `MediaBrowserService` (templated media in early access) | yes | all |
| Messaging notifications | `MessagingStyle` notifications | yes | all |
| Templated messaging, calling | Car App Library | yes | internal and closed testing only (beta) |
| Navigation, POI, IoT, weather | Car App Library | yes | all |
| Games | parked only | yes | all |
| Video, browsers | parked | Automotive OS only | |

There is no category for note-taking, journaling, dictation or productivity. The quality guidelines say "the app must not include features outside the app types intended for cars" (PC-1, [car app quality](https://developer.android.com/docs/quality-guidelines/car-app-quality)). IoT is for "relevant actions on connected devices". Messaging must be peer-to-peer (MF-5), and long-form messaging such as email is not permitted (MF-4).

So **a dictation app is not allowed on Play for Android Auto**. Car apps get a manual review beyond Play's usual one, and an app outside the categories would fail it.

### Play review, by track

From [Distribute to cars](https://developer.android.com/training/cars/distribute), the car form factor's review by track:

| Track | Car review |
|---|---|
| Internal app sharing (Android Auto only) | none |
| Internal testing | none |
| Closed testing | non-blocking (told it's non-compliant, still approved) |
| Open testing, production | blocking |

Android Auto is added in the Play Console under *Advanced settings → Form factors*. The internal testing track takes up to 100 testers, the owner included, with no review. This is the documented way to get an app onto a real car without the store's review.

### Driver distraction

For templated apps ([car app quality](https://developer.android.com/docs/quality-guidelines/car-app-quality)): templates only, no animation, no automatically scrolling text, tasks done in five screens or fewer, buttons answer within two seconds, and no images but those allowed. The host limits how much a template shows while driving, and keyboards are not offered while driving. A dictation screen fits within these: one screen, one button to start, Pause and Done, and a line saying what's been kept. It shouldn't show the words as they're heard. Live text on the car's screen is distracting, and it isn't what the driver needs.

## The microphone

`CarAudioRecord` ([guide](https://developer.android.com/training/cars/apps/library/car-microphone), [reference](https://developer.android.com/reference/androidx/car/app/media/CarAudioRecord)):

- Car App Library 1.3.0+, Car API level 5 (`@RequiresCarApi(5)`).
- `AUDIO_CONTENT_SAMPLING_RATE = 16000`, `AUDIO_CONTENT_MIME = "audio/l16"`, read buffers of 512 bytes. The page doesn't state the bit depth or channels. L16 is 16-bit linear PCM, presumably mono, which the spike should confirm.
- Needs `RECORD_AUDIO` (Writer already declares and asks for it) and audio focus, `AUDIOFOCUS_GAIN_TRANSIENT_EXCLUSIVE` with `CONTENT_TYPE_SPEECH`, which stops the car's media while it listens. Stop on focus loss.
- `read()` returns -1 when the driver dismisses the microphone on the car's screen.

This is the car's own microphone, carried over Android Auto's link. It's the one the car tuned for the cabin, and it works the same with wired and wireless Android Auto. The samples come up in Kotlin as `ByteArray`. Converted to `f32`, they go straight into `Listener::feed`, at the rate the model already wants, with no resampling.

Assistant or Gemini isn't needed, and neither is Android's `SpeechRecognizer`. Writer's own model hears, on the phone, as now.

### Without the Car App Library

- **Messaging notifications** (allowed with *Unknown sources*): Writer could post a `MessagingStyle` conversation, "Writer", when Android Auto connects, and the driver replies to it by voice. But Android Auto transcribes the reply with Google's speech, and Writer gets only the text, through `RemoteInput` ([notification messaging](https://developer.android.com/training/cars/communication/notification-messaging)). That isn't Writer's model, and Writer can't say whether it's heard on the device. Each reply is one short utterance, and a long one is cut off or misheard. It breaks Play's messaging rules, but it would work sideloaded. It's a fallback, not the feature asked for.
- **A media app**: a `MediaBrowserService` with a "Dictate" item that starts listening when played. Starting a microphone foreground service from the background is refused on Android 14 unless an exemption applies. A media button or a media session isn't one; a notification action, a widget and a system component are ([while-in-use restrictions](https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start)). It would also hear the phone's microphone, not the car's. Not recommended.
- **Gemini's "take a note"**: Gemini in Android Auto takes notes into Google Keep, Tasks and Samsung Notes. Third-party apps are "planned" ([Google blog](https://blog.google/products/android/android-auto-gemini-tips/)), and Car App Actions list no notes intent ([App Actions for cars](https://developer.android.com/guide/app-actions/cars)). Not available to Writer today.

## How a voice-only flow would work

1. The phone connects to the car. Writer's icon is in Android Auto's launcher (a Car App Library app declares its category and `minCarApiLevel` in its manifest).
2. The driver taps Writer on the car's screen, or asks Gemini to "open Writer". Gemini opening car apps by name is likely but unverified for this app; see the open questions.
3. Writer's car screen opens straight into listening: a `MessageTemplate` with "Listening. What you say is kept on your phone.", and Pause and Done. Listening on open is one less tap while driving. The first time, if the microphone isn't allowed yet, `CarContext.requestPermissions` asks on the phone, and the car's screen says to look at the phone only when parked (VI-1).
4. `CarAudioRecord` feeds Kotlin. Kotlin hands frames over JNI to Rust, where `Listener::feed` hears them and each settled phrase goes into a new `dictations/<id>.md` with `kept::add_phrase`. Nothing waits on the webview.
5. The car's screen counts what's kept ("3 phrases kept"), and Pause and Done end it. On Done, losing audio focus or the driver dismissing the microphone, the last phrase is settled and kept.
6. Later, on the phone, the shelf shows the dictation in the Dictate inbox. The owner places it into today's journal entry or a note, as with any dictation from the shelf.

Placing the words into a chosen book from the car is possible later (a `ListTemplate` of books, or "Today's entry" for a journal), but it adds screens and choices while driving. The inbox needs none.

### Try first, with no code

Writer's dictation already prefers a Bluetooth headset's microphone (#261), and a car's hands-free link is one. Started from the phone before driving (the launcher's Dictate), with the phone connected to the car by Bluetooth, it may already hear through the car's microphone, and it keeps listening with the screen locked (#262). Worth ten minutes in the car to find out:

- whether the car's hands-free input shows up in dictation's settings and is heard;
- whether opening it (SCO, a "call" link) mutes the radio or shows a call on the car's screen;
- whether it still works while Android Auto, wireless especially, holds the car's audio.

This starts on the phone, so it should happen before setting off. It doesn't make Writer appear on the car's screen.

## Pieces to build

Sizes: S is a day or two, M up to a week, L more.

| # | Piece | Size | Notes |
|---|---|---|---|
| 1 | **Spike**: a bare car screen that records `CarAudioRecord` to a WAV file; run on the DHU with `mic play`; installed on the owner's phone with Play as its installer, to see whether it shows in the car | S | Answers the questions below before anything else is built. Would be throwaway code on a branch. |
| 2 | Car App Library in the Android plugin's Gradle project; a `CarAppService` and `Session`; `automotive_app_desc.xml`, the `com.google.android.gms.car.application` meta-data, a category and `minCarApiLevel` 5 in the manifest | S | The plugin's manifest is merged into the app's (`android-plugin/android/src/main/AndroidManifest.xml`). |
| 3 | **JNI bridge to the speech crate**: `open(models, language)`, `feed(id, samples)`, `stop()` exported from `writer_mobile_lib` (or a small cdylib), loaded by the car service with no activity or webview; the phrases kept with `kept::add_phrase` | M | The load-bearing piece. It must share the one model with the page's dictation (one `Listener`, under a lock), and the car must refuse to start while the phone is dictating, or the other way round. Loading the model takes a moment, so open it when the car connects rather than when Dictate is tapped. |
| 4 | The car's screens: listening, paused, done; audio focus; the microphone permission asked on the phone; what's kept said in words, not shown as text | M | Words in the writer's terms: "kept", never "saved to config". |
| 5 | The inbox: nothing new. The shelf already lists `dictations/<id>.md`. Perhaps a line saying where it came from ("Dictated in the car") | S | D25's file format stays as it is. |
| 6 | Tests: JVM tests for the screen's state, as `InputTest`/`RemindersTest` do; `androidx.car.app:app-testing` (`TestCarContext`, `ScreenController`); Rust tests for the bridge on a clip, as dictation's own tests do; a manual DHU run with `mic play` of the e2e's LibriSpeech clip | M | The DHU needs a phone or emulator with Android Auto from Play and a signed-in account. That's not practical in CI, so it's a documented local check. |
| 7 | **Distribution**: a Play Console account, the app on the internal testing track with the Android Auto form factor, an AAB from CI uploaded there | S–M | Play App Signing can use the owner's existing CI key as the app signing key, so the phone's install keeps its data. After that, the phone has to update only from Play. An APK from the GitHub release installed over it would make the browser its installer, and Writer would leave the car's screen. |

Roughly two to three weeks in all, most of it in 3, 4 and 6.

## Testing

- **Desktop Head Unit** ([DHU](https://developer.android.com/training/cars/testing/dhu)): from the SDK Manager (*Android Auto Desktop Head Unit Emulator*, into `extras/google/auto/`), run against a phone in developer mode, by USB (`./desktop-head-unit --usb`) or adb (`adb forward tcp:5277 tcp:5277`, then *Start head unit server*). On Linux it needs glibc 2.32+ and `libc++1`/`libc++abi1`. It takes the computer's microphone (`mic begin`) or plays a recording (`mic play file.wav`), which suits a repeatable check with the e2e's clip. `restrict all` simulates driving, and `day`/`night` switch the theme. The emulator should work too, given Android Auto from Play and a signed-in account. The project's Android 36 `google_apis` image has no Play, so it would need a `google_apis_playstore` image.
- **A real car** isn't needed to develop it, but it's needed once before calling it done: for the car's microphone in a moving cabin, wireless Android Auto, and how the phone's CPU copes with the model while Maps runs.
- Whether the DHU itself enforces the Play-installer rule isn't documented. It's part of the spike.

## Sideloading

- Android Auto's developer settings (tap *Version and permission info* ten times) have *Unknown sources*. Per [Google's testing page](https://developer.android.com/training/cars/testing), it covers media, messaging notifications and parked apps, **not Car App Library apps**. A third-party project ([UnknownAuto](https://github.com/GitMag/UnknownAuto/wiki)) says the same: a Car App Library app runs only if Android believes Play installed it.
- So the CI's APK, installed from the GitHub release in the phone's browser, would not appear in the car. Two ways round it:
  - **Play's internal testing track** (documented, recommended): a one-time Play developer fee, an AAB uploaded from CI, the owner as the only tester, and no car review on that track.
  - **adb with Play as installer**: `adb install -i com.android.vending writer-android.apk` records Play as the installer. Whether Android Auto accepts that on current versions is unverified, and Android 14's update ownership may get in the way. The spike tries it. It's a workaround for the owner's own phone, not a way to distribute.
- Both mean the phone's copy no longer comes from the browser. Today's way of updating, the `android-latest` release, would have to change, or the car's feature would come and go with each install.

## Risks and open questions for the owner

1. **Distribution.** Are you willing to put Writer on Play's internal testing track (a Play developer account, Play App Signing with the CI key, CI uploading to it) so it shows in the car? If not, the adb workaround is unproven, and the messaging-notification fallback gives up Writer's own model.
2. **The category.** No category fits, so the manifest would claim one (IoT is the least wrong). That's acceptable for an internal track only you use, and it must never be promoted to production. Is a feature like that acceptable in Writer, given *Writer should not try to be everything to everyone*? It belongs in the Android shell, like the share target, not in the base. It could be built off by default and shown only once Android Auto connects.
3. **Where the words go.** The Dictate inbox, placed later on the phone (recommended), or straight into today's journal entry? Straight into a book needs the engine, which runs in the webview, so the car would have to wake the activity, or write the entry from Rust and duplicate what the engine does.
4. **Starting by voice.** Will "Hey Google, open Writer" open a car app installed from the internal track? Unverified. Otherwise it's one tap on the car's screen.
5. **When Writer isn't on the car's screen.** If Maps is in front, does the car keep Writer's microphone open? Probably not: `CarAudioRecord` is tied to the car's screen. The spike should find out. Dictating with navigation on screen may not be possible.
6. **The phone's load.** The model and Maps together on a phone in a warm car: heat and battery. To measure in the car.
7. **Unknowns the docs leave open:** `CarAudioRecord`'s bit depth and channels; whether a session has a time limit; whether the DHU enforces the installer rule.
8. **Try the Bluetooth route first** (*Try first*, above). If it hears well, a good part of the need may be met with no new code, short of seeing Writer on the car's screen.

## Sources

- Android for Cars overview and categories: https://developer.android.com/training/cars
- Car App Library: https://developer.android.com/training/cars/apps, https://developer.android.com/training/cars/apps/library, https://developer.android.com/training/cars/apps/library/glossary-concepts
- Car microphone: https://developer.android.com/training/cars/apps/library/car-microphone
- `CarAudioRecord`: https://developer.android.com/reference/androidx/car/app/media/CarAudioRecord
- Car app quality guidelines: https://developer.android.com/docs/quality-guidelines/car-app-quality
- Distribute to cars (review by track): https://developer.android.com/training/cars/distribute
- Testing, and *Unknown sources*: https://developer.android.com/training/cars/testing
- Desktop Head Unit: https://developer.android.com/training/cars/testing/dhu
- Messaging: https://developer.android.com/training/cars/communication, https://developer.android.com/training/cars/communication/notification-messaging, https://developer.android.com/training/cars/communication/templated-messaging
- Foreground services that need while-in-use permissions: https://developer.android.com/develop/background-work/services/fgs/restrictions-bg-start
- App Actions for cars: https://developer.android.com/guide/app-actions/cars
- Android for Cars at Google I/O 2025: https://android-developers.googleblog.com/2025/05/android-for-cars-google-io-2025.html
- Gemini in Android Auto: https://blog.google/products/android/android-auto-gemini-tips/
- UnknownAuto (third-party, on Car App Library apps and the installer): https://github.com/GitMag/UnknownAuto/wiki
