package io.github.heffrey78.writer.android

import android.Manifest
import android.app.Activity
import android.content.ClipData
import android.content.ClipboardManager
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.AudioDeviceInfo
import android.media.AudioFocusRequest
import android.media.AudioManager
import android.net.Uri
import android.os.Build
import android.provider.OpenableColumns
import android.util.Log
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import android.view.ActionMode
import android.view.Menu
import android.view.View
import android.view.Window
import android.view.WindowManager
import android.webkit.WebResourceRequest
import android.webkit.WebResourceResponse
import android.webkit.WebView
import androidx.core.content.FileProvider
import androidx.core.content.IntentCompat
import androidx.core.view.ViewCompat
import androidx.core.view.WindowInsetsCompat
import androidx.webkit.ServiceWorkerClientCompat
import androidx.webkit.ServiceWorkerControllerCompat
import androidx.webkit.WebViewFeature
import app.tauri.annotation.Command
import app.tauri.PermissionState
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.Permission
import app.tauri.annotation.PermissionCallback
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSArray
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

/** The launcher shortcut's action (writer_shortcuts.xml). */
const val DICTATE = "io.github.heffrey78.writer.DICTATE"

@InvokeArg
class UrlArgs {
    lateinit var url: String
}

@InvokeArg
class PictureArgs {
    /** Base64. */
    lateinit var data: String
    /** Its file's name, by which the app that takes it knows its type: "map.jpg". */
    lateinit var name: String
}

@InvokeArg
class MicrophoneArgs {
    /** Ask for it, with Android's prompt, if it isn't allowed yet. */
    var ask: Boolean = false
}

@InvokeArg
class ScreenArgs {
    var on: Boolean = false
}

@InvokeArg
class InputArgs {
    /** The input chosen in dictation's settings (an AudioDeviceInfo's id), or -1 for a headset if there is one. */
    var id: Int = -1
}

@InvokeArg
class BackgroundArgs {
    /** Listening: the service started, or its notification given the last phrase kept. */
    var on: Boolean = false
    var text: String = ""
}

@InvokeArg
class SelectionItem {
    lateinit var id: String
    lateinit var label: String
}

@InvokeArg
class SelectionArgs {
    var items: Array<SelectionItem> = arrayOf()
}

@InvokeArg
class ShareArgs {
    lateinit var id: String
}

/** One of the next reminders, as the page hands it over (#313): see Reminder. */
@InvokeArg
class ReminderArg {
    lateinit var book: String
    lateinit var task: String
    lateinit var occurrence: String
    lateinit var wall: String
    var zone: String? = null
    var due: String? = null
    var until: Long? = null
    var title: String = ""
    var bookTitle: String = ""
    var word: String = "Task"
}

@InvokeArg
class RemindersArgs {
    var reminders: Array<ReminderArg> = arrayOf()
}

/** One of a book's running timers, as the page hands it over (#497): see PageTimer. */
@InvokeArg
class TimerArg {
    lateinit var id: String
    var ends: Long = 0
    var title: String = ""
    var text: String = ""
    var path: String = ""
}

@InvokeArg
class TimersArgs {
    lateinit var book: String
    var timers: Array<TimerArg> = arrayOf()
}

@InvokeArg
class TimersLeftArgs {
    var book: String? = null
}

@InvokeArg
class TimingArgs {
    /** On the minute (true) or within ten minutes (false); unset, as it is. */
    var exact: Boolean? = null
}

@InvokeArg
class BytesArgs {
    /** Base64. */
    lateinit var data: String
}

/**
 * Writer's Android plugin (#52): the GitHub token sealed by an AES key kept in Android's keystore,
 * other sites opened in the phone's browser, the page kept clear of the system's bars, the page's
 * service worker given the app's own files, the microphone asked for, for dictation (#86), and
 * what other apps share with Writer kept for the page (#204).
 */
