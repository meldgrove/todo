package io.github.meldgrove.todo

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.animation.animateContentSize
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.asPaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBars
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.material3.DropdownMenu
import androidx.compose.material3.DropdownMenuItem
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.platform.LocalLocale
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.compose.ui.zIndex
import java.time.LocalDate
import java.time.YearMonth
import java.time.format.TextStyle
import kotlin.math.abs
import kotlinx.coroutines.launch

/** What a list shows below its title: the title of a section, or a task or project in it. */
sealed interface Entry {
    val key: String

    data class Title(val section: Section) : Entry {
        override val key get() = "title ${section.key}"
    }

    /** inDay: the list says when it is planned for. */
    data class Row(val task: Task, val inDay: Boolean = false) : Entry {
        override val key get() = task.id
    }
}

/** view: a View by its key, or the id of an area or project. */
fun entries(places: Places, view: String, today: LocalDate): List<Entry> = places.sections(view, today).flatMapIndexed { at, section ->
    // Tasks that are in the list itself need no title, unless they come after the projects of an area.
    val rows = section.tasks.map { Entry.Row(it, inDay = view == View.SOMEDAY.key || view == View.UPCOMING.key && section.day != null) }
    if (section.key == view && at == 0) rows else listOf(Entry.Title(section)) + rows
}

/** Whether tasks in this list are in an order made by hand. */
private fun canReorder(view: String) = when (View.of(view)) {
    View.UPCOMING, View.ANYTIME, View.DONE -> false
    else -> true
}

/** A dragged row was let go at this place of the rows shown. The list may have changed since: it goes below the same row, or the next above that is still there. */
internal fun dropped(tasks: List<Task>, view: String, shown: List<Entry>, from: Int, today: LocalDate): List<Task> {
    val id = shown[from].key
    val places = Places(tasks)
    val (own, others) = entries(places, view, today).partition { it.key == id }
    if (own.isEmpty()) return tasks
    val at = shown.take(from).asReversed().firstNotNullOfOrNull { above -> others.indexOfFirst { it.key == above.key }.takeIf { it >= 0 } }?.plus(1) ?: 0
    val order = others.take(at) + own + others.drop(at)
    if (view == View.FOCUS.key) return tasks.moveInFocus(id, at, today)
    fun neighbour(n: Int) = (order.getOrNull(n) as? Entry.Row)?.key
    // In a project, the heading above it is what it is in then.
    val heading = order.take(at).filterIsInstance<Entry.Title>().lastOrNull()?.section?.place
    val to = if (places[view]?.kind == Kind.PROJECT) To(heading ?: view) else null
    return tasks.move(id, neighbour(at - 1), neighbour(at + 1), System.currentTimeMillis(), to)
}

