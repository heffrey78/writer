package io.github.heffrey78.writer.android

/**
 * A timer as the page hands it over (#497): a recipe's step, and the instant it ends. Plain Kotlin,
 * apart from Android, so it's tested on the JVM.
 */
data class PageTimer(
    val book: String,
    val id: String,
    /** When it ends (ms since 1970): an instant, so no change of zone moves it. */
    val ends: Long,
    /** What the notification says: "Step 3: Add the chickpeas…", then "Lemon chickpea stew". */
    val title: String = "",
    val text: String = "",
    /** The page a tap opens. */
    val path: String = "",
    /** Its notification has been shown, and not answered yet. */
    val shown: Boolean = false,
)

/** An answer given in a notification, kept until the page has it: stopped (`ends` null), or ending later. */
data class TimerAnswer(val book: String, val id: String, val ends: Long?)

/** The timers on the phone: what the page handed over, and what's been answered since. */
data class PhoneTimers(val timers: List<PageTimer> = emptyList(), val answers: List<TimerAnswer> = emptyList()) {
    /**
     * `book`'s timers as the page has them now, in place of its last. An answer the page hasn't heard
     * of still holds; one it has taken is let go: a timer stopped here is gone from the page's, one
     * given a minute more ends there no sooner than here.
     */
    fun handed(book: String, list: List<PageTimer>): PhoneTimers {
        val waiting = answers.filter { a ->
            a.book != book || list.any { it.id == a.id && (a.ends == null || it.ends < a.ends) }
        }
        val before = timers.associateBy { it.id }
        val now = list.mapNotNull { t ->
            val answer = waiting.find { it.book == book && it.id == t.id }
            if (answer != null && answer.ends == null) return@mapNotNull null
            val ends = answer?.ends ?: t.ends
            val was = before[t.id]
            t.copy(book = book, ends = ends, shown = was != null && was.shown && was.ends == ends)
        }
        return PhoneTimers(timers.filter { it.book != book } + now, waiting)
    }

    /** Stopped from its notification. */
    fun stopped(id: String): PhoneTimers {
        val timer = timers.find { it.id == id } ?: return this
        return PhoneTimers(timers - timer, answers.filter { it.id != id } + TimerAnswer(timer.book, id, null))
    }

    /** One more minute from `now`, from its notification. */
    fun oneMore(id: String, now: Long): PhoneTimers {
        val timer = timers.find { it.id == id } ?: return this
        val ends = now + MINUTE_MS
        return PhoneTimers(timers.map { if (it.id == id) it.copy(ends = ends, shown = false) else it }, answers.filter { it.id != id } + TimerAnswer(timer.book, id, ends))
    }

    /** What to show at `now`: ended, not shown yet, and not so long ago that it's news to no one. `inPage` is the book whose page rings its own. */
    fun due(now: Long, inPage: String?): List<PageTimer> =
        timers.filter { !it.shown && it.book != inPage && it.ends <= now + TOGETHER_MS && it.ends >= now - GRACE_MS }.sortedBy { it.ends }

    /** When the next alarm should go off: the earliest still to end. One already over is shown at once, not armed. */
    fun next(now: Long): Long? = timers.filter { !it.shown && it.ends > now }.minOfOrNull { it.ends }

    fun withShown(ids: Set<String>, shown: Boolean) = copy(timers = timers.map { if (it.id in ids) it.copy(shown = shown) else it })

    companion object {
        const val MINUTE_MS = 60 * 1000L

        /** An alarm may come a moment before its time. */
        const val TOGETHER_MS = 500L

        /** A timer that ended while the phone was off is still shown within an hour. After that, the recipe says so. */
        const val GRACE_MS = 60 * 60 * 1000L
    }
}
