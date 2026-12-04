package io.github.heffrey78.writer.android

import java.time.LocalDateTime
import java.time.ZoneId
import java.time.ZonedDateTime

/**
 * A reminder as the page hands it over (#313, D26): a wall-clock time, never an instant, so the
 * receiver can make it one again on the phone's clock after a change of zone. Plain Kotlin, apart
 * from Android, so it's tested on the JVM.
 */
data class Reminder(
    val book: String,
    val task: String,
    /** The occurrence's day (YYYY-MM-DD), as a tick names it. */
    val occurrence: String,
    /** When to remind, on the wall clock: YYYY-MM-DDTHH:MM. */
    val wall: String,
    /** The zone the task names (`at: "19:00 America/New_York"`); none, the phone's own. */
    val zone: String? = null,
    /** The task's own time that occurrence, on the wall clock: a reminder before it is never later than it. */
    val due: String? = null,
    /** A snooze: an instant (ms), kept as one. */
    val until: Long? = null,
    val title: String = "",
    val bookTitle: String = "",
    /** The kind's word for a task: "To do" in a journal or a campaign, "Task" elsewhere. */
    val word: String = "Task",
) {
    /** One reminder of one occurrence: what's fired is kept by it. */
    val key: String get() = "$book/$task/$occurrence/${until ?: wall}"

    /** The occurrence it's for: Done ticks it, and its other reminders are let go. */
    val occurrenceKey: String get() = "$book/$task/$occurrence"
}

object ReminderTimes {
    /** A reminder missed while the phone was off or its clock moved, still shown if it's no older than this. */
    const val GRACE_MS = 24 * 60 * 60 * 1000L

    /** Reminders this close after an alarm come with it, rather than an alarm of their own a moment later. */
    const val TOGETHER_MS = 30 * 1000L

    /** How late an inexact alarm may come (D26: within ten minutes); Android makes no window shorter. */
    const val WINDOW_MS = 10 * 60 * 1000L

    /**
     * A wall-clock time made an instant in `zone`, by java.time's rules, as the page's toInstant
     * (packages/core/src/reminders.ts) makes it: a time the clock skips moves forward by the jump, and
     * a time it shows twice is the first.
     */
    fun instant(wall: String, zone: ZoneId): Long = ZonedDateTime.of(LocalDateTime.parse(wall), zone).toInstant().toEpochMilli()

    /**
     * When `r` fires on a phone in `phone`: a snooze at its instant; a zoned task's in its zone, the
     * same instant wherever the phone is; any other on the phone's clock. A reminder set before the
     * task's time is held at it where a jump would carry it past, as the page holds it.
     */
    fun instantOf(r: Reminder, phone: ZoneId): Long {
        r.until?.let { return it }
        val zone = r.zone?.let { runCatching { ZoneId.of(it) }.getOrNull() } ?: phone
        val at = instant(r.wall, zone)
        val due = r.due ?: return at
        return if (r.wall > due) at else minOf(at, instant(due, zone))
    }

    private fun waiting(r: Reminder, fired: Set<String>, done: Set<String>) = r.key !in fired && r.occurrenceKey !in done

    /** What to show at `now`: reminders not yet shown, nor of an occurrence done, that are due and not too old. */
    fun dueNow(list: List<Reminder>, now: Long, phone: ZoneId, fired: Set<String>, done: Set<String>): List<Reminder> =
        list.filter { r -> waiting(r, fired, done) && instantOf(r, phone).let { it <= now + TOGETHER_MS && it >= now - GRACE_MS } }
            .sortedBy { instantOf(it, phone) }

    /** When the next alarm should go off: the earliest reminder still waiting, or now for one missed. Null for none. */
    fun next(list: List<Reminder>, now: Long, phone: ZoneId, fired: Set<String>, done: Set<String>): Long? =
        list.filter { waiting(it, fired, done) }.map { instantOf(it, phone) }.filter { it >= now - GRACE_MS }.minOrNull()?.let { maxOf(it, now) }
}
