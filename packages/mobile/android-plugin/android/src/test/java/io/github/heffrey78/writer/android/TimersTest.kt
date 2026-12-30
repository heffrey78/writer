package io.github.heffrey78.writer.android

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** A recipe's timers on the phone (#497): which rings when, and an answer from a notification reaching the page. */
class TimersTest {
    private val now = 1_000_000_000L
    private val minute = 60_000L
    private fun t(id: String, ends: Long, book: String = "stews") = PageTimer(book, id, ends, "Step 1: Simmer")
    private fun PhoneTimers.ids() = timers.map { it.id }

    @Test fun theNextToEndIsArmedAndNoneThatHasEnded() {
        val all = PhoneTimers().handed("stews", listOf(t("b", now + 20 * minute), t("a", now + minute), t("over", now - minute)))
        assertEquals(now + minute, all.next(now))
        assertEquals(now + 20 * minute, all.next(now + minute))
        assertNull(all.next(now + 30 * minute))
        assertNull(PhoneTimers().next(now))
    }

    @Test fun whatHasEndedIsShownOnceUnlessItsPageRingsItOrItsLongOver() {
        val all = PhoneTimers().handed("stews", listOf(t("a", now), t("b", now + minute), t("old", now - 2 * 60 * minute))).handed("cakes", listOf(t("c", now - minute, "cakes")))
        assertEquals(listOf("c", "a"), all.due(now, null).map { it.id })
        assertEquals(listOf("c"), all.due(now, "stews").map { it.id })
        assertEquals(emptyList<String>(), all.withShown(setOf("a", "c"), true).due(now, null).map { it.id })
        // The page went behind with it unanswered.
        assertEquals(listOf("a"), all.withShown(setOf("a", "c"), true).withShown(setOf("a"), false).due(now, null).map { it.id })
    }

    @Test fun aBooksTimersAreReplacedAndAnothersStay() {
        val all = PhoneTimers().handed("stews", listOf(t("a", now))).handed("cakes", listOf(t("c", now, "cakes"))).handed("stews", listOf(t("b", now)))
        assertEquals(listOf("c", "b"), all.ids())
        assertEquals(listOf("c"), all.handed("stews", emptyList()).ids())
    }

    @Test fun oneShownStaysShownUntilItEndsAnew() {
        val shown = PhoneTimers().handed("stews", listOf(t("a", now))).withShown(setOf("a"), true)
        assertEquals(true, shown.handed("stews", listOf(t("a", now))).timers.single().shown)
        assertEquals(false, shown.handed("stews", listOf(t("a", now + minute))).timers.single().shown)
    }

    @Test fun stoppedInItsNotificationItStaysStoppedUntilThePageHasHeard() {
        val page = listOf(t("a", now), t("b", now + minute))
        val stopped = PhoneTimers().handed("stews", page).stopped("a")
        assertEquals(listOf("b"), stopped.ids())
        // The page, opened again, still has it: it's told, and it doesn't ring.
        val told = stopped.handed("stews", page)
        assertEquals(listOf("b"), told.ids())
        assertEquals(listOf(TimerAnswer("stews", "a", null)), told.answers)
        // Another book's page doesn't take the answer.
        assertEquals(1, told.handed("cakes", emptyList()).answers.size)
        // Taken.
        assertEquals(emptyList<TimerAnswer>(), told.handed("stews", listOf(t("b", now + minute))).answers)
    }

    @Test fun oneMoreMinuteIsFromNowAndHoldsUntilThePageHasIt() {
        val more = PhoneTimers().handed("stews", listOf(t("a", now))).withShown(setOf("a"), true).oneMore("a", now + 5 * minute)
        assertEquals(now + 6 * minute, more.next(now + 5 * minute))
        val told = more.handed("stews", listOf(t("a", now)))
        assertEquals(now + 6 * minute, told.timers.single().ends)
        assertEquals(listOf(TimerAnswer("stews", "a", now + 6 * minute)), told.answers)
        assertEquals(emptyList<TimerAnswer>(), told.handed("stews", listOf(t("a", now + 6 * minute))).answers)
        // Stopped after all: only the last answer is kept.
        assertEquals(listOf(TimerAnswer("stews", "a", null)), more.stopped("a").answers)
        assertEquals(more, more.stopped("gone").oneMore("gone", now))
    }
}
