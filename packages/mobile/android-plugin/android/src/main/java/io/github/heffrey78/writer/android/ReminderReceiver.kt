package io.github.heffrey78.writer.android

import android.app.AlarmManager
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.os.Build
import android.text.format.DateFormat
import android.util.Log
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import java.util.Date

/** The tap on a reminder: the app opened at its task (WriterPlugin reads it). */
const val OPEN_TASK = "io.github.heffrey78.writer.OPEN_TASK"

/**
 * Reminders on the phone (#313, D26): AlarmManager alarms, whether or not the app runs. The page
 * hands over the next reminders as wall-clock times (`WriterPlugin.setReminders`), kept in
 * `files/reminders/list.json`; this receiver arms one alarm for the earliest, shows what's due when
 * it goes off, and arms the next. It reads the list again after a reboot, an update of the app, and a
 * change of zone or clock, so each is re-armed without the page, the unzoned reminders on the new
 * clock and the zoned ones at their instant.
 *
 * Done and Snooze come here too, and work with the app killed: Done keeps the tick in the config
 * folder's `pending-ticks/` for the engine to write into the book when the page next wakes (the
 * engine checks the book's file hasn't changed underneath; this can't); Snooze keeps one file in its
 * `snoozes/`, which the page's next list includes. Neither is ever written into a book from here.
 */
class ReminderReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        try {
            when (intent.action) {
                DONE -> done(context, intent)
                SNOOZE -> snooze(context, intent)
                FIRE -> fire(context)
            }
        } catch (e: Exception) {
            Log.e("Writer", "Reminders: ${e.message}")
        }
    }

    /**
     * Android's own news, apart from the reminders' own receiver (which isn't exported, so no other
     * app can press Done): a reboot, an update of the app, a new zone or clock, exact alarms allowed.
     * Each arms the next reminder again from the list, without the page.
     */
    class Rearm : BroadcastReceiver() {
        override fun onReceive(context: Context, intent: Intent) {
            if (intent.action !in REARM) return
            try {
                arm(context)
            } catch (e: Exception) {
                Log.e("Writer", "Reminders: ${e.message}")
            }
            // A recipe's timers too (#497), with any that ended while the phone was off.
            try {
                TimerReceiver.ring(context)
            } catch (e: Exception) {
                Log.e("Writer", "Timers: ${e.message}")
            }
        }
    }

    companion object {
        private val REARM = setOf(
            Intent.ACTION_BOOT_COMPLETED,
            Intent.ACTION_MY_PACKAGE_REPLACED,
            Intent.ACTION_TIMEZONE_CHANGED,
            Intent.ACTION_TIME_CHANGED,
            "android.app.action.SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED",
        )
        const val CHANNEL = "reminders"
        const val FIRE = "io.github.heffrey78.writer.reminders.FIRE"
        const val DONE = "io.github.heffrey78.writer.reminders.DONE"
        const val SNOOZE = "io.github.heffrey78.writer.reminders.SNOOZE"
        const val SNOOZE_MS = 10 * 60 * 1000L
        private const val EXTRA = "reminder"
        private const val PREFS = "writer-reminders"
        private const val EXACT = "exact"

        /** Done or Snooze pressed: the plugin tells the page, if it's there, so it writes the tick now. */
        @Volatile var onChange: (() -> Unit)? = null

        private fun folder(context: Context) = File(context.filesDir, "reminders").apply { mkdirs() }

        /** The config folder the engine keeps this device's own things in (the host's configDir, ports/src/host.rs). */
        private fun config(context: Context) = File(context.applicationInfo.dataDir, "config")

        // ——— The list, and what's been shown ———

        fun toJson(r: Reminder): JSONObject = JSONObject()
            .put("book", r.book).put("task", r.task).put("occurrence", r.occurrence).put("wall", r.wall)
            .put("title", r.title).put("bookTitle", r.bookTitle).put("word", r.word)
            .apply {
                r.zone?.let { put("zone", it) }
                r.due?.let { put("due", it) }
                r.until?.let { put("until", it) }
            }

        fun fromJson(o: JSONObject) = Reminder(
            book = o.getString("book"),
            task = o.getString("task"),
            occurrence = o.getString("occurrence"),
            wall = o.getString("wall"),
            zone = o.optString("zone").ifEmpty { null },
            due = o.optString("due").ifEmpty { null },
            until = if (o.has("until")) o.getLong("until") else null,
            title = o.optString("title"),
            bookTitle = o.optString("bookTitle"),
            word = o.optString("word").ifEmpty { "Task" },
        )

        private fun readList(context: Context): List<Reminder> {
            val file = File(folder(context), "list.json")
            if (!file.exists()) return emptyList()
            val array = JSONArray(file.readText())
            return (0 until array.length()).mapNotNull { runCatching { fromJson(array.getJSONObject(it)) }.getOrNull() }
        }

        /** Written whole or not at all: to a temp file, then renamed over the old. */
        private fun writeAtomically(file: File, text: String) {
            file.parentFile?.mkdirs()
            val part = File(file.parentFile, ".${file.name}.part")
            part.writeText(text)
            if (!part.renameTo(file)) throw IllegalStateException("Couldn't write ${file.name}.")
        }

        private fun writeList(context: Context, list: List<Reminder>) =
            writeAtomically(File(folder(context), "list.json"), JSONArray().apply { list.forEach { put(toJson(it)) } }.toString())

        private class Shown(val fired: MutableSet<String>, val done: MutableSet<String>)

        private fun readShown(context: Context): Shown {
            val file = File(folder(context), "shown.json")
            val o = if (file.exists()) runCatching { JSONObject(file.readText()) }.getOrNull() ?: JSONObject() else JSONObject()
            val set = { name: String -> o.optJSONArray(name)?.let { a -> (0 until a.length()).map { a.getString(it) } }.orEmpty().toMutableSet() }
            return Shown(set("fired"), set("done"))
        }

        private fun writeShown(context: Context, shown: Shown) =
            writeAtomically(File(folder(context), "shown.json"), JSONObject().put("fired", JSONArray(shown.fired.toList())).put("done", JSONArray(shown.done.toList())).toString())

        /**
         * The page's next reminders, in place of the last: what's been shown, or ticked by Done, is
         * remembered only while it's still in the list. Then the earliest is armed.
         */
        fun replace(context: Context, list: List<Reminder>) {
            synchronized(this) {
                writeList(context, list)
                val shown = readShown(context)
                shown.fired.retainAll(list.map { it.key }.toSet())
                shown.done.retainAll(list.map { it.occurrenceKey }.toSet())
                writeShown(context, shown)
            }
            arm(context)
        }

        // ——— Alarms ———

        /** Whether the writer asked for reminders on the minute. */
        fun exactWanted(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getBoolean(EXACT, false)

        fun setExactWanted(context: Context, on: Boolean) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().putBoolean(EXACT, on).apply()

        /** Whether Android lets Writer set exact alarms now (granted by the writer since Android 12; taken away at any time). */
        fun exactAllowed(context: Context): Boolean =
            Build.VERSION.SDK_INT < 31 || (context.getSystemService(Context.ALARM_SERVICE) as AlarmManager).canScheduleExactAlarms()

        private fun alarm(context: Context, code: Int) =
            PendingIntent.getBroadcast(context, code, Intent(context, ReminderReceiver::class.java).setAction(FIRE), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)

        /**
         * One alarm for the earliest reminder still waiting, in place of any set before. On the minute
         * when the writer asked and Android allows it. Otherwise two inexact ones for the same time,
         * which need no permission: a window of ten minutes, which comes in time while the phone's
         * awake but waits out Doze, and one allowed while idle, which wakes Doze; whichever comes
         * first shows the reminder, and the other finds nothing due.
         */
        fun arm(context: Context) {
            val alarms = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
            val now = System.currentTimeMillis()
            val at = synchronized(this) {
                val shown = readShown(context)
                ReminderTimes.next(readList(context), now, ZoneId.systemDefault(), shown.fired, shown.done)
            }
            val exact = exactWanted(context) && exactAllowed(context)
            alarms.cancel(alarm(context, 0))
            alarms.cancel(alarm(context, 1))
            if (at != null) {
                if (exact) alarms.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(context, 0))
                else {
                    alarms.setWindow(AlarmManager.RTC_WAKEUP, at, ReminderTimes.WINDOW_MS, alarm(context, 0))
                    alarms.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, at, alarm(context, 1))
                }
            }
            // What's armed, for the e2e run and for finding out why one didn't come.
            writeAtomically(File(folder(context), "armed.json"), JSONObject().put("at", at ?: JSONObject.NULL).put("exact", exact).put("when", now).put("zone", ZoneId.systemDefault().id).toString())
        }

        /** The alarm: each reminder due now shown, then the next armed. */
        private fun fire(context: Context) {
            val due = synchronized(this) {
                val shown = readShown(context)
                val due = ReminderTimes.dueNow(readList(context), System.currentTimeMillis(), ZoneId.systemDefault(), shown.fired, shown.done)
                shown.fired.addAll(due.map { it.key })
                writeShown(context, shown)
                due
            }
            for (r in due) show(context, r)
            arm(context)
        }

        // ——— The notification ———

        private fun notificationId(r: Reminder) = r.occurrenceKey.hashCode()

        fun channel(context: Context) {
            if (Build.VERSION.SDK_INT < 26) return
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            manager.createNotificationChannel(NotificationChannel(CHANNEL, "Reminders", NotificationManager.IMPORTANCE_DEFAULT).apply { description = "Your tasks' reminders, at the time you set" })
        }

        private fun builder(context: Context) = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(context, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(context)

        /** The task's time as the phone shows it: the time alone today, with its day otherwise. */
        private fun shownTime(context: Context, r: Reminder): String {
            val zone = ZoneId.systemDefault()
            val at = ReminderTimes.instantOf(r.copy(until = null, wall = r.due ?: r.wall), zone)
            val time = DateFormat.getTimeFormat(context).format(Date(at))
            val day = Instant.ofEpochMilli(at).atZone(zone).toLocalDate()
            return if (day == LocalDate.now(zone)) time else "${DateFormat.getMediumDateFormat(context).format(Date(at))}, $time"
        }

        private fun extras(intent: Intent, r: Reminder) = intent.putExtra(EXTRA, toJson(r).toString())

        /**
         * "To do: Morning pages", then "A Year at the Estuary · 07:30": the task, the book and the time,
         * standing on their own for TalkBack. On the lock screen only "Writer: a reminder". Done, Snooze,
         * and a tap that opens the task.
         */
        fun show(context: Context, r: Reminder) {
            channel(context)
            val id = notificationId(r)
            val launch = context.packageManager.getLaunchIntentForPackage(context.packageName) ?: return
            val open = PendingIntent.getActivity(context, id, launch.setAction(OPEN_TASK).putExtra("book", r.book).putExtra("task", r.task).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
            val action = { name: String, code: Int -> PendingIntent.getBroadcast(context, id * 4 + code, extras(Intent(context, ReminderReceiver::class.java).setAction(name), r), PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT) }
            val title = "${r.word}: ${r.title}"
            val text = listOf(r.bookTitle, shownTime(context, r)).filter { it.isNotBlank() }.joinToString(" · ")
            val public = builder(context).setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Writer: a reminder").build()
            val note = builder(context)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle(title)
                .setContentText(text)
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(public)
                .setContentIntent(open)
                .setAutoCancel(true)
                .addAction(Notification.Action.Builder(null, "Done", action(DONE, 1)).build())
                .addAction(Notification.Action.Builder(null, "Snooze 10 min", action(SNOOZE, 2)).build())
                .build()
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).notify(TAG, id, note)
        }

        private const val TAG = "reminder"

        private fun reminderOf(intent: Intent) = intent.getStringExtra(EXTRA)?.let { fromJson(JSONObject(it)) }

        /** Only names that are names, as the engine takes them (tasks.ts), in a file's name. */
        private val NAME = Regex("^[A-Za-z0-9_-]{1,64}$")
        private val DAY = Regex("^\\d{4}-\\d{2}-\\d{2}$")

        private fun named(r: Reminder) = NAME.matches(r.book) && NAME.matches(r.task) && DAY.matches(r.occurrence)

        /**
         * Done: the tick kept on the phone, `config/pending-ticks/<book>.<task>.<day>.json`, which the
         * engine writes into the book on the page's next wake (`POST /api/tasks/pending`). The
         * occurrence's other reminders are let go, and the notification says "Done" at once.
         */
        private fun done(context: Context, intent: Intent) {
            val r = reminderOf(intent) ?: return
            if (!named(r)) return
            writeAtomically(File(config(context), "pending-ticks/${r.book}.${r.task}.${r.occurrence}.json"), JSONObject().put("book", r.book).put("task", r.task).put("on", r.occurrence).toString())
            synchronized(this) {
                val shown = readShown(context)
                shown.done.add(r.occurrenceKey)
                writeShown(context, shown)
            }
            val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
            channel(context)
            val said = builder(context)
                .setSmallIcon(android.R.drawable.ic_popup_reminder)
                .setContentTitle("Done: ${r.title}")
                .setContentText(r.bookTitle)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setPublicVersion(builder(context).setSmallIcon(android.R.drawable.ic_popup_reminder).setContentTitle("Writer: done").build())
                .setOnlyAlertOnce(true)
                .apply { if (Build.VERSION.SDK_INT >= 26) setTimeoutAfter(4000) }
                .build()
            manager.notify(TAG, notificationId(r), said)
            arm(context)
            onChange?.invoke()
        }

        /**
         * Snooze: reminded again in ten minutes, on this phone only. The snooze is kept in
         * `config/snoozes/` as the engine keeps the app's own, so the page's next list has it, and
         * added to the list now, for the app may not open before then.
         */
        private fun snooze(context: Context, intent: Intent) {
            val r = reminderOf(intent) ?: return
            if (!named(r)) return
            val until = System.currentTimeMillis() + SNOOZE_MS
            writeAtomically(File(config(context), "snoozes/${r.book}.${r.task}.${r.occurrence}.json"), JSONObject().put("book", r.book).put("task", r.task).put("on", r.occurrence).put("until", until).toString())
            synchronized(this) {
                writeList(context, readList(context) + r.copy(until = until))
            }
            (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancel(TAG, notificationId(r))
            arm(context)
            onChange?.invoke()
        }
    }
}
