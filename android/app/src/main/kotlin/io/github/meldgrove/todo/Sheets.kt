package io.github.meldgrove.todo

import androidx.annotation.DrawableRes
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.aspectRatio
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.derivedStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.time.DayOfWeek
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import java.time.temporal.ChronoUnit
import java.time.temporal.TemporalAdjusters
import java.time.temporal.WeekFields
import kotlinx.coroutines.launch

/** The sheet or dialog that home asks for. */
@Composable
fun Sheets(app: TodoApp, home: Home, places: Places, today: LocalDate) {
    val close = { home.sheet = null }
    when (val sheet = home.sheet) {
        null -> Unit
        Sheet.Add -> key(home.refused) { AddSheet(home, places, today, close) }
        is Sheet.Day -> {
            val tasks = sheet.ids.mapNotNull { places[it] }
            val one = tasks.singleOrNull()
            val day = if (sheet.due) one?.due else one?.let { if (it.someday) SOMEDAY else it.start ?: it.due }
            DaySheet(places, today, day, sheet.due, hasDay = tasks.any { if (sheet.due) it.due != null else it.start != null || it.due != null }, close) {
                if (sheet.due) home.setDue(sheet.ids, it?.let(LocalDate::parse)) else home.plan(sheet.ids, it)
            }
        }
        is Sheet.Move -> {
            val one = sheet.ids.singleOrNull()?.let { places[it] }
            MoveSheet(places, one, areasOnly = one?.kind == Kind.PROJECT, close) { home.move(sheet.ids, it) }
        }
        is Sheet.New -> NewDialog(sheet, close) { name, kind -> home.addPlace(name, kind, sheet.parent) }
        is Sheet.Rename -> places[sheet.id]?.let { task ->
            NameDialog(stringResource(R.string.rename), task.text, R.string.ok, close) { name -> app.edit { it.edit(task.id, title = name) } }
        }
        is Sheet.Delete -> DeleteDialog(sheet.ids.mapNotNull { places[it] }, places, close) { home.delete(sheet.ids) }
        is Sheet.Finish -> {
            val open = places.openIn(sheet.project)
            Confirm(stringResource(R.string.finish_title), pluralStringResource(R.plurals.finish_text, open, open), R.string.finish_project, close, loses = false) { home.finishProject(sheet.project) }
        }
        Sheet.ClearDone -> Confirm(stringResource(R.string.clear_title), stringResource(R.string.clear_text), R.string.delete, close) { app.edit { it.clearDone() } }
    }
}

@Composable
private fun DeleteDialog(tasks: List<Task>, places: Places, onClose: () -> Unit, onDelete: () -> Unit) {
    val one = tasks.singleOrNull()
    val inside = one?.let { places.progress(it.id).total } ?: 0
    val everywhere = stringResource(R.string.delete_text)
    val text = when (one?.kind) {
        Kind.PROJECT -> if (inside > 0) pluralStringResource(R.plurals.delete_project_text, inside, inside) else everywhere
        Kind.AREA -> stringResource(R.string.delete_area_text)
        Kind.HEADING -> stringResource(R.string.delete_heading_text)
        null -> everywhere
    }
    val title = if (one == null) pluralStringResource(R.plurals.delete_many, tasks.size, tasks.size) else if (one.kind == null) stringResource(R.string.delete_title) else stringResource(R.string.delete_named, one.text)
    Confirm(title, text, R.string.delete, onClose, onConfirm = onDelete)
}

// ---- names ------------------------------------------------------------------------

@Composable
private fun NameDialog(title: String, start: String, action: Int, onClose: () -> Unit, more: @Composable () -> Unit = {}, onName: (String) -> Unit) {
    var name by rememberSaveable(stateSaver = TextFieldValue.Saver) { mutableStateOf(TextFieldValue(start, TextRange(start.length))) }
    val focus = remember { FocusRequester() }
    val ready = cleanTitle(name.text).isNotEmpty()

    fun done() {
        if (!ready) return
        onClose()
        onName(name.text)
    }
    AlertDialog(
        onDismissRequest = onClose,
        title = { Text(title) },
        text = {
            Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
                more()
                OutlinedTextField(
                    name, { name = it }, Modifier.fillMaxWidth().focusRequester(focus), label = { Text(stringResource(R.string.name)) }, singleLine = true,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { done() },
                )
            }
        },
        confirmButton = { TextButton(::done, enabled = ready) { Text(stringResource(action)) } },
        dismissButton = { TextButton(onClose) { Text(stringResource(R.string.cancel)) } },
    )
    LaunchedEffect(Unit) { focus.requestFocus() }
}

