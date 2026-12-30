package io.github.heffrey78.writer.android

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

/** The tap on a timer: the app opened at its page (WriterPlugin reads it). */
const val OPEN_PAGE = "io.github.heffrey78.writer.OPEN_PAGE"

/**
 * A recipe's timers with the phone locked, or Writer behind or closed (#497). The page hands over
 * those running (`WriterPlugin.setTimers`), kept in `files/timers/timers.json`, and this receiver
 * arms an alarm for the next to end: an alarm clock's, which Android holds back for nothing. They
 * need exact alarms, which the writer allows in Android's settings; without them nothing is armed,
 * and the page says its timers ring only while it's open.
 *
 * In front, on the timer's own book, the page rings and nothing is shown here; as the app goes behind,
 * what's still unanswered is shown. Stop and +1 minute work with the app killed: the answer is kept
 * until the page has taken it. Reminders have alarms, a channel and a timing setting of their own.
 */
class TimerReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            val id = intent.getStringExtra(ID)
            when (intent.action) {
                FIRE -> ring(context)
                STOP -> if (id != null) answer(context) { it.stopped(id) }
                MORE -> if (id != null) answer(context) { it.oneMore(id, System.currentTimeMillis()) }
            }
        } catch (e: Exception) {
            Log.e("Writer", "Timers: ${e.message}")
        }
    }

    companion object {
        const val CHANNEL = "timers"
        const val FIRE = "io.github.heffrey78.writer.timers.FIRE"
        const val STOP = "io.github.heffrey78.writer.timers.STOP"
        const val MORE = "io.github.heffrey78.writer.timers.MORE"
        private const val ID = "timer"
        private const val TAG = "timer"

        /** Answered in a notification: the plugin tells the page, if it's there. */
        @Volatile var onChange: (() -> Unit)? = null

        /** The app is in front, and the book whose page is there to ring its own timers. */
        @Volatile private var inFront = false
        @Volatile private var shownBook: String? = null

        private fun file(context: Context, name: String) = File(File(context.filesDir, "timers").apply { mkdirs() }, name)

        private fun toJson(t: PageTimer) = JSONObject()
            .put("book", t.book).put("id", t.id).put("ends", t.ends).put("title", t.title).put("text", t.text).put("path", t.path).put("shown", t.shown)

        private fun read(context: Context): PhoneTimers {
            val file = file(context, "timers.json")
            if (!file.exists()) return PhoneTimers()
            val o = runCatching { JSONObject(file.readText()) }.getOrNull() ?: return PhoneTimers()
            fun <T : Any> each(name: String, read: (JSONObject) -> T): List<T> {
                val a = o.optJSONArray(name) ?: return emptyList()
                return (0 until a.length()).mapNotNull { i -> runCatching { read(a.getJSONObject(i)) }.getOrNull() }
            }
            return PhoneTimers(
                each("timers") { PageTimer(it.getString("book"), it.getString("id"), it.getLong("ends"), it.optString("title"), it.optString("text"), it.optString("path"), it.optBoolean("shown")) },
                each("answers") { TimerAnswer(it.getString("book"), it.getString("id"), if (it.has("ends")) it.getLong("ends") else null) },
            )
        }

        /** Written whole or not at all: to a temp file, then renamed over the old. */
        private fun writeWhole(file: File, text: String) {
            val part = File(file.parentFile, ".${file.name}.part")
            part.writeText(text)
            if (!part.renameTo(file)) throw IllegalStateException("Couldn't write ${file.name}.")
        }

        private fun write(context: Context, all: PhoneTimers) {
            val answers = all.answers.map { a -> JSONObject().put("book", a.book).put("id", a.id).apply { a.ends?.let { put("ends", it) } } }
            writeWhole(file(context, "timers.json"), JSONObject().put("timers", JSONArray(all.timers.map(::toJson))).put("answers", JSONArray(answers)).toString())
        }

        private fun notifications(context: Context) = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        /** Whether a timer can ring without the page: exact alarms allowed, and its notifications shown. */
        fun exactAllowed(context: Context) = ReminderReceiver.exactAllowed(context)

        fun notificationsAllowed(context: Context): Boolean {
            channel(context)
            val manager = notifications(context)
            return manager.areNotificationsEnabled() && manager.getNotificationChannel(CHANNEL)?.importance != NotificationManager.IMPORTANCE_NONE
        }

        // ——— What the page says ———

        /** `book`'s running timers, from its page: the answers it hasn't heard of come back. */
        fun handed(context: Context, book: String, list: List<PageTimer>): List<TimerAnswer> {
            val answers = synchronized(this) {
                shownBook = book
                val before = read(context)
                val after = before.handed(book, list)
                write(context, after)
                // Stopped or put off in the page: its notification goes.
                val waiting = after.timers.filter { it.shown }.map { it.id }.toSet()
                for (t in before.timers) if (t.shown && t.id !in waiting) notifications(context).cancel(TAG, t.id.hashCode())
                after.answers.filter { it.book == book }
            }
            if (inFront) quiet(context)
            arm(context)
            return answers
        }

        /** The book's page is gone, with the app still in front (the shelf): its timers ring from here. */
        fun left(context: Context, book: String?) {
            if (book == null || shownBook == book) shownBook = null
            ring(context)
        }

        fun front(context: Context, now: Boolean) {
            inFront = now
            if (now) quiet(context) else ring(context)
        }

        /** The page in front rings its own: their notifications go, and come back if it goes behind with them unanswered. */
        private fun quiet(context: Context) = synchronized(this) {
            val all = read(context)
            val ids = all.timers.filter { it.shown && it.book == shownBook }.map { it.id }.toSet()
            if (ids.isEmpty()) return@synchronized
            for (id in ids) notifications(context).cancel(TAG, id.hashCode())
            write(context, all.withShown(ids, false))
        }

        // ——— Alarms ———

        private fun alarm(context: Context) =
            PendingIntent.getBroadcast(context, 0, Intent(context, TimerReceiver::class.java).setAction(FIRE), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /** One alarm for the next to end, in place of any set before; none where Android doesn't allow it. */
        fun arm(context: Context) {
            val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            synchronized(this) {
                val all = read(context)
                val at = if (exactAllowed(context)) all.next(System.currentTimeMillis()) else null
                alarms.cancel(alarm(context))
                if (at != null) {
                    val path = all.timers.first { it.ends == at }.path
                    alarms.setAlarmClock(AlarmManager.AlarmClockInfo(at, open(context, path, 0)), alarm(context))
                }
                // What's armed, for the e2e run and for finding out why one didn't ring.
                writeWhole(file(context, "armed.json"), JSONObject().put("at", at ?: JSONObject.NULL).put("when", System.currentTimeMillis()).toString())
            }
        }

        /**
         * What has ended and isn't rung by a page shown, then the next armed. Only where alarms and
         * notifications are allowed: the page says which it is, and one that couldn't be shown isn't
         * taken as shown, so it still can be once they are.
         */
        fun ring(context: Context) {
            if (exactAllowed(context) && notificationsAllowed(context)) {
                val due = synchronized(this) {
                    val all = read(context)
                    val due = all.due(System.currentTimeMillis(), if (inFront) shownBook else null)
                    if (due.isNotEmpty()) write(context, all.withShown(due.map { it.id }.toSet(), true))
                    due
                }
                for (t in due) show(context, t)
            }
            arm(context)
        }

        /** Answered from a notification: kept for the page, and the page told if it's there. */
        private fun answer(context: Context, change: (PhoneTimers) -> PhoneTimers) {
            synchronized(this) {
                val before = read(context)
                val after = change(before)
                write(context, after)
                val waiting = after.timers.filter { it.shown }.map { it.id }.toSet()
                for (t in before.timers) if (t.shown && t.id !in waiting) notifications(context).cancel(TAG, t.id.hashCode())
            }
            arm(context)
            onChange?.invoke()
        }

        // ——— The notification ———

        /** Loud, as an alarm is, whatever the reminders' channel is set to. */
        private fun channel(context: Context) {
            val sound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM) ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            notifications(context).createNotificationChannel(
                NotificationChannel(CHANNEL, "Timers", NotificationManager.IMPORTANCE_HIGH).apply {
                    description = "A recipe's timers, when they end"
                    setSound(sound, AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_ALARM).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build())
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 500, 300, 500, 700)
                },
            )
        }

        private fun open(context: Context, path: String, code: Int): PendingIntent {
            val launch = (context.packageManager.getLaunchIntentForPackage(context.packageName) ?: Intent()).setAction(OPEN_PAGE).putExtra("path", path).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            return PendingIntent.getActivity(context, code, launch, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
        }

        /** "Time's up: Step 3: Add the chickpeas…", the recipe under it, ringing until it's answered. On the lock screen it's only "Writer: a timer". */
        private fun show(context: Context, t: PageTimer) {
            channel(context)
            val code = t.id.hashCode()
            val action = { name: String -> PendingIntent.getBroadcast(context, code, Intent(context, TimerReceiver::class.java).setAction(name).putExtra(ID, t.id), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
            val icon = android.R.drawable.ic_lock_idle_alarm
            val note = Notification.Builder(context, CHANNEL)
                .setSmallIcon(icon)
                .setContentTitle("Time’s up: ${t.title}")
                .setContentText(t.text)
                .setCategory(Notification.CATEGORY_ALARM)
                .setWhen(t.ends)
                .setShowWhen(true)
                .setOngoing(true)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(Notification.Builder(context, CHANNEL).setSmallIcon(icon).setContentTitle("Writer: a timer").build())
                .setContentIntent(open(context, t.path, code))
                .addAction(Notification.Action.Builder(null, "Stop", action(STOP)).build())
                .addAction(Notification.Action.Builder(null, "+1 minute", action(MORE)).build())
                .build()
            note.flags = note.flags or Notification.FLAG_INSISTENT
            notifications(context).notify(TAG, code, note)
        }
    }
}
