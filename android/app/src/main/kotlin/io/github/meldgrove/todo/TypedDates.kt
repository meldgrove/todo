package io.github.meldgrove.todo

import java.time.DayOfWeek
import java.time.LocalDate
import java.time.temporal.TemporalAdjusters

// Typed dates, the same as parseDate in tasks.js. Tested against
// test/sync-vectors.json.

private val weekdayNames = listOf(
    listOf("sunday", "sonntag"), listOf("monday", "montag"), listOf("tuesday", "dienstag"), listOf("wednesday", "mittwoch"),
    listOf("thursday", "donnerstag"), listOf("friday", "freitag"), listOf("saturday", "samstag", "sonnabend"),
)
private val monthNames = listOf(
    listOf("january", "januar"), listOf("february", "februar"), listOf("march", "märz", "maerz", "mrz"), listOf("april"), listOf("may", "mai"),
    listOf("june", "juni"), listOf("july", "juli"), listOf("august"), listOf("september"), listOf("october", "oktober"), listOf("november"),
    listOf("december", "dezember"),
)
private val dayNames = listOf(listOf("today", "heute"), listOf("tomorrow", "morgen"), listOf("übermorgen", "uebermorgen"))

/** Whether a typed start date means Someday. */
fun isSomeday(text: String) = text.trim().lowercase().named(listOf(listOf("someday", "irgendwann")), 4) == 0

/** The number of the names this word starts, or null. */
private fun String.named(names: List<List<String>>, least: Int) =
    if (length < least) null else names.indexOfFirst { of -> of.any { it.startsWith(this) } }.takeIf { it >= 0 }

private val spaces = Regex("[\\s,]+")
private val iso = Regex("([0-9]{4})-([0-9]{1,2})-([0-9]{1,2})")
private val numbers = Regex("([0-9]{1,2})\\. ?([0-9]{1,2})(?:\\.? ?([0-9]{4}|[0-9]{2}))?\\.?")
private val dayMonth = Regex("([0-9]{1,2})(?:\\.|st|nd|rd|th)? ?([a-zä]+)\\.?(?: ([0-9]{4}|[0-9]{2}))?")
private val monthDay = Regex("([a-zä]+)\\.? ([0-9]{1,2})(?:\\.|st|nd|rd|th)?(?: ([0-9]{4}))?")
private val dayOnly = Regex("([0-9]{1,2})(?:\\.|st|nd|rd|th)")
private val distance = Regex(
    "(?:in )?([0-9]{1,3}|an?|one|ein(?:e[mnr]?)?) ?" +
        "(?:(d|days?|t|tage?n?)|(w|wks?|weeks?|wochen?)|(m|mon|months?|monate?n?)|(y|years?|j|jahre?n?))",
)
private val next = Regex("^(next|nächste[nrs]?|naechste[nrs]?|kommende[nrs]?) ")

/**
 * The day a typed date means, in English or German, or null: "tomorrow", "fri", "in 3 days", "15 jan", "15.1.".
 * Without a year or month, it is the next such day, which may be today; a weekday is always after today.
 */
fun parseDate(text: String, today: LocalDate): LocalDate? {
    var t = spaces.replace(text.lowercase(), " ").trim()
    iso.matchEntire(t)?.destructured?.let { (year, month, day) -> return dayOf(year.toInt(), month.toInt(), day.toInt()) }
    numbers.matchEntire(t)?.destructured?.let { (day, month, year) -> return nextDay(day.toInt(), month.toInt(), year, today) }
    dayMonth.matchEntire(t)?.destructured?.let { (day, name, year) ->
        name.named(monthNames, 3)?.let { return nextDay(day.toInt(), it + 1, year, today) }
    }
    monthDay.matchEntire(t)?.destructured?.let { (name, day, year) ->
        name.named(monthNames, 3)?.let { return nextDay(day.toInt(), it + 1, year, today) }
    }
    dayOnly.matchEntire(t)?.destructured?.let { (day) ->
        return (0L..2L).firstNotNullOfOrNull { n ->
            val month = today.withDayOfMonth(1).plusMonths(n)
            dayOf(month.year, month.monthValue, day.toInt())?.takeIf { it >= today }
        }
    }
    distance.matchEntire(t)?.destructured?.let { (number, days, weeks, months) ->
        val n = number.toLongOrNull() ?: 1
        return when {
            days != "" -> today.plusDays(n)
            weeks != "" -> today.plusWeeks(n)
            months != "" -> today.plusMonths(n)
            else -> today.plusYears(n)
        }
    }
    t = next.replace(t, "")
    if (t == "week" || t == "woche") return today.plusWeeks(1)
    if (t == "month" || t == "monat") return today.plusMonths(1)
    t.named(dayNames, 3)?.let { return today.plusDays(it.toLong()) }
    return t.removeSuffix(".").named(weekdayNames, 2)?.let { today.with(TemporalAdjusters.next(DayOfWeek.SUNDAY.plus(it.toLong()))) }
}

private fun dayOf(year: Int, month: Int, day: Int): LocalDate? {
    val key = "%04d-%02d-%02d".format(java.util.Locale.ROOT, year, month, day)
    return if (isDay(key)) LocalDate.parse(key) else null
}

/** year: as typed, two digits mean 20xx. Without one, the next such day; 29 February is up to eight years away. */
private fun nextDay(day: Int, month: Int, year: String, today: LocalDate): LocalDate? =
    if (year != "") dayOf(year.toInt() + if (year.length == 2) 2000 else 0, month, day)
    else (today.year..today.year + 8).firstNotNullOfOrNull { y -> dayOf(y, month, day)?.takeIf { it >= today } }