@TauriPlugin(
    permissions = [
        Permission(strings = [Manifest.permission.RECORD_AUDIO], alias = "microphone"),
        Permission(strings = [Manifest.permission.POST_NOTIFICATIONS], alias = "notifications"),
    ],
)
class WriterPlugin(private val activity: Activity) : Plugin(activity) {
    private var webView: WebView? = null

    override fun load(webView: WebView) {
        this.webView = webView
        keepClearOfBars(webView)
        serveTheWorker(webView)
        addToSelectionToolbar(webView)
        ReminderReceiver.onChange = { tellPage("writer-reminders") }
        TimerReceiver.onChange = { tellPage("writer-timers") }
        timersInFront(true)
        received(activity.intent)
    }

    /** A share while the app's open (its activity is singleTask): it comes as a new intent. */
    override fun onNewIntent(intent: Intent) {
        received(intent)
    }

    /**
     * What another app shared (#204), copied into the app's own storage at once, before the share
     * closes (an app may take back its permission to read it then), and kept there until the page has
     * written it into a book (`shareDone`): nothing's lost if the app is closed first. The page hears
     * of it with a `writer-shared` event, and asks for what's kept (`shares`) as it starts, too.
     */
    /** Dictate from the launcher's shortcut (#262), not yet taken by the page. */
    private var dictateAsked = false

    /** A reminder's task, tapped in its notification (#313), or a timer's page (#497), not yet opened by the page. */
    private var opened: JSObject? = null

    private fun received(intent: Intent?) {
        if (intent == null) return
        if (intent.action == OPEN_TASK) {
            intent.action = null
            val task = JSObject().put("book", intent.getStringExtra("book") ?: "").put("task", intent.getStringExtra("task") ?: "")
            opened = task
            webView?.post { webView?.evaluateJavascript("dispatchEvent(new CustomEvent('writer-open-task', { detail: $task }))", null) }
            return
        }
        if (intent.action == OPEN_PAGE) {
            intent.action = null
            val page = JSObject().put("path", intent.getStringExtra("path") ?: "")
            opened = page
            webView?.post { webView?.evaluateJavascript("dispatchEvent(new CustomEvent('writer-open-task', { detail: $page }))", null) }
            return
        }
        if (intent.action == DICTATE) {
            intent.action = null
            dictateAsked = true
            webView?.post { webView?.evaluateJavascript("dispatchEvent(new Event('writer-dictate'))", null) }
            return
        }
        val streams: List<Uri> = when (intent.action) {
            Intent.ACTION_SEND -> listOfNotNull(IntentCompat.getParcelableExtra(intent, Intent.EXTRA_STREAM, Uri::class.java))
            Intent.ACTION_SEND_MULTIPLE -> IntentCompat.getParcelableArrayListExtra(intent, Intent.EXTRA_STREAM, Uri::class.java) ?: emptyList()
            else -> emptyList()
        }
        val share = readShare(intent.action, intent.type, streams, intent.getCharSequenceExtra(Intent.EXTRA_TEXT), intent.getCharSequenceExtra(Intent.EXTRA_SUBJECT)) ?: return
        // Taken: not again when Android makes the activity anew with the same intent (the phone turned).
        intent.action = null
        Thread {
            try {
                keep(share)
                webView?.post { webView?.evaluateJavascript("dispatchEvent(new Event('writer-shared'))", null) }
            } catch (e: Exception) {
                Log.e("Writer", "Couldn't keep what was shared: ${e.message}")
            }
        }.start()
    }

    private fun sharesDir() = File(activity.filesDir, "shared")