/** The list, with its title. */
@Composable
fun ListPane(app: TodoApp, home: Home, places: Places, today: LocalDate, error: StoreError?) {
    val view = home.view
    val state = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val focus = LocalFocusManager.current
    val now = remember(places, today) { entries(places, view, today) }
    // An opened task stays where it is, wherever it now belongs, until it is closed.
    val held = remember(home.open) { if (home.open == null) null else now }
    val shown = held?.mapNotNull { if (it is Entry.Row) places[it.task.id]?.let { task -> it.copy(task = task) } else it } ?: now
    val reorder = remember {
        Reorder<Entry>(state, Entry::key) { dragged, other ->
            if (other is Entry.Row) other.task.kind == (dragged as Entry.Row).task.kind else (other as Entry.Title).section.place != null
        }
    }
    val rows = reorder.order?.mapNotNull { if (it is Entry.Row) places[it.task.id]?.let { task -> it.copy(task = task) } else it } ?: shown
    ScrollWhileDragging(reorder)

    // Gone, or in another list since the app was away.
    LaunchedEffect(shown, home.open) { if (home.open != null && shown.none { it.key == home.open }) home.close() }
    // From a search, the task may be far down.
    LaunchedEffect(home.open) {
        val at = rows.indexOfFirst { it.key == home.open }
        if (at >= 0 && state.layoutInfo.visibleItemsInfo.none { it.key == home.open }) state.scrollToItem(at)
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(MaterialTheme.colorScheme.surface)) {
        val bars = WindowInsets.systemBars.asPaddingValues()
        // On a wide screen, lines stay short enough to read.
        val side = ((maxWidth - 680.dp) / 2).coerceAtLeast(0.dp)
        LazyColumn(
            Modifier.fillMaxSize().imePadding().pointerInput(Unit) {
                detectTapGestures {
                    focus.clearFocus()
                    home.close()
                }
            },
            state, PaddingValues(start = side, end = side, top = bars.calculateTopPadding() + 22.dp, bottom = bars.calculateBottomPadding() + 120.dp),
        ) {
            item("header") { Dimmed(home) { Header(app, home, places, today) } }
            if (error != null) item("error") {
                Text(
                    stringResource(if (error == StoreError.UNREADABLE) R.string.unreadable else R.string.not_saved),
                    Modifier.padding(horizontal = 22.dp, vertical = 8.dp), color = MaterialTheme.colorScheme.error,
                )
            }
            if (rows.isEmpty() && error != StoreError.UNREADABLE) item("empty") { Empty(View.of(view)) }
            items(rows, { it.key }) { entry ->
                val lifted = reorder.dragged == entry.key
                Box(
                    Modifier.animateItem(placementSpec = if (lifted) null else spring(stiffness = 500f, dampingRatio = 0.9f)).zIndex(if (lifted) 1f else 0f)
                        .graphicsLayer { translationY = if (lifted) reorder.offset else 0f },
                ) {
                    if (entry is Entry.Title) Dimmed(home) { SectionTitle(home, places, entry.section, today) }
                    else EntryRow(app, home, places, today, (entry as Entry.Row).task, lifted, entry.inDay) { task ->
                        // Held, and then moved: the drag begins with the first movement.
                        var moved = 0f
                        Hold(
                            onHold = {
                                haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                if (task.kind == null) home.toggle(task.id)
                            },
                            onDrag = { by ->
                                if (reorder.dragged != task.id) {
                                    moved += by
                                    if (abs(moved) > 12 && canReorder(view)) {
                                        home.unselect()
                                        reorder.start(task.id, shown)
                                        reorder.drag(moved)
                                    }
                                } else {
                                    val was = reorder.order
                                    reorder.drag(by)
                                    if (reorder.order !== was) haptic.performHapticFeedback(HapticFeedbackType.SegmentTick)
                                }
                            },
                            onDrop = {
                                moved = 0f
                                scope.launch { reorder.drop(shown) { order, at -> app.edit { dropped(it, view, order, at, today) } } }
                            },
                        )
                    }
                }
            }
        }
        // Rows go under the clock, but don't mix with it.
        Box(Modifier.fillMaxWidth().height(bars.calculateTopPadding()).background(MaterialTheme.colorScheme.surface.copy(alpha = 0.92f)))
    }
}

/** While a task is open, the rest steps back, and a tap on it closes the task. */
@Composable
private fun Dimmed(home: Home, content: @Composable () -> Unit) {
    val alpha by animateFloatAsState(if (home.open != null) 0.38f else 1f)
    Box(Modifier.alpha(alpha)) {
        content()
        if (home.open != null) Box(Modifier.matchParentSize().pointerInput(Unit) { detectTapGestures { home.close() } })
    }
}

