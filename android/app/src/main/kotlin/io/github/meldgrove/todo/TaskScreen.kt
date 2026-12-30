package io.github.meldgrove.todo

import androidx.annotation.DrawableRes
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Checkbox
import androidx.compose.material3.DatePicker
import androidx.compose.material3.DatePickerDefaults
import androidx.compose.material3.DatePickerDialog
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberDatePickerState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import java.time.DayOfWeek
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneOffset
import java.time.temporal.TemporalAdjusters
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.delay

/**
 * A text edited in place. It saves shortly after typing stops, and shows a
 * change from another device unless there is typing it would replace.
 */
@Stable
class Draft(stored: String, private val clean: (String) -> String, private val needsText: Boolean, private val save: (String) -> Unit) {
    var text by mutableStateOf(stored)
        private set
    /** Where editing starts. */
    var cursor = 0
    private var edited = false
    // What was stored when this last showed or saved it.
    private var known = stored

    fun type(new: String) {
        if (new == text) return
        text = new
        edited = true
    }

    fun flush() {
        if (!edited) return
        edited = false
        val cleaned = clean(text)
        if (cleaned.isEmpty() && needsText) return
        known = cleaned
        save(text)
    }

    fun follow(stored: String) {
        if (!edited && stored != known) text = stored
        known = stored
    }

    /** The field was left: shows what is stored, without spaces at the ends. */
    fun leave(stored: String) {
        flush()
        text = clean(text).ifEmpty { if (needsText) stored else "" }
    }
}