@Composable
private fun NewDialog(sheet: Sheet.New, onClose: () -> Unit, onNew: (String, Kind) -> Unit) {
    var kind by rememberSaveable { mutableStateOf(sheet.kind ?: Kind.PROJECT) }
    NameDialog(
        stringResource(when (kind) { Kind.AREA -> R.string.new_area; Kind.PROJECT -> R.string.new_project; Kind.HEADING -> R.string.new_heading }), "", R.string.create, onClose,
        more = {
            if (sheet.kind == null) {
                Row(horizontalArrangement = Arrangement.spacedBy(8.dp)) {
                    FilterChip(kind == Kind.PROJECT, { kind = Kind.PROJECT }, { Text(stringResource(R.string.project)) })
                    FilterChip(kind == Kind.AREA, { kind = Kind.AREA }, { Text(stringResource(R.string.area)) })
                }
                Text(stringResource(if (kind == Kind.AREA) R.string.area_help else R.string.project_help), style = MaterialTheme.typography.bodyMedium)
            }
        },
    ) { onNew(it, kind) }
}

// ---- a sheet from below ---------------------------------------------------------------

/** close: slides it away, then does something. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun BottomSheet(onClose: () -> Unit, content: @Composable (close: (() -> Unit) -> Unit) -> Unit) {
    val state = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    ModalBottomSheet(onClose, sheetState = state, containerColor = LocalPalette.current.card, dragHandle = null, shape = RoundedCornerShape(topStart = 28.dp, topEnd = 28.dp)) {
        content { act ->
            act()
            scope.launch { state.hide() }.invokeOnCompletion { onClose() }
        }
    }
}

@Composable
private fun SheetTitle(text: String, modifier: Modifier = Modifier) =
    Text(text, modifier.semantics { heading() }, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold)

@Composable
private fun SoftField(text: String, hint: String, @DrawableRes icon: Int, onType: (String) -> Unit, end: String? = null, onDone: () -> Unit) = TextField(
    text, onType, Modifier.fillMaxWidth().clip(RoundedCornerShape(16.dp)).background(LocalPalette.current.soft), singleLine = true, colors = plainField(),
    textStyle = MaterialTheme.typography.bodyLarge, placeholder = { Text(hint, maxLines = 1, overflow = TextOverflow.Ellipsis) }, leadingIcon = { Icon(painterResource(icon), null, Modifier.size(20.dp)) },
    trailingIcon = end?.let { { Text(it, Modifier.padding(end = 16.dp), MaterialTheme.colorScheme.primary, fontWeight = FontWeight.SemiBold) } },
    keyboardOptions = KeyboardOptions(autoCorrectEnabled = false, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { onDone() },
)

// ---- a day ------------------------------------------------------------------------------

/** day: what is set now. onPick: a day, SOMEDAY, or null for none. */
@Composable
fun DaySheet(places: Places, today: LocalDate, day: String?, due: Boolean, hasDay: Boolean, onClose: () -> Unit, onPick: (String?) -> Unit) = BottomSheet(onClose) { close ->
    var typed by rememberSaveable { mutableStateOf("") }
    val someday = !due && isSomeday(typed)
    val meant = if (someday) SOMEDAY else parseDate(typed, today)?.toString()
    val chosen = meant ?: day

    fun pick(to: String?) = close { onPick(to) }
    Column(Modifier.navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(start = 16.dp, end = 16.dp, top = 22.dp, bottom = 12.dp), Arrangement.spacedBy(12.dp)) {
        SheetTitle(stringResource(if (due) R.string.due_date else R.string.plan), Modifier.padding(horizontal = 6.dp))
        SoftField(
            typed, stringResource(R.string.type_date), R.drawable.ic_search, { typed = it },
            end = if (someday) stringResource(R.string.someday) else meant?.let { LocalDate.parse(it).format(if (it.startsWith("${today.year}")) "EEEdMMM" else "EEEdMMMyyyy", LocalLocale.current.platformLocale) },
        ) { if (meant != null) pick(meant) }
        Row(Modifier.fillMaxWidth(), Arrangement.spacedBy(7.dp)) {
            val quick = @Composable { label: String, icon: Int, color: Color, to: String? -> Quick(label, icon, color, to != null && to == chosen, Modifier.weight(1f)) { pick(to) } }
            quick(stringResource(R.string.today), R.drawable.ic_focus, MaterialTheme.colorScheme.primary, today.toString())
            quick(stringResource(R.string.tomorrow), R.drawable.ic_tomorrow, LocalPalette.current.blue, today.plusDays(1).toString())
            if (due) quick(stringResource(R.string.monday), R.drawable.ic_upcoming, LocalPalette.current.red, today.with(TemporalAdjusters.next(DayOfWeek.MONDAY)).toString())
            else quick(stringResource(R.string.someday), R.drawable.ic_someday, LocalPalette.current.sand, SOMEDAY)
            if (hasDay) quick(stringResource(if (due) R.string.no_due_date else R.string.no_day), R.drawable.ic_close, MaterialTheme.colorScheme.onSurfaceVariant, null)
        }
        Calendar(places, today, chosen?.takeIf { it != SOMEDAY }?.let(LocalDate::parse)) { pick(it.toString()) }
    }
}