@Composable
private fun EntryRow(app: TodoApp, home: Home, places: Places, today: LocalDate, task: Task, lifted: Boolean, inDay: Boolean, hold: (Task) -> Hold) {
    val id = task.id
    val ticked = !task.open || id in home.ticking
    if (home.open == id) {
        Box(Modifier.animateContentSize()) { TaskCard(app, home, task, places, today, ticked) }
        return
    }
    val inFocus = task.inFocus(today)
    val view = View.of(home.view)
    val plan = if (inFocus) Swipe(R.string.tomorrow, R.drawable.ic_tomorrow, LocalPalette.current.blue, leaves = view != null) { home.plan(listOf(id), today.plusDays(1).toString()) }
    else Swipe(R.string.today, R.drawable.ic_focus, MaterialTheme.colorScheme.primary, leaves = view != null) { home.plan(listOf(id), today.toString()) }
    val pick = Swipe(R.string.pick_day, R.drawable.ic_upcoming, LocalPalette.current.sand) { home.sheet = Sheet.Day(listOf(id)) }
    val swipes = task.open && task.kind == null && !home.selecting && home.open == null && !lifted
    val reorders = canReorder(home.view) && !home.selecting
    val actions = if (!task.open) emptyList() else listOfNotNull(
        Triple(plan.label, task.kind == null, plan.act),
        Triple(R.string.pick_day, task.kind == null, pick.act),
        Triple(R.string.select, task.kind == null) { home.toggle(id) },
        Triple(R.string.move_up, reorders) { app.edit { it.step(home.view, id, -1, today) } },
        Triple(R.string.move_down, reorders) { app.edit { it.step(home.view, id, 1, today) } },
    ).filter { it.second }.map { (label, _, act) ->
        CustomAccessibilityAction(stringResource(label)) {
            act()
            true
        }
    }
    Dimmed(home) {
        SwipeRow(pick.takeIf { swipes }, plan.takeIf { swipes }) {
            TaskRow(
                task, places, today, if (lifted) Modifier.shadow(10.dp) else Modifier,
                place = places.placeOf(task).takeIf { view != View.ANYTIME && it?.id != home.view }, inDay = inDay, ticked = ticked, selected = id in home.selected, actions = actions,
                hold = if (task.open) hold(task) else null, onTick = { home.finish(listOf(task)) }.takeIf { !home.selecting },
            ) {
                when {
                    home.selecting -> if (task.open && task.kind == null) home.toggle(id)
                    task.kind != null -> home.go(id)
                    else -> home.open(id)
                }
            }
        }
    }
}

/** Moves a task up or down by one, also past a heading: what a drag does, for those who can't drag. */
private fun List<Task>.step(view: String, id: String, by: Int, today: LocalDate): List<Task> {
    val places = Places(this)
    val order = entries(places, view, today).toMutableList()
    val from = order.indexOfFirst { it.key == id }
    val other = order.getOrNull(from + by) ?: return this
    if (other is Entry.Title && other.section.place == null) return this
    order.add(from + by, order.removeAt(from))
    return dropped(this, view, order, from + by, today)
}

// ---- titles ---------------------------------------------------------------------