/** needsText: emptied, it is not saved. */
@Composable
fun rememberDraft(id: String, stored: String, clean: (String) -> String, needsText: Boolean = false, save: (String) -> Unit): Draft {
    val draft = remember(id) { Draft(stored, clean, needsText, save) }
    LaunchedEffect(stored) { draft.follow(stored) }
    LaunchedEffect(draft.text) {
        delay(500.milliseconds)
        draft.flush()
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { draft.flush() }
    DisposableEffect(id) { onDispose { draft.flush() } }
    return draft
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun TaskScreen(app: TodoApp, task: Task, today: LocalDate, onBack: () -> Unit) {
    val id = task.id
    val title = rememberDraft(id, task.text, ::cleanTitle, needsText = true) { text -> app.edit { it.edit(id, title = text) } }
    val description = rememberDraft(id, task.description, ::cleanDescription) { text -> app.edit { it.edit(id, description = text) } }
    val focus = LocalFocusManager.current
    var deleting by rememberSaveable { mutableStateOf(false) }

    Scaffold(topBar = {
        TopAppBar(
            title = {},
            navigationIcon = { BackButton(onBack) },
            actions = {
                if (task.open) StarButton(task.starred) { app.edit { it.toggleStar(id) } }
                IconButton(onClick = { deleting = true }) { Icon(painterResource(R.drawable.ic_delete), stringResource(R.string.delete)) }
            },
        )
    }) { padding ->
        Column(Modifier.padding(padding).consumeWindowInsets(padding).imePadding().fillMaxSize().verticalScroll(rememberScrollState())) {
            TextField(
                title.text, { title.type(it.replace('\n', ' ')) }, Modifier.fillMaxWidth().tabMovesOn().onFocusChanged { if (!it.isFocused) title.leave(task.text) },
                textStyle = MaterialTheme.typography.headlineSmall, colors = plainField(), placeholder = { Text(stringResource(R.string.title)) },
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            FlowRow(Modifier.padding(horizontal = 8.dp), Arrangement.spacedBy(8.dp), itemVerticalAlignment = Alignment.CenterVertically) {
                Row(Modifier.padding(end = 8.dp), verticalAlignment = Alignment.CenterVertically) {
                    Checkbox(!task.open, { done ->
                        // Saves what is typed: a repeating task hands it on.
                        focus.clearFocus()
                        app.setDone(id, done)
                    })
                    Text(stringResource(R.string.done))
                }
                StartButton(if (task.someday) SOMEDAY else task.startDate?.toString(), today, enabled = task.open) { day -> app.edit { it.setStart(id, day) } }
                DueButton(task.dueDate, today, enabled = task.open) { day -> app.edit { it.setDue(id, day) } }
                RepeatButton(task.repeat, enabled = task.open) { repeat -> app.edit { it.setRepeat(id, repeat) } }
            }
            Checklist(app, task)
            Description(description, task.description)
        }
    }
    if (deleting) Confirm(R.string.delete_title, stringResource(R.string.delete_text), R.string.delete, onClose = { deleting = false }) {
        app.edit { it.remove(id) }
        onBack()
    }
}

/** Tab goes to the next field instead of into the text, and Shift+Tab to the one before. */
@Composable
fun Modifier.tabMovesOn(): Modifier {
    val focus = LocalFocusManager.current
    return onPreviewKeyEvent {
        if (it.key != Key.Tab) return@onPreviewKeyEvent false
        if (it.type == KeyEventType.KeyDown) focus.moveFocus(if (it.isShiftPressed) FocusDirection.Previous else FocusDirection.Next)
        true
    }
}

/** A day as the calendar counts it. */
private fun millis(day: LocalDate) = day.atStartOfDay(ZoneOffset.UTC).toInstant().toEpochMilli()

@Composable
fun StartButton(start: String?, today: LocalDate, enabled: Boolean = true, onPick: (String?) -> Unit) {
    val someday = start == SOMEDAY
    val day = start.takeUnless { someday }?.let(LocalDate::parse)
    val label = if (someday) stringResource(R.string.someday) else day?.let { startLabel(it, today) } ?: stringResource(R.string.start)
    DateButton(day, today, R.drawable.ic_start, label, enabled, isSet = start != null, onSomeday = { onPick(SOMEDAY) }) { onPick(it?.toString()) }
}

@Composable
fun DueButton(due: LocalDate?, today: LocalDate, enabled: Boolean = true, onPick: (LocalDate?) -> Unit) =
    DateButton(due, today, R.drawable.ic_date, due?.let { dayLabel(it, today) } ?: stringResource(R.string.due), enabled, isSet = due != null, onPick = onPick)

/** A date, with the usual days at hand and a calendar for the others. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun DateButton(
    date: LocalDate?, today: LocalDate, @DrawableRes icon: Int, label: String, enabled: Boolean, isSet: Boolean, onSomeday: (() -> Unit)? = null,
    onPick: (LocalDate?) -> Unit,
) {
    var menu by rememberSaveable { mutableStateOf(false) }
    var calendar by rememberSaveable { mutableStateOf(false) }
    Column {
        OutlinedButton(onClick = { menu = true }, enabled = enabled) {
            SmallIcon(icon)
            Spacer(Modifier.width(8.dp))
            Text(label)
        }
        DropdownMenu(menu, onDismissRequest = { menu = false }) {
            @Composable
            fun Item(label: String, onClick: () -> Unit) = DropdownMenuItem({ Text(label) }, onClick = { menu = false; onClick() })
            @Composable
            fun Choice(label: String, day: LocalDate?) = Item(label) { onPick(day) }
            Choice(stringResource(R.string.today), today)
            Choice(stringResource(R.string.tomorrow), today.plusDays(1))
            Choice(stringResource(R.string.next_monday), today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)))
            Item(stringResource(R.string.pick_date)) { calendar = true }
            if (onSomeday != null) Item(stringResource(R.string.someday), onSomeday)
            if (isSet) Choice(stringResource(R.string.no_date), null)
        }
    }
    if (calendar) {
        val state = rememberDatePickerState(millis(date ?: today))
        var typed by rememberSaveable { mutableStateOf("") }
        // The day selected before, or by typing.
        var shown by rememberSaveable { mutableStateOf(state.selectedDateMillis) }
        // The calendar has no other years.
        fun meant() = parseDate(typed, today)?.takeIf { it.year in DatePickerDefaults.YearRange }
        fun someday() = onSomeday != null && isSomeday(typed)
        fun pick() {
            calendar = false
            if (someday()) return onSomeday!!()
            state.selectedDateMillis?.let { onPick(Instant.ofEpochMilli(it).atZone(ZoneOffset.UTC).toLocalDate()) }
        }
        // A tapped day replaces the typed one.
        LaunchedEffect(state.selectedDateMillis) { if (state.selectedDateMillis != shown) typed = "" }
        DatePickerDialog(
            onDismissRequest = { calendar = false },
            confirmButton = { TextButton(::pick) { Text(stringResource(R.string.ok)) } },
            dismissButton = { TextButton(onClick = { calendar = false }) { Text(stringResource(R.string.cancel)) } },
        ) {
            // The calendar shows the day a typed date means.
            DatePicker(state, title = {
                TextField(
                    typed,
                    { text ->
                        typed = text
                        meant()?.let {
                            shown = millis(it)
                            state.selectedDateMillis = shown
                            state.displayedMonthMillis = millis(it.withDayOfMonth(1))
                        }
                    },
                    Modifier.fillMaxWidth().padding(8.dp), singleLine = true, colors = plainField(), textStyle = MaterialTheme.typography.bodyLarge,
                    placeholder = { Text(stringResource(R.string.type_date)) },
                    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { if (typed.isBlank() || someday() || meant() != null) pick() },
                )
            })
        }
    }
}