@Composable
private fun Quick(label: String, @DrawableRes icon: Int, color: Color, chosen: Boolean, modifier: Modifier, onClick: () -> Unit) = Column(
    modifier.clip(RoundedCornerShape(16.dp)).background(if (chosen) MaterialTheme.colorScheme.primaryContainer else LocalPalette.current.soft).clickable(role = Role.Button, onClick = onClick)
        .heightIn(min = 66.dp).padding(horizontal = 2.dp, vertical = 8.dp),
    Arrangement.spacedBy(5.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
) {
    Icon(painterResource(icon), null, Modifier.size(22.dp), color)
    Text(label, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

/** Ten years of weeks to scroll through, with a dot on each day that has something planned. */
@Composable
private fun Calendar(places: Places, today: LocalDate, chosen: LocalDate?, onPick: (LocalDate) -> Unit) {
    val locale = LocalLocale.current.platformLocale
    val firstDay = remember(locale) { WeekFields.of(locale).firstDayOfWeek }
    val start = remember(today, firstDay) { today.with(TemporalAdjusters.previousOrSame(firstDay)) }
    val busy = remember(places) { places.tasks.filter { it.open && it.kind == null }.mapNotNullTo(mutableSetOf()) { it.planned } }
    fun week(day: LocalDate) = ChronoUnit.WEEKS.between(start, day).toInt().coerceIn(0, WEEKS - 1)
    val state = rememberLazyListState(chosen?.let { (week(it) - 1).coerceAtLeast(0) } ?: 0)
    LaunchedEffect(chosen) { if (chosen != null && chosen > today && state.layoutInfo.visibleItemsInfo.drop(1).dropLast(1).none { it.index == week(chosen) }) state.animateScrollToItem((week(chosen) - 1).coerceAtLeast(0)) }
    // The month that fills most of what is shown.
    val month by remember(start) { derivedStateOf { YearMonth.from(start.plusWeeks(state.firstVisibleItemIndex + 2L)) } }

    Column {
        Text(monthName(month, today), Modifier.padding(start = 6.dp, bottom = 6.dp), style = MaterialTheme.typography.titleSmall, fontWeight = FontWeight.SemiBold)
        Row {
            for (n in 0L..6L) Text(
                firstDay.plus(n).getDisplayName(TextStyle.SHORT_STANDALONE, locale), Modifier.weight(1f), MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center, style = MaterialTheme.typography.bodySmall,
            )
        }
        LazyColumn(Modifier.fillMaxWidth().height(264.dp), state) {
            items(WEEKS) { week ->
                Row {
                    for (n in 0L..6L) {
                        val day = start.plusWeeks(week.toLong()).plusDays(n)
                        CalendarDay(day, today, day == chosen, day in busy, Modifier.weight(1f)) { onPick(day) }
                    }
                }
            }
        }
    }
}

private const val WEEKS = 522

@Composable
private fun CalendarDay(day: LocalDate, today: LocalDate, chosen: Boolean, busy: Boolean, modifier: Modifier, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    val locale = LocalLocale.current.platformLocale
    val color = if (chosen) colors.onPrimary else if (day < today) LocalPalette.current.faint else if (day == today) colors.primary else colors.onSurface
    val label = day.format("EEEEdMMMMyyyy", locale)
    Box(modifier.height(44.dp), Alignment.Center) {
        Box(
            Modifier.aspectRatio(1f, matchHeightConstraintsFirst = true).clip(CircleShape).background(if (chosen) colors.primary else Color.Transparent)
                .clickable(day >= today, role = Role.Button, onClick = onClick).semantics(mergeDescendants = true) {
                    contentDescription = label
                    selected = chosen
                },
            Alignment.Center,
        ) {
            Column(horizontalAlignment = Alignment.CenterHorizontally) {
                if (day.dayOfMonth == 1) Text(day.format("MMM", locale), color = if (chosen) color else colors.onSurfaceVariant, fontSize = 10.5.sp, lineHeight = 11.sp)
                Text("${day.dayOfMonth}", color = color, fontSize = 15.sp, lineHeight = 17.sp, fontWeight = if (day == today || chosen) FontWeight.Bold else null)
            }
            if (busy) Box(Modifier.align(Alignment.BottomCenter).offset(y = (-5).dp).size(4.dp).background(color.copy(alpha = 0.55f), CircleShape))
        }
    }
}

// ---- a place ------------------------------------------------------------------------------

/** one: the task that is moved, when it is only one. onPick: an area, a project, or a heading, or null for none. */
@Composable
private fun MoveSheet(places: Places, one: Task?, areasOnly: Boolean, onClose: () -> Unit, onPick: (String?) -> Unit) = BottomSheet(onClose) { close ->
    var typed by rememberSaveable { mutableStateOf("") }
    val now = one?.let { places.parentOf(it)?.id }
    val here = one?.let { places.placeOf(it)?.id }
    val all = places.sidebar.filter { !areasOnly || it.task.kind == Kind.AREA }
        // The headings of the project it is in.
        .flatMap { place -> listOf(place.task to if (place.inArea && !areasOnly) 1 else 0) + if (place.task.id == here && place.task.kind == Kind.PROJECT) places.headings(here).map { it to if (place.inArea) 2 else 1 } else emptyList() }
        .filter { typed.isBlank() || it.first.matches(typed) }

    fun pick(to: String?) = close { onPick(to) }
    Column(Modifier.navigationBarsPadding().imePadding().padding(start = 16.dp, end = 16.dp, top = 22.dp, bottom = 12.dp), Arrangement.spacedBy(10.dp)) {
        SheetTitle(stringResource(if (areasOnly) R.string.move_to_area else R.string.move_to), Modifier.padding(horizontal = 6.dp))
        if (places.sidebar.size > 7) SoftField(typed, stringResource(R.string.name), R.drawable.ic_search, { typed = it }) { all.firstOrNull()?.let { pick(it.first.id) } }
        LazyColumn(Modifier.fillMaxWidth()) {
            if (typed.isBlank()) item("none") { PlaceRow(stringResource(if (areasOnly) R.string.no_area else R.string.no_place), 0, now == null && one != null, icon = { Icon(painterResource(R.drawable.ic_inbox), null, Modifier.size(22.dp), LocalPalette.current.blue) }) { pick(null) } }
            items(all.size, { all[it].first.id }) { n ->
                val (place, level) = all[n]
                PlaceRow(place.text, level, place.id == now, bold = place.kind == Kind.AREA, icon = {
                    if (place.kind == Kind.HEADING) Icon(painterResource(R.drawable.ic_heading), null, Modifier.size(20.dp), MaterialTheme.colorScheme.onSurfaceVariant) else PlaceIcon(place, places, 22.dp)
                }) { pick(place.id) }
            }
            if (all.isEmpty()) item("empty") { Text(stringResource(if (typed.isBlank()) R.string.no_places_yet else R.string.search_empty), Modifier.padding(horizontal = 8.dp, vertical = 14.dp), MaterialTheme.colorScheme.onSurfaceVariant) }
        }
    }
}

@Composable
private fun PlaceRow(name: String, level: Int, chosen: Boolean, bold: Boolean = false, icon: @Composable () -> Unit, onClick: () -> Unit) = Row(
    Modifier.fillMaxWidth().heightIn(min = 50.dp).clip(RoundedCornerShape(14.dp)).background(if (chosen) MaterialTheme.colorScheme.primaryContainer else Color.Transparent)
        .clickable(role = Role.Button, onClick = onClick).semantics { selected = chosen }.padding(start = (8 + level * 22).dp, end = 8.dp),
    Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
) {
    icon()
    Text(name, Modifier.weight(1f), style = MaterialTheme.typography.bodyLarge, fontWeight = if (bold) FontWeight.SemiBold else null, maxLines = 1, overflow = TextOverflow.Ellipsis)
}

// ---- a new task -----------------------------------------------------------------------------

@Composable
private fun AddSheet(home: Home, places: Places, today: LocalDate, onClose: () -> Unit) = BottomSheet(onClose) { close ->
    val new = home.draft
    val focus = remember { FocusRequester() }
    // What is asked for the new task, over this sheet.
    var asking by rememberSaveable { mutableStateOf("") }
    val ready = cleanTitle(new.text).isNotEmpty()
    val offered = remember(new.text, today) { dayAtEnd(new.text, today) }

    fun change(to: Task) {
        home.draft = to
    }

    fun add() {
        if (ready) close(home::addDraft)
    }
    Column(Modifier.navigationBarsPadding().imePadding().verticalScroll(rememberScrollState()).padding(top = 14.dp, bottom = 12.dp)) {
        TextField(
            new.text, { change(new.copy(text = it.replace('\n', ' '))) }, Modifier.fillMaxWidth().padding(horizontal = 6.dp).focusRequester(focus),
            placeholder = { Text(stringResource(R.string.new_task), style = MaterialTheme.typography.titleLarge) }, colors = plainField(), textStyle = MaterialTheme.typography.titleLarge,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { add() }, maxLines = 4,
        )
        TextField(
            new.description, { change(new.copy(description = it)) }, Modifier.fillMaxWidth().padding(horizontal = 6.dp),
            placeholder = { Text(stringResource(R.string.description), style = MaterialTheme.typography.bodyMedium) }, colors = plainField(), textStyle = MaterialTheme.typography.bodyMedium, maxLines = 6,
            keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
        )
        Row(Modifier.fillMaxWidth().padding(start = 16.dp, end = 16.dp, top = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically) {
            Row(Modifier.weight(1f).clip(CircleShape).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(6.dp), Alignment.CenterVertically) {
                if (offered != null) {
                    val label = if (offered.day == SOMEDAY) stringResource(R.string.someday) else dayLabel(LocalDate.parse(offered.day), today)
                    Chip(R.drawable.ic_add, stringResource(R.string.plan), label, strong = true) { change(new.copy(text = offered.text).planned(offered.day, today)) }
                }
                Chip(R.drawable.ic_upcoming, stringResource(R.string.plan), if (new.someday) stringResource(R.string.someday) else new.startDate?.let { dayLabel(it, today) }) { asking = "day" }
                PlaceChip(places[new.parent], places) { asking = "place" }
                Chip(R.drawable.ic_flag, stringResource(R.string.due), new.dueDate?.let { dayLabel(it, today) }) { asking = "due" }
                RepeatChip(new.repeat) { change(new.copy(repeat = it?.toString())) }
                StarButton(new.starred) { change(new.withStar(!new.starred)) }
            }
            Button(::add, enabled = ready) { Text(stringResource(R.string.add)) }
        }
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
    val done = { asking = "" }
    when (asking) {
        "day" -> DaySheet(places, today, if (new.someday) SOMEDAY else new.start ?: new.due, due = false, hasDay = new.start != null || new.due != null, done) { change(new.planned(it, today)) }
        "due" -> DaySheet(places, today, new.due, due = true, hasDay = new.due != null, done) { change(new.withDue(it?.let(LocalDate::parse))) }
        "place" -> MoveSheet(places, new, areasOnly = false, done) { change(new.copy(parent = it)) }
    }
}