    /**
     * A share in a folder of its own, shared/<id>: its pictures, and share.json saying what it is.
     * Whole, or not at all: written as <id>.part, and named <id> once it's all there. A picture that
     * can't be read (its app didn't let Writer) is left out, and the rest kept.
     */
    private fun keep(share: Shared<Uri>) {
        val id = "${System.currentTimeMillis()}"
        val part = File(sharesDir(), "$id.part").apply { deleteRecursively(); mkdirs() }
        try {
            val files = JSONArray()
            share.streams.forEachIndexed { i, uri ->
                try {
                    val resolver = activity.contentResolver
                    val type = resolver.getType(uri) ?: "image/jpeg"
                    if (!type.startsWith("image/")) return@forEachIndexed
                    val name = safeName(displayName(uri), "picture-${i + 1}")
                    val file = File(part, "$i-$name")
                    val copied = resolver.openInputStream(uri)?.use { input -> file.outputStream().use { input.copyTo(it) } } != null
                    if (copied) files.put(JSONObject().put("name", name).put("type", type).put("file", file.name))
                } catch (e: Exception) {
                    Log.w("Writer", "Couldn't read a shared picture: ${e.message}")
                }
            }
            if (files.length() == 0 && share.text == null) throw IllegalStateException("Nothing shared could be read.")
            val json = JSONObject().put("id", id).put("received", System.currentTimeMillis()).put("files", files)
            share.text?.let { json.put("text", it) }
            share.subject?.let { json.put("subject", it) }
            File(part, "share.json").writeText(json.toString())
            if (!part.renameTo(File(sharesDir(), id))) throw IllegalStateException("Couldn't keep the share.")
        } finally {
            part.deleteRecursively()
        }
    }

    private fun displayName(uri: Uri): String? = try {
        activity.contentResolver.query(uri, arrayOf(OpenableColumns.DISPLAY_NAME), null, null, null)?.use { c ->
            if (c.moveToFirst()) c.getString(0) else null
        }
    } catch (e: Exception) {
        null
    }