@Composable
private fun Header(app: TodoApp, home: Home, places: Places, today: LocalDate) {
    val view = View.of(home.view)
    val place = places[home.view]
    val colors = MaterialTheme.colorScheme
    Column(Modifier.padding(bottom = 8.dp)) {
        Row(Modifier.fillMaxWidth().padding(start = 21.dp, end = 8.dp), Arrangement.spacedBy(12.dp), Alignment.CenterVertically) {
            if (view != null) ViewIcon(view, 27.dp) else if (place != null) PlaceIcon(place, places, 27.dp)
            Text(
                if (view != null) stringResource(view.title) else place?.text.orEmpty(), Modifier.weight(1f).semantics { heading() },
                color = colors.onSurface, fontSize = 28.sp, lineHeight = 34.sp, fontWeight = FontWeight.Bold, letterSpacing = (-0.4).sp,
            )
            if (view == View.FOCUS) Text(
                today.format("EEEdMMM", LocalLocale.current.platformLocale), Modifier.padding(end = 12.dp, top = 8.dp), color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium,
            )
            if (view == View.DONE && places.tasks.any { !it.open }) TextButton({ home.sheet = Sheet.ClearDone }) { Text(stringResource(R.string.clear_done)) }
            if (place != null) PlaceMenu(app, home, places, place)
        }
        if (place?.kind == Kind.PROJECT) {
            val about = listOfNotNull(places.parentOf(place)?.text, if (place.open) place.dueDate?.let { dueLabel(it, today) } else stringResource(R.string.done))
            if (about.isNotEmpty()) Text(about.joinToString(" · "), Modifier.padding(start = 60.dp, end = 20.dp), color = if (place.open && place.dueDate?.let { it < today } == true) colors.error else colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            val notes = rememberDraft(place.id, place.description, ::cleanDescription) { text -> app.edit { it.edit(place.id, description = text) } }
            Box(Modifier.padding(start = 44.dp)) { Description(notes, place.description) }
        }
    }
}

@Composable
private fun SectionTitle(home: Home, places: Places, section: Section, today: LocalDate) {
    val colors = MaterialTheme.colorScheme
    val locale = LocalLocale.current.platformLocale
    val day = section.day
    val place = section.place?.let { places[it] }
    val style = MaterialTheme.typography.titleSmall
    when {
        day != null && home.view == View.UPCOMING.key -> {
            val empty = section.tasks.isEmpty()
            val color = if (empty) LocalPalette.current.faint else colors.onSurface
            Row(
                Modifier.fillMaxWidth().clickable(onClickLabel = stringResource(R.string.add_task)) { home.add(places, day) }.padding(start = 22.dp, end = 20.dp, top = if (empty) 10.dp else 18.dp, bottom = if (empty) 10.dp else 4.dp),
                Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
            ) {
                Text("${day.dayOfMonth}", Modifier.widthIn(min = 32.dp).alignByBaseline(), color = color, fontSize = 23.sp, fontWeight = if (empty) FontWeight.Medium else FontWeight.Bold)
                Text(
                    if (day == today.plusDays(1)) stringResource(R.string.tomorrow) else day.format("EEEE", locale), Modifier.weight(1f).alignByBaseline().semantics { heading() },
                    if (empty) color else colors.onSurfaceVariant, style = style,
                )
                Icon(painterResource(R.drawable.ic_add), null, Modifier.size(18.dp), LocalPalette.current.faint)
            }
        }
        place != null && place.kind == Kind.HEADING -> Row(Modifier.fillMaxWidth().padding(start = 22.dp, end = 8.dp, top = 14.dp), verticalAlignment = Alignment.CenterVertically) {
            Text(place.text, Modifier.weight(1f).semantics { heading() }, colors.primary, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
            HeadingMenu(home, places, place)
        }
        place != null -> Row(
            Modifier.fillMaxWidth().clickable { home.go(place.id) }.padding(start = 22.dp, end = 20.dp, top = 20.dp, bottom = 6.dp), Arrangement.spacedBy(10.dp), Alignment.CenterVertically,
        ) {
            PlaceIcon(place, places, 18.dp)
            Text(place.text, Modifier.semantics { heading() }, colors.onSurface, style = style, fontWeight = FontWeight.Bold)
        }
        else -> Text(
            when {
                section.month != null -> monthName(section.month, today)
                day != null -> dayLabel(day, today)
                section.key == home.view -> stringResource(R.string.tasks)
                else -> stringResource(R.string.projects)
            },
            Modifier.padding(start = 22.dp, end = 22.dp, top = 22.dp, bottom = 6.dp).semantics { heading() }, colors.onSurfaceVariant, style = style, fontWeight = FontWeight.SemiBold,
        )
    }
}

@Composable
fun monthName(month: YearMonth, today: LocalDate): String {
    val locale = LocalLocale.current.platformLocale
    val name = month.month.getDisplayName(TextStyle.FULL_STANDALONE, locale)
    return if (month.year == today.year) name else "$name ${month.year}"
}

@Composable
private fun Empty(view: View?) {
    val text = when (view) {
        View.FOCUS -> R.string.focus_empty
        View.INBOX -> R.string.inbox_empty
        View.ANYTIME -> R.string.anytime_empty
        View.SOMEDAY -> R.string.someday_empty
        View.DONE -> R.string.done_empty
        else -> R.string.place_empty
    }
    Column(Modifier.fillMaxWidth().padding(horizontal = 40.dp, vertical = 100.dp), Arrangement.spacedBy(14.dp), Alignment.CenterHorizontally) {
        Icon(painterResource(if (view == null) R.drawable.ic_project else if (view == View.FOCUS) R.drawable.ic_check else view.icon), null, Modifier.size(38.dp), view?.color() ?: MaterialTheme.colorScheme.primary)
        Text(stringResource(text), color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    }
}

// ---- menus ------------------------------------------------------------------------

private class Choice(@param:StringRes val label: Int, @param:DrawableRes val icon: Int, val turned: Boolean = false, val act: () -> Unit)

@Composable
private fun Menu(name: String, choices: List<Choice>) {
    var open by remember { mutableStateOf(false) }
    Box {
        IconButton({ open = true }) { Icon(painterResource(R.drawable.ic_more), stringResource(R.string.more_for, name), Modifier.size(20.dp), MaterialTheme.colorScheme.onSurfaceVariant) }
        DropdownMenu(open, { open = false }) {
            for (choice in choices) DropdownMenuItem(
                { Text(stringResource(choice.label)) },
                {
                    open = false
                    choice.act()
                },
                leadingIcon = { Icon(painterResource(choice.icon), null, Modifier.size(20.dp).rotate(if (choice.turned) 180f else 0f)) },
            )
        }
    }
}

@Composable
private fun PlaceMenu(app: TodoApp, home: Home, places: Places, place: Task) {
    val id = place.id
    val project = place.kind == Kind.PROJECT
    Menu(place.text, listOfNotNull(
        Choice(R.string.finish_project, R.drawable.ic_check) { if (places.openIn(id) > 0) home.sheet = Sheet.Finish(id) else home.finishProject(id) }.takeIf { project && place.open },
        Choice(R.string.open_again, R.drawable.ic_check) { home.finish(listOf(place)) }.takeIf { project && !place.open },
        Choice(R.string.new_heading, R.drawable.ic_heading) { home.sheet = Sheet.New(Kind.HEADING, id) }.takeIf { project && place.open },
        Choice(R.string.new_project, R.drawable.ic_project) { home.sheet = Sheet.New(Kind.PROJECT, id) }.takeIf { !project },
        Choice(R.string.due_date, R.drawable.ic_flag) { home.sheet = Sheet.Day(listOf(id), due = true) }.takeIf { project && place.open },
        Choice(R.string.move_to_area, R.drawable.ic_area) { home.sheet = Sheet.Move(listOf(id)) }.takeIf { project && place.open && places.sidebar.any { it.task.kind == Kind.AREA } },
        Choice(R.string.rename, R.drawable.ic_edit) { home.sheet = Sheet.Rename(id) },
        Choice(R.string.move_up, R.drawable.ic_expand, turned = true) { app.edit { it.movePlace(id, -1) } }.takeIf { place.open && places.siblings(place).first().id != id },
        Choice(R.string.move_down, R.drawable.ic_expand) { app.edit { it.movePlace(id, 1) } }.takeIf { place.open && places.siblings(place).last().id != id },
        Choice(R.string.delete, R.drawable.ic_delete) { home.sheet = Sheet.Delete(listOf(id)) },
    ))
}

@Composable
private fun HeadingMenu(home: Home, places: Places, heading: Task) = Menu(heading.text, listOfNotNull(
    Choice(R.string.rename, R.drawable.ic_edit) { home.sheet = Sheet.Rename(heading.id) },
    Choice(R.string.move_up, R.drawable.ic_expand, turned = true) { home.edit { it.movePlace(heading.id, -1) } }.takeIf { places.siblings(heading).first().id != heading.id },
    Choice(R.string.move_down, R.drawable.ic_expand) { home.edit { it.movePlace(heading.id, 1) } }.takeIf { places.siblings(heading).last().id != heading.id },
    Choice(R.string.delete, R.drawable.ic_delete) { home.sheet = Sheet.Delete(listOf(heading.id)) },
))

/** The areas, the projects in the same area, or the headings in the same project, in their order. */
private fun Places.siblings(place: Task) = when (place.kind) {
    Kind.HEADING -> headings(parentOf(place)?.id.orEmpty())
    else -> sidebar.map { it.task }.filter { it.kind == place.kind && parentOf(it) == parentOf(place) }
}

private fun List<Task>.movePlace(id: String, by: Int): List<Task> {
    val places = Places(this)
    val place = places[id] ?: return this
    val others = places.siblings(place)
    val to = others.indexOfFirst { it.id == id } + by
    if (to !in others.indices) return this
    val rest = others.filter { it.id != id }
    return move(id, rest.getOrNull(to - 1)?.id, rest.getOrNull(to)?.id, System.currentTimeMillis())
}
