package io.github.meldgrove.todo

import android.content.res.Resources
import android.text.format.DateFormat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
import java.util.Locale
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.delay

/** The day changes while the app is open or in the background. */
@Composable
fun rememberToday(): LocalDate {
    var today by remember { mutableStateOf(LocalDate.now()) }
    val owner = LocalLifecycleOwner.current
    LaunchedEffect(owner) {
        owner.repeatOnLifecycle(Lifecycle.State.STARTED) {
            while (true) {
                today = LocalDate.now()
                delay(20.seconds)
            }
        }
    }
    return today
}

/** "Today", "Friday", "19 Jan", or with the year if it could be mistaken. */
@Composable
fun dayLabel(day: LocalDate, today: LocalDate) = dayLabel(day, today, LocalResources.current, LocalLocale.current.platformLocale)

fun dayLabel(day: LocalDate, today: LocalDate, resources: Resources, locale: Locale): String = when (ChronoUnit.DAYS.between(today, day)) {
    -1L -> resources.getString(R.string.yesterday)
    0L -> resources.getString(R.string.today)
    1L -> resources.getString(R.string.tomorrow)
    in 2L..6L -> day.format("EEEE", locale)
    else -> day.format(if (day.year == today.year || day in today..today.plusMonths(10)) "dMMM" else "dMMMyyyy", locale)
}

/** With these parts, in the order that is usual in the language. */
fun LocalDate.format(parts: String, locale: Locale): String = DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, parts), locale).format(this)

/** In the middle of a sentence: "due tomorrow", but "due Friday". */
@Composable
fun dayInText(day: LocalDate, today: LocalDate) =
    dayLabel(day, today).let { if (day in today.minusDays(1)..today.plusDays(1)) it.lowercase(LocalLocale.current.platformLocale) else it }

/** "3 days late", "today", "due Friday". */
@Composable
fun dueLabel(due: LocalDate, today: LocalDate): String {
    val late = ChronoUnit.DAYS.between(due, today).toInt()
    return if (late > 0) pluralStringResource(R.plurals.days_late, late, late) else if (late == 0) dayInText(due, today) else stringResource(R.string.due_day, dayInText(due, today))
}