    /** What's been shared and not yet written into a book, oldest first: each with its pictures' bytes (base64). */
    @Command
    fun shares(invoke: Invoke) {
        Thread {
            try {
                val list = JSONArray()
                val kept = sharesDir().listFiles { f -> f.isDirectory && !f.name.endsWith(".part") }?.sortedBy { it.name } ?: emptyList()
                for (dir in kept) {
                    val json = JSONObject(File(dir, "share.json").readText())
                    val files = json.getJSONArray("files")
                    val pictures = JSONArray()
                    for (i in 0 until files.length()) {
                        val f = files.getJSONObject(i)
                        val bytes = File(dir, f.getString("file")).readBytes()
                        pictures.put(JSONObject().put("name", f.getString("name")).put("type", f.getString("type")).put("data", Base64.encodeToString(bytes, Base64.NO_WRAP)))
                    }
                    json.remove("files")
                    list.put(json.put("pictures", pictures))
                }
                invoke.resolve(JSObject().put("shares", list))
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName)
            }
        }.start()
    }

    /** A share written into a book: its folder goes. */
    @Command
    fun shareDone(invoke: Invoke) {
        val id = invoke.parseArgs(ShareArgs::class.java).id
        if (!Regex("\\d+").matches(id)) return invoke.reject("No share “$id”.")
        File(sharesDir(), id).deleteRecursively()
        invoke.resolve()
    }

    /** The page's actions on selected text, as it last said (#95). */
    @Volatile private var selectionItems: List<SelectionItem> = emptyList()

    @Command
    fun selectionActions(invoke: Invoke) {
        selectionItems = invoke.parseArgs(SelectionArgs::class.java).items.toList()
        invoke.resolve()
    }

    /**
     * Writer's actions on selected text in Android's own selection toolbar, after its Cut, Copy and
     * Paste (#95). The page leaves a long-press to Android: a menu of its own took the focus, and the
     * keyboard with it, and showed beside Android's. Once the webview's toolbar has started, Writer's
     * items are added to it (the webview remakes only its own items as the selection changes); a tap
     * is a `writer-selection-action` event in the page, with the item's id.
     */
    private fun addToSelectionToolbar(webView: WebView) {
        val window = activity.window
        val inner = window.callback
        window.callback = object : Window.Callback by inner {
            override fun onActionModeStarted(mode: ActionMode) {
                inner.onActionModeStarted(mode)
                if (mode.type != ActionMode.TYPE_FLOATING || selectionItems.isEmpty()) return
                addItems(mode.menu, webView)
                mode.invalidate()
            }
        }
    }

    private fun addItems(menu: Menu, webView: WebView) {
        menu.removeGroup(WRITER_ITEMS)
        selectionItems.forEachIndexed { i, item ->
            menu.add(WRITER_ITEMS, FIRST_ITEM + i, LAST_ORDER + i, item.label).setOnMenuItemClickListener {
                webView.evaluateJavascript("dispatchEvent(new CustomEvent('writer-selection-action', { detail: ${JSONObject.quote(item.id)} }))", null)
                true
            }
        }
    }

    /**
     * The app went to the background: the page is told, with a `writer-background` event. Its
     * document stays "visible" (the webview's own onPause, which wry calls, doesn't hide it), and
     * the page saves the text it holds, and stops dictating, as it does when a browser hides it (#86).
     */
    override fun onPause() {
        webView?.evaluateJavascript("dispatchEvent(new Event('writer-background'))", null)
        timersInFront(false)
    }

    /** Back in front (#262): a dictation kept by the app while the page slept is taken back. */
    override fun onResume() {
        webView?.evaluateJavascript("dispatchEvent(new Event('writer-foreground'))", null)
        timersInFront(true)
    }

    /** Who rings a recipe's timers (#497): the page in front, or, behind it, their alarms. */
    private fun timersInFront(front: Boolean) {
        fronts.execute { runCatching { TimerReceiver.front(activity, front) }.onFailure { Log.e("Writer", "Timers: ${it.message}") } }
    }

    /** One at a time, in the order they came: behind and back at once must end in front. */
    private val fronts = java.util.concurrent.Executors.newSingleThreadExecutor()

    /**
     * The app draws edge to edge: the page is kept clear of the status and navigation bars, a
     * camera's cutout and the keyboard, which would otherwise cover the top bar and the line being
     * written.
     */
    private fun keepClearOfBars(webView: WebView) {
        val frame = webView.parent as? View ?: webView
        ViewCompat.setOnApplyWindowInsetsListener(frame) { view, insets ->
            val clear = insets.getInsets(WindowInsetsCompat.Type.systemBars() or WindowInsetsCompat.Type.displayCutout() or WindowInsetsCompat.Type.ime())
            view.setPadding(clear.left, clear.top, clear.right, clear.bottom)
            WindowInsetsCompat.CONSUMED
        }
        ViewCompat.requestApplyInsets(frame)
    }

    private fun serveTheWorker(webView: WebView) {
        // The engine's service worker (engine-sw.js) is fetched, and the requests it lets through
        // are made, outside the webview's own client: Android asks a service worker client, which
        // Tauri doesn't set, so they'd go to the network for a host that isn't there. Given the
        // webview's client, they're answered as the page's are.
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O || !WebViewFeature.isFeatureSupported(WebViewFeature.SERVICE_WORKER_SHOULD_INTERCEPT_REQUEST)) return
        val client = webView.webViewClient
        ServiceWorkerControllerCompat.getInstance().setServiceWorkerClient(object : ServiceWorkerClientCompat() {
            override fun shouldInterceptRequest(request: WebResourceRequest): WebResourceResponse? =
                client.shouldInterceptRequest(webView, request)
        })
    }

    /**
     * The picture menu's Copy picture (#371): the picture on Android's clipboard, as a content URI
     * to its bytes in the app's cache, which the app it's pasted into reads.
     */
    @Command
    fun copyPicture(invoke: Invoke) {
        try {
            val uri = pictureUri(invoke.parseArgs(PictureArgs::class.java))
            val clipboard = activity.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            clipboard.setPrimaryClip(ClipData.newUri(activity.contentResolver, "Picture", uri))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /** The picture menu's Save a copy… (#371): the share sheet, for Files, Photos or another app to keep it. */
    @Command
    fun sharePicture(invoke: Invoke) {
        try {
            val uri = pictureUri(invoke.parseArgs(PictureArgs::class.java))
            val send = Intent(Intent.ACTION_SEND)
                .setType(activity.contentResolver.getType(uri) ?: "image/*")
                .putExtra(Intent.EXTRA_STREAM, uri)
                .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            send.clipData = ClipData.newUri(activity.contentResolver, "Picture", uri)
            activity.startActivity(Intent.createChooser(send, "Save a copy").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /** A picture's bytes in the cache's pictures/ (the last few kept), and the URI other apps read it by. */
    private fun pictureUri(args: PictureArgs): Uri {
        val dir = File(activity.cacheDir, "pictures").apply { mkdirs() }
        dir.listFiles()?.sortedByDescending { it.lastModified() }?.drop(8)?.forEach { it.delete() }
        val name = File(args.name).name.ifBlank { "picture.png" }
        val file = File(dir, name)
        file.writeBytes(Base64.decode(args.data, Base64.NO_WRAP))
        return FileProvider.getUriForFile(activity, "${activity.packageName}.pictures", file)
    }

    /** Another site, in the phone's browser (or whichever app the writer opens such links with). */
    @Command
    fun view(invoke: Invoke) {
        try {
            val url = Uri.parse(invoke.parseArgs(UrlArgs::class.java).url)
            if (url.scheme != "https" && url.scheme != "http") throw IllegalArgumentException("Only web addresses open elsewhere.")
            activity.startActivity(Intent(Intent.ACTION_VIEW, url))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /**
     * Whether dictation may use the microphone: "granted", "prompt" (not asked yet, or Android
     * would ask again) or "denied" (refused for good: only Android's settings can allow it now).
     * With `ask`, Android's prompt first, where it would show one.
     */
    @Command
    fun microphone(invoke: Invoke) {
        val state = getPermissionState("microphone")
        if (state == PermissionState.GRANTED || state == PermissionState.DENIED || !invoke.parseArgs(MicrophoneArgs::class.java).ask) return microphoneAnswered(invoke)
        requestPermissionForAlias("microphone", invoke, "microphoneAnswered")
    }

    @PermissionCallback
    private fun microphoneAnswered(invoke: Invoke) {
        val state = when (getPermissionState("microphone")) {
            PermissionState.GRANTED -> "granted"
            PermissionState.DENIED -> "denied"
            else -> "prompt"
        }
        invoke.resolve(JSObject().put("state", state))
    }

    /**
     * The screen kept on while dictation listens (#97): the writer may set the phone down and talk,
     * and a screen that times out sends the app to the background, which stops dictating.
     */
    @Command
    fun keepScreenOn(invoke: Invoke) {
        val on = invoke.parseArgs(ScreenArgs::class.java).on
        activity.runOnUiThread {
            if (on) activity.window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            else activity.window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
            invoke.resolve()
        }
    }

    private val audio by lazy { activity.getSystemService(Context.AUDIO_SERVICE) as AudioManager }
    private var focus: AudioFocusRequest? = null
    private var routed = false
    /** Dictation is listening (between useInput and releaseInput). */
    private var using = false
    /** A call or another recorder took the microphone, and hasn't given it back. */
    private var interrupted = false

    private fun inputsNow(): List<Input> =
        audio.getDevices(AudioManager.GET_DEVICES_INPUTS).mapNotNull { d ->
            val kind = when (d.type) {
                AudioDeviceInfo.TYPE_BUILTIN_MIC -> InputKind.PHONE
                AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> InputKind.BLUETOOTH
                AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_USB_HEADSET, AudioDeviceInfo.TYPE_USB_DEVICE -> InputKind.WIRED
                else -> if (Build.VERSION.SDK_INT >= 31 && d.type == AudioDeviceInfo.TYPE_BLE_HEADSET) InputKind.BLUETOOTH else null
            } ?: return@mapNotNull null
            val name = if (kind == InputKind.PHONE) "This phone's microphone" else d.productName?.toString()?.ifBlank { null } ?: if (kind == InputKind.BLUETOOTH) "Bluetooth headset" else "Headset"
            Input(d.id, name, kind, if (Build.VERSION.SDK_INT >= 28) d.address ?: "" else "")
        }
            // The phone's own once, however many microphones it has inside.
            .distinctBy { if (it.kind == InputKind.PHONE) "phone" else "${it.kind}:${it.address}:${it.name}:${it.id}" }

    /** The microphones dictation can hear through now (#261): the phone's and any headset connected. */
    @Command
    fun inputs(invoke: Invoke) {
        val list = JSONArray()
        for (i in inputsNow()) list.put(JSONObject().put("id", i.id).put("name", i.name).put("bluetooth", i.kind == InputKind.BLUETOOTH))
        invoke.resolve(JSObject().put("inputs", list))
    }

    /**
     * Before dictation listens (#261): the input to hear through, chosen or a headset, made the
     * phone's communication device where it's Bluetooth (its microphone is only heard once Android
     * opens the headset's voice link), and audio focus held, so a call or another recorder pauses
     * dictation, not ends it. Its id, or -1 for Android's default.
     */
    @Command
    fun useInput(invoke: Invoke) {
        val input = chooseInput(inputsNow(), invoke.parseArgs(InputArgs::class.java).id.takeIf { it >= 0 })
        if (input?.kind == InputKind.BLUETOOTH) routed = routeTo(input)
        using = true
        holdFocus()
        invoke.resolve(JSObject().put("id", input?.id ?: -1))
    }

    /** Dictation stopped: the headset's voice link let go, and audio focus given back. */
    @Command
    fun releaseInput(invoke: Invoke) {
        if (routed) {
            if (Build.VERSION.SDK_INT >= 31) audio.clearCommunicationDevice() else @Suppress("DEPRECATION") audio.stopBluetoothSco()
            routed = false
        }
        using = false
        // Stopped by an interruption, focus is kept to hear it end: the page goes on then.
        if (!interrupted) letFocusGo()
        invoke.resolve()
    }

    private fun letFocusGo() {
        focus?.let { if (Build.VERSION.SDK_INT >= 26) audio.abandonAudioFocusRequest(it) }
        focus = null
    }

    private fun routeTo(input: Input): Boolean {
        if (Build.VERSION.SDK_INT >= 31) {
            // The communication device is the headset's output side: the same headset, by its address.
            val device = audio.availableCommunicationDevices.firstOrNull { (it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET) && it.address == input.address }
                ?: audio.availableCommunicationDevices.firstOrNull { it.type == AudioDeviceInfo.TYPE_BLUETOOTH_SCO || it.type == AudioDeviceInfo.TYPE_BLE_HEADSET }
            return device != null && audio.setCommunicationDevice(device)
        }
        @Suppress("DEPRECATION") audio.startBluetoothSco()
        @Suppress("DEPRECATION") audio.isBluetoothScoOn = true
        return true
    }

    private fun holdFocus() {
        if (Build.VERSION.SDK_INT < 26 || focus != null) return
        val request = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ASSISTANT).setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build())
            .setOnAudioFocusChangeListener { change ->
                when (focusChange(change)) {
                    FocusChange.INTERRUPTED -> {
                        interrupted = true
                        tellPage("writer-dictation-interrupted")
                    }
                    FocusChange.RESUMED -> if (interrupted) {
                        interrupted = false
                        // Given back: the page dictates again, asking for focus anew.
                        if (!using) letFocusGo()
                        tellPage("writer-dictation-resumed")
                    }
                    FocusChange.NONE -> {}
                }
            }
            .build()
        focus = request
        audio.requestAudioFocus(request)
    }

    private fun tellPage(event: String) {
        activity.runOnUiThread { webView?.evaluateJavascript("dispatchEvent(new Event('$event'))", null) }
    }

    /**
     * Dictation listening on with the screen locked (#262): the microphone service started (from the
     * app in front, as Android 14 requires), its notification given the last phrase kept, or stopped.
     */
    @Command
    fun listenInBackground(invoke: Invoke) {
        val args = invoke.parseArgs(BackgroundArgs::class.java)
        val intent = Intent(activity, DictationService::class.java)
        try {
            if (!args.on) {
                if (DictationService.running) activity.startService(intent.setAction(DictationService.STOP))
                DictationService.running = false
            } else {
                DictationService.onAction = { action -> tellPage(if (action == "pause") "writer-dictation-pause" else "writer-dictation-done") }
                intent.putExtra(DictationService.TEXT, args.text)
                if (Build.VERSION.SDK_INT >= 26) activity.startForegroundService(intent) else activity.startService(intent)
                DictationService.running = true
            }
        } catch (e: Exception) {
            // Not allowed now (Android refuses a microphone service started from behind): dictation
            // still works in front, and stops when the app goes, as before.
            Log.w("Writer", "Dictation's service: ${e.message}")
        }
        invoke.resolve()
    }

    /**
     * Whether Writer may show its notification while it listens (Android 13 and later ask): "granted",
     * "prompt" or "denied". With `ask`, Android's prompt first, where it would show one.
     */
    @Command
    fun notifications(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 33) return invoke.resolve(JSObject().put("state", "granted"))
        val state = getPermissionState("notifications")
        if (state == PermissionState.GRANTED || state == PermissionState.DENIED || !invoke.parseArgs(MicrophoneArgs::class.java).ask) return notificationsAnswered(invoke)
        requestPermissionForAlias("notifications", invoke, "notificationsAnswered")
    }

    @PermissionCallback
    private fun notificationsAnswered(invoke: Invoke) {
        val state = when (getPermissionState("notifications")) {
            PermissionState.GRANTED -> "granted"
            PermissionState.DENIED -> "denied"
            else -> "prompt"
        }
        invoke.resolve(JSObject().put("state", state))
    }

    /** Whether the launcher's Dictate opened the app, once: the page asks as it starts. */
    @Command
    fun dictateAsked(invoke: Invoke) {
        val asked = dictateAsked
        dictateAsked = false
        invoke.resolve(JSObject().put("asked", asked))
    }

    /**
     * The page's next reminders (#313), in place of the last, and the earliest armed. The page sends
     * them as it opens and whenever a task changes; the receiver re-arms from them on its own.
     */
    @Command
    fun setReminders(invoke: Invoke) {
        val list = invoke.parseArgs(RemindersArgs::class.java).reminders.map {
            Reminder(it.book, it.task, it.occurrence, it.wall, it.zone, it.due, it.until, it.title, it.bookTitle, it.word)
        }
        Thread {
            try {
                ReminderReceiver.replace(activity, list)
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName)
            }
        }.start()
    }

    /**
     * Reminders on the minute, or within ten minutes (the default, D26): `exact` sets it, unset asks.
     * On the minute needs exact alarms, which the writer grants in Android's settings, sent there
     * when it's asked for and not granted; until then, and if it's taken away, they're inexact.
     * Answers `{ exact, allowed }`: what the writer asked for, and whether Android allows it now.
     */
    @Command
    fun reminderTiming(invoke: Invoke) {
        val exact = invoke.parseArgs(TimingArgs::class.java).exact
        if (exact != null) ReminderReceiver.setExactWanted(activity, exact)
        val allowed = ReminderReceiver.exactAllowed(activity)
        if (exact == true && !allowed && Build.VERSION.SDK_INT >= 31) {
            try {
                activity.startActivity(Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}")))
            } catch (e: Exception) {
                Log.w("Writer", "No exact alarms' setting: ${e.message}")
            }
        }
        Thread { runCatching { ReminderReceiver.arm(activity) } }.start()
        invoke.resolve(JSObject().put("exact", ReminderReceiver.exactWanted(activity)).put("allowed", allowed))
    }

    /**
     * A book's running timers (#497), in place of its last, from its page, which rings them while it's
     * in front. Answers `{ exact, notifications, answers }`: whether Android lets them ring without the
     * page, and those answered in a notification that the page hasn't taken yet, `{ id, ends }`, without
     * `ends` for one stopped.
     */
    @Command
    fun setTimers(invoke: Invoke) {
        val args = invoke.parseArgs(TimersArgs::class.java)
        val list = args.timers.map { PageTimer(args.book, it.id, it.ends, it.title, it.text, it.path) }
        Thread {
            try {
                val answers = JSArray()
                for (a in TimerReceiver.handed(activity, args.book, list)) answers.put(JSObject().put("id", a.id).apply { a.ends?.let { put("ends", it) } })
                invoke.resolve(JSObject().put("exact", TimerReceiver.exactAllowed(activity)).put("notifications", TimerReceiver.notificationsAllowed(activity)).put("answers", answers))
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName)
            }
        }.start()
    }

    /** The book's page was left, or the page has just started with none: its timers ring from their alarms. */
    @Command
    fun timersLeft(invoke: Invoke) {
        val book = invoke.parseArgs(TimersLeftArgs::class.java).book
        Thread {
            try {
                TimerReceiver.left(activity, book)
                invoke.resolve()
            } catch (e: Exception) {
                invoke.reject(e.message ?: e.javaClass.simpleName)
            }
        }.start()
    }

    /** Android's setting that lets Writer's timers ring on time without the page. The reminders' own timing stays as it is. */
    @Command
    fun timerSettings(invoke: Invoke) {
        if (Build.VERSION.SDK_INT < 31) return invoke.resolve()
        try {
            activity.startActivity(Intent(android.provider.Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:${activity.packageName}")))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /** Android's settings for Writer's notifications: where the writer turns them on, after saying no. */
    @Command
    fun notificationSettings(invoke: Invoke) {
        try {
            activity.startActivity(Intent(android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(android.provider.Settings.EXTRA_APP_PACKAGE, activity.packageName))
            invoke.resolve()
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /** What a notification opened the app at, once: a reminder's task, `{ book, task }`, a timer's page, `{ path }`, or nothing. */
    @Command
    fun reminderOpened(invoke: Invoke) {
        val task = opened
        opened = null
        invoke.resolve(task ?: JSObject())
    }

    @Command
    fun seal(invoke: Invoke) = answer(invoke) { plain ->
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        cipher.iv + cipher.doFinal(plain)
    }

    @Command
    fun open(invoke: Invoke) = answer(invoke) { sealed ->
        val cipher = Cipher.getInstance(TRANSFORMATION)
        cipher.init(Cipher.DECRYPT_MODE, key(create = false), GCMParameterSpec(128, sealed, 0, NONCE))
        cipher.doFinal(sealed, NONCE, sealed.size - NONCE)
    }

    private fun answer(invoke: Invoke, work: (ByteArray) -> ByteArray) {
        try {
            val bytes = Base64.decode(invoke.parseArgs(BytesArgs::class.java).data, Base64.NO_WRAP)
            invoke.resolve(JSObject().put("data", Base64.encodeToString(work(bytes), Base64.NO_WRAP)))
        } catch (e: Exception) {
            invoke.reject(e.message ?: e.javaClass.simpleName)
        }
    }

    /** The app's key: made in the keystore the first time, and never leaving it. */
    private fun key(create: Boolean = true): SecretKey {
        val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
        (store.getKey(ALIAS, null) as SecretKey?)?.let { return it }
        if (!create) throw IllegalStateException("The key that sealed this is gone.")
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE)
        generator.init(
            KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                .setKeySize(256)
                .build(),
        )
        return generator.generateKey()
    }

    companion object {
        private const val KEYSTORE = "AndroidKeyStore"
        private const val ALIAS = "writer-secrets"
        private const val TRANSFORMATION = "AES/GCM/NoPadding"
        private const val NONCE = 12

        /** Writer's items in the selection toolbar: a group of their own, after Android's. */
        private const val WRITER_ITEMS = 0x77726974
        private const val FIRST_ITEM = 0x7772
        private const val LAST_ORDER = 1000
    }
}
