package io.github.meldgrove.todo

import android.text.format.DateFormat
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.stringResource
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LocalLifecycleOwner
import androidx.lifecycle.repeatOnLifecycle
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.time.temporal.ChronoUnit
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

/** "from Fri", or "since 3 Jan" once it has started. */
@Composable
fun startLabel(day: LocalDate, today: LocalDate) = stringResource(
    if (day < today) R.string.since_day else R.string.from_day,
    dayLabel(day, today).let { if (day in today.minusDays(1)..today.plusDays(1)) it.lowercase(LocalLocale.current.platformLocale) else it },
)

/** "Today", "Fri", "19 Jan", or with the year if it is another one. */
@Composable
fun dayLabel(day: LocalDate, today: LocalDate): String {
    val locale = LocalLocale.current.platformLocale
    return when (ChronoUnit.DAYS.between(today, day)) {
        -1L -> stringResource(R.string.yesterday)
        0L -> stringResource(R.string.today)
        1L -> stringResource(R.string.tomorrow)
        in 2L..6L -> DateTimeFormatter.ofPattern("EEE", locale).format(day)
        else -> {
            val parts = if (day.year == today.year) "dMMM" else "dMMMyyyy"
            DateTimeFormatter.ofPattern(DateFormat.getBestDateTimePattern(locale, parts), locale).format(day)
        }
    }
}
