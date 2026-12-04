package io.github.heffrey78.writer.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test
import java.time.Instant
import java.time.ZoneId

/** The receiver's times (#313) against the spike's cases (docs/architecture/tasks-spike.md), which the page's toInstant gives too. */
class RemindersTest {
    private val newYork = ZoneId.of("America/New_York")
    private fun utc(s: String) = Instant.parse(s).toEpochMilli()
    private fun at(wall: String, zone: ZoneId) = ReminderTimes.instant(wall, zone)
    private fun r(wall: String, zone: String? = null, due: String? = null, until: Long? = null, task: String = "task_m0rn1n", occurrence: String = wall.take(10)) =
        Reminder("estuary", task, occurrence, wall, zone, due, until)

    @Test fun aTimeTheClockSkipsMovesForwardByTheJump() {
        // New York's 02:30 on 8 March 2026 is 03:30 EDT.
        assertEquals(utc("2026-03-08T07:30:00Z"), at("2026-03-08T02:30", newYork))
    }

    @Test fun aTimeTheClockShowsTwiceIsTheFirst() {
        assertEquals(utc("2026-11-01T05:30:00Z"), at("2026-11-01T01:30", newYork))
    }

    @Test fun lordHowesHalfHour() {
        // 02:15 on 4 October 2026 is 02:45 (+11:00).
        assertEquals(utc("2026-10-03T15:45:00Z"), at("2026-10-04T02:15", ZoneId.of("Australia/Lord_Howe")))
    }

    @Test fun samoasSkippedDay() {
        // 30 December 2011 never was in Samoa: 09:00 that day came at 09:00 on the 31st (+14:00).
        assertEquals(utc("2011-12-30T19:00:00Z"), at("2011-12-30T09:00", ZoneId.of("Pacific/Apia")))
    }

    @Test fun aZonedTaskFiresAtTheSameInstantWhereverThePhoneIs() {
        val session = r("2026-12-05T17:00", zone = "America/New_York", due = "2026-12-05T19:00")
        val stockholm = ReminderTimes.instantOf(session, ZoneId.of("Europe/Stockholm"))
        assertEquals(utc("2026-12-05T22:00:00Z"), stockholm)
        assertEquals(stockholm, ReminderTimes.instantOf(session, ZoneId.of("Australia/Sydney")))
    }

    @Test fun anUnzonedTaskFiresOnThePhonesOwnClock() {
        val pages = r("2026-12-05T07:00")
        assertEquals(utc("2026-12-05T06:00:00Z"), ReminderTimes.instantOf(pages, ZoneId.of("Europe/Stockholm")))
        assertEquals(utc("2026-12-04T20:00:00Z"), ReminderTimes.instantOf(pages, ZoneId.of("Australia/Sydney")))
    }

    @Test fun aReminderBeforeTheTasksTimeIsHeldAtItThroughAJump() {
        // "10 min before" a 03:05 task on New York's spring night: 02:55 would be 03:55, so it's held at 03:05.
        assertEquals(utc("2026-03-08T07:05:00Z"), ReminderTimes.instantOf(r("2026-03-08T02:55", due = "2026-03-08T03:05"), newYork))
        // One the writer set after the task's time stays where they put it.
        assertEquals(utc("2026-03-08T07:30:00Z"), ReminderTimes.instantOf(r("2026-03-08T02:30", due = "2026-03-08T01:00"), newYork))
    }

    @Test fun aSnoozeIsItsInstant() {
        assertEquals(1234L, ReminderTimes.instantOf(r("2026-12-05T07:00", zone = "America/New_York", until = 1234L), ZoneId.of("Asia/Tokyo")))
    }

    @Test fun anUnknownZoneFallsBackToThePhones() {
        assertEquals(at("2026-12-05T07:00", newYork), ReminderTimes.instantOf(r("2026-12-05T07:00", zone = "Mars/Olympus"), newYork))
    }

    private val utcZone = ZoneId.of("UTC")
    private val list = listOf(
        r("2026-12-05T07:00", task = "task_a00001"),
        r("2026-12-05T07:00", task = "task_b00002"),
        r("2026-12-05T09:00", task = "task_c00003"),
        r("2026-12-06T07:00", task = "task_c00003"),
    )

    @Test fun theAlarmShowsWhatsDueTogetherAndNotTwice() {
        val now = utc("2026-12-05T07:00:10Z")
        assertEquals(listOf("task_a00001", "task_b00002"), ReminderTimes.dueNow(list, now, utcZone, emptySet(), emptySet()).map { it.task })
        val fired = setOf(list[0].key)
        assertEquals(listOf("task_b00002"), ReminderTimes.dueNow(list, now, utcZone, fired, emptySet()).map { it.task })
        // Done for an occurrence lets its other reminders go, and only its.
        assertEquals(listOf("task_a00001"), ReminderTimes.dueNow(list, now, utcZone, emptySet(), setOf(list[1].occurrenceKey)).map { it.task })
    }

    @Test fun theNextAlarmIsTheEarliestStillWaiting() {
        val early = utc("2026-12-05T06:00:00Z")
        assertEquals(utc("2026-12-05T07:00:00Z"), ReminderTimes.next(list, early, utcZone, emptySet(), emptySet()))
        val shown = setOf(list[0].key, list[1].key)
        assertEquals(utc("2026-12-05T09:00:00Z"), ReminderTimes.next(list, utc("2026-12-05T07:00:10Z"), utcZone, shown, emptySet()))
        // Ticked on the 5th: the next is the 6th's.
        assertEquals(utc("2026-12-06T07:00:00Z"), ReminderTimes.next(list, utc("2026-12-05T08:00:00Z"), utcZone, shown, setOf(list[2].occurrenceKey)))
    }

    @Test fun oneMissedWhileThePhoneWasOffComesAtOnceAndOneLongPastNever() {
        val afterBoot = utc("2026-12-05T09:30:00Z")
        val shown = setOf(list[0].key, list[1].key)
        assertEquals(afterBoot, ReminderTimes.next(list, afterBoot, utcZone, shown, emptySet()))
        assertEquals(listOf("2026-12-05"), ReminderTimes.dueNow(list, afterBoot, utcZone, shown, emptySet()).map { it.occurrence })
        assertNull(ReminderTimes.next(list.take(3), utc("2026-12-07T09:30:00Z"), utcZone, emptySet(), emptySet()))
    }
}
