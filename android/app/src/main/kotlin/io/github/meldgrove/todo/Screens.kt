package io.github.meldgrove.todo

import androidx.activity.compose.BackHandler
import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.FloatingActionButton
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.ModalBottomSheet
import androidx.compose.material3.NavigationBar
import androidx.compose.material3.NavigationBarItem
import androidx.compose.material3.Scaffold
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextField
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.material3.TopAppBar
import androidx.compose.material3.rememberModalBottomSheetState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.saveable.rememberSaveableStateHolder
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalResources
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.Instant
import java.time.LocalDate
import java.time.ZoneId
import kotlin.random.Random
import kotlinx.coroutines.launch

enum class Tab(@param:StringRes val title: Int, @param:DrawableRes val icon: Int, @param:StringRes val empty: Int) {
    FOCUS(R.string.focus, R.drawable.ic_focus, R.string.focus_empty),
    OPEN(R.string.to_do, R.drawable.ic_list, R.string.to_do_empty),
    DONE(R.string.done, R.drawable.ic_check, R.string.done_empty),
}

private const val SYNC_SCREEN = "sync"

/** The list, and over it an opened task ("task/ID") or sync. */
@Composable
fun Screens(app: TodoApp) {
    var screen by rememberSaveable { mutableStateOf("") }
    val list by app.store.list.collectAsStateWithLifecycle()
    val loaded by app.store.loaded.collectAsStateWithLifecycle()
    val today = rememberToday()
    val task = list.tasks.find { screen == "task/${it.id}" }
    // Deleted meanwhile, also on another device.
    if (loaded && screen.startsWith("task/") && task == null) LaunchedEffect(Unit) { screen = "" }

    // The list keeps its tab and place while something else is open.
    val states = rememberSaveableStateHolder()
    BackHandler(screen != "") { screen = "" }
    when {
        !loaded -> Unit
        screen == SYNC_SCREEN -> SyncScreen(app, onBack = { screen = "" })
        task != null -> TaskScreen(app, task, today, onBack = { screen = "" })
        else -> states.SaveableStateProvider("list") {
            ListScreen(app, list, today, onOpen = { screen = "task/$it" }, onSync = { screen = SYNC_SCREEN })
        }
    }
}

private val noTask = Task("", "", createdAt = 0)

private val draftSaver = listSaver<Task, Any?>({ listOf(it.text, it.description, it.start, it.due, it.repeat, it.starred) }) {
    noTask.copy(text = it[0] as String, description = it[1] as String, start = it[2] as String?, due = it[3] as String?,
        repeat = it[4] as String?, starred = it[5] as Boolean)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun ListScreen(app: TodoApp, list: TaskList, today: LocalDate, onOpen: (String) -> Unit, onSync: () -> Unit) {
    var tab by rememberSaveable { mutableStateOf(Tab.OPEN) }
    var adding by rememberSaveable { mutableStateOf(false) }
    // The task being typed. It stays when the sheet closes without adding it.
    var new by rememberSaveable(stateSaver = draftSaver) { mutableStateOf(noTask) }
    var clearing by rememberSaveable { mutableStateOf(false) }
    val snackbar = remember { SnackbarHostState() }
    val scope = rememberCoroutineScope()
    val error by app.store.error.collectAsStateWithLifecycle()
    val status by app.sync.status.collectAsStateWithLifecycle()
    val resources = LocalResources.current

    // null while not searching.
    var search by rememberSaveable { mutableStateOf<String?>(null) }
    val listState = rememberLazyListState()
    val searchState = rememberLazyListState()

    fun search(query: String?) {
        search = query
        searchState.requestScrollToItem(0)
    }

    val open = remember(list.tasks, today) { list.tasks.openGroups(today) }
    val done = remember(list.tasks) { list.tasks.done() }
    val found = remember(list.tasks, today, search) { search?.let { list.tasks.search(it, today) } }
    val focus = remember(list.tasks, today) { list.tasks.focusGroups(today) }

    fun tick(task: Task) {
        app.setDone(task.id, task.open)
        if (!task.open) return
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            val answer = snackbar.showSnackbar(resources.getString(R.string.task_done), resources.getString(R.string.undo), duration = SnackbarDuration.Short)
            if (answer == SnackbarResult.ActionPerformed) app.setDone(task.id, false)
        }
    }

    BackHandler(search != null) { search(null) }
    Scaffold(
        topBar = {
            search?.let { query ->
                SearchBar(query, onChange = ::search, onClose = { search(null) })
                return@Scaffold
            }
            TopAppBar(
                title = { Text(stringResource(tab.title)) },
                actions = {
                    IconButton(onClick = { search("") }) { Icon(painterResource(R.drawable.ic_search), stringResource(R.string.search)) }
                    if (tab == Tab.DONE && done.isNotEmpty()) TextButton(onClick = { clearing = true }) { Text(stringResource(R.string.clear_done)) }
                    IconButton(onClick = onSync) { SyncIcon(status) }
                },
            )
        },
        bottomBar = {
            if (search == null) NavigationBar {
                for (one in Tab.entries) {
                    val count = when (one) {
                        Tab.FOCUS -> focus.values.sumOf { it.size }
                        Tab.OPEN -> open.values.sumOf { it.size }
                        Tab.DONE -> done.size
                    }
                    NavigationBarItem(
                        selected = tab == one,
                        onClick = { tab = one },
                        icon = { Icon(painterResource(one.icon), null) },
                        label = { Text(stringResource(one.title) + if (count > 0) " $count" else "") },
                    )
                }
            }
        },
        floatingActionButton = {
            if (error != StoreError.UNREADABLE && search == null) FloatingActionButton(onClick = { adding = true }) { Icon(painterResource(R.drawable.ic_add), stringResource(R.string.add_task)) }
        },
        snackbarHost = { SnackbarHost(snackbar) },
    ) { padding ->
        Column(Modifier.padding(padding).consumeWindowInsets(padding).fillMaxSize()) {
            error?.let {
                Text(
                    stringResource(if (it == StoreError.UNREADABLE) R.string.unreadable else R.string.not_saved),
                    Modifier.padding(horizontal = 16.dp, vertical = 8.dp), color = MaterialTheme.colorScheme.error,
                )
            }
            val sections = if (found != null) listOf(stringResource(R.string.to_do) to found.open, stringResource(R.string.done) to found.done).filter { it.second.isNotEmpty() }
            else when (tab) {
                Tab.FOCUS -> focus.map { (group, tasks) -> title(group) to tasks }
                Tab.OPEN -> open.map { (group, tasks) -> title(group) to tasks }
                Tab.DONE -> done.groupBy { Instant.ofEpochMilli(it.doneAt!!).atZone(ZoneId.systemDefault()).toLocalDate() }.map { (day, tasks) -> dayLabel(day, today) to tasks }
            }
            if (sections.isEmpty()) {
                Box(Modifier.fillMaxSize().padding(32.dp), Alignment.Center) {
                    Text(stringResource(search?.let { if (it.isBlank()) R.string.search_hint else R.string.search_empty } ?: tab.empty), color = MaterialTheme.colorScheme.onSurfaceVariant)
                }
            } else {
                LazyColumn(Modifier.imePadding(), if (search == null) listState else searchState, contentPadding = PaddingValues(bottom = 88.dp)) {
                    for ((title, tasks) in sections) {
                        item(key = "section $title") { SectionTitle(title, late = search == null && tab != Tab.DONE && title == stringResource(R.string.overdue)) }
                        items(tasks, key = { it.id }) { task ->
                            TaskRow(task, today, search?.let { remember(task, it) { task.searchExcerpt(it) } }.orEmpty(), onOpen = { onOpen(task.id) }, onTick = { tick(task) }, onStar = { app.edit { it.toggleStar(task.id) } })
                        }
                    }
                }
            }
        }
    }

    if (adding) AddSheet(new, today, onChange = { new = it }, onClose = { adding = false }) {
        val draft = new
        new = noTask
        app.edit { it.add(draft, System.currentTimeMillis(), Random.nextInt()) }
    }
    if (clearing) Confirm(R.string.clear_title, stringResource(R.string.delete_text), R.string.delete, onClose = { clearing = false }) { app.edit { it.clearDone() } }
}

@Composable
private fun title(group: Group) = stringResource(
    when (group) {
        Group.STARRED -> R.string.starred
        Group.OVERDUE -> R.string.overdue
        Group.TODAY -> R.string.today
        Group.TOMORROW -> R.string.tomorrow
        Group.UPCOMING -> R.string.upcoming
        Group.NONE -> R.string.no_date
        Group.SOMEDAY -> R.string.someday
    },
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun SearchBar(query: String, onChange: (String) -> Unit, onClose: () -> Unit) {
    val focus = remember { FocusRequester() }
    val manager = LocalFocusManager.current
    // Back from a task that was found, the keyboard stays closed.
    var opened by rememberSaveable { mutableStateOf(false) }
    TopAppBar(
        navigationIcon = { BackButton(onClose) },
        title = {
            TextField(
                query, onChange, Modifier.fillMaxWidth().focusRequester(focus), singleLine = true, colors = plainField(),
                textStyle = MaterialTheme.typography.bodyLarge, placeholder = { Text(stringResource(R.string.search)) },
                keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions { manager.clearFocus() },
            )
        },
        actions = { if (query.isNotEmpty()) IconButton({ onChange("") }) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.clear_search)) } },
    )
    LaunchedEffect(Unit) {
        if (!opened) focus.requestFocus()
        opened = true
    }
}

@Composable
fun SectionTitle(text: String, late: Boolean = false) = Text(
    text,
    Modifier.padding(start = 16.dp, end = 16.dp, top = 16.dp, bottom = 4.dp).semantics { heading() },
    color = if (late) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
    style = MaterialTheme.typography.titleSmall,
)

@Composable
private fun TaskRow(task: Task, today: LocalDate, excerpt: String, onOpen: () -> Unit, onTick: () -> Unit, onStar: () -> Unit) {
    val markDone = stringResource(R.string.mark_done)
    Row(Modifier.fillMaxWidth().clickable(onClick = onOpen).padding(start = 4.dp, end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Checkbox(!task.open, { onTick() }, Modifier.semantics { contentDescription = "$markDone: ${task.text}" })
        Column(Modifier.weight(1f).padding(vertical = 8.dp)) {
            Text(task.text, maxLines = 2, overflow = TextOverflow.Ellipsis, color = if (task.open) Color.Unspecified else MaterialTheme.colorScheme.onSurfaceVariant)
            // Where the words of a search are, when not in the title.
            if (excerpt.isNotEmpty()) {
                Text(excerpt, color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)
            }
            Row(horizontalArrangement = Arrangement.spacedBy(12.dp), verticalAlignment = Alignment.CenterVertically) {
                // Once a task has started, only its due date matters.
                task.startDate?.takeIf { task.open && it > today }?.let { Detail(startLabel(it, today)) }
                task.dueDate?.let { day ->
                    Detail(
                        dayLabel(day, today),
                        when {
                            !task.open || day > today -> MaterialTheme.colorScheme.onSurfaceVariant
                            day == today -> MaterialTheme.colorScheme.primary
                            else -> MaterialTheme.colorScheme.error
                        },
                    )
                }
                task.progress?.let { Detail(it) }
                task.repeat?.takeIf { task.open }?.let(Repeat::parse)?.let {
                    Icon(painterResource(R.drawable.ic_repeat), repeatLabel(it), Modifier.size(14.dp), MaterialTheme.colorScheme.onSurfaceVariant)
                }
            }
        }
        if (task.open) StarButton(task.starred, onStar)
    }
}

@Composable
private fun Detail(text: String, color: Color = MaterialTheme.colorScheme.onSurfaceVariant) = Text(text, color = color, style = MaterialTheme.typography.bodySmall)

@Composable
fun StarButton(starred: Boolean, onClick: () -> Unit) = IconButton(onClick) {
    Icon(
        painterResource(if (starred) R.drawable.ic_star else R.drawable.ic_star_outline),
        stringResource(if (starred) R.string.unstar else R.string.star),
        tint = if (starred) MaterialTheme.colorScheme.primary else MaterialTheme.colorScheme.outline,
    )
}

@Composable
fun SyncIcon(status: SyncStatus) = Icon(
    painterResource(if (status == SyncStatus.OFFLINE || status == SyncStatus.CONNECTING || status == SyncStatus.REFUSED) R.drawable.ic_cloud_off else R.drawable.ic_cloud),
    stringResource(R.string.sync),
    tint = when (status) {
        SyncStatus.ONLINE, SyncStatus.SYNCED -> MaterialTheme.colorScheme.primary
        SyncStatus.REFUSED -> MaterialTheme.colorScheme.error
        else -> MaterialTheme.colorScheme.outline
    },
)

@Composable
fun plainField() = TextFieldDefaults.colors(
    focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent,
)

@OptIn(ExperimentalMaterial3Api::class)
@Composable
private fun AddSheet(new: Task, today: LocalDate, onChange: (Task) -> Unit, onClose: () -> Unit, onAdd: () -> Unit) {
    val focus = remember { FocusRequester() }
    val sheet = rememberModalBottomSheetState(skipPartiallyExpanded = true)
    val scope = rememberCoroutineScope()
    val ready = cleanTitle(new.text).isNotEmpty()

    fun close() {
        scope.launch { sheet.hide() }.invokeOnCompletion { onClose() }
    }

    fun add() {
        if (!ready) return
        onAdd()
        close()
    }

    ModalBottomSheet(onDismissRequest = onClose, sheetState = sheet) {
        Column(Modifier.verticalScroll(rememberScrollState()).navigationBarsPadding().imePadding().padding(horizontal = 8.dp)) {
            Row {
                TextField(
                    new.text, { onChange(new.copy(text = it.replace('\n', ' '))) }, Modifier.weight(1f).focusRequester(focus),
                    placeholder = { Text(stringResource(R.string.title)) }, colors = plainField(), textStyle = MaterialTheme.typography.titleMedium,
                    keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { add() }, maxLines = 4,
                )
                IconButton(::close) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.close)) }
            }
            TextField(
                new.description, { onChange(new.copy(description = it)) }, Modifier.fillMaxWidth(),
                placeholder = { Text(stringResource(R.string.description)) }, colors = plainField(), maxLines = 6,
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
            )
            Row(Modifier.fillMaxWidth().padding(8.dp), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
                Row(Modifier.weight(1f).horizontalScroll(rememberScrollState()), Arrangement.spacedBy(4.dp), Alignment.CenterVertically) {
                    StarButton(new.starred) { onChange(new.withStar(!new.starred)) }
                    StartButton(new.start, today) { onChange(new.withStart(it)) }
                    DueButton(new.dueDate, today) { onChange(new.withDue(it)) }
                    RepeatButton(new.repeat) { onChange(new.copy(repeat = it?.toString())) }
                }
                Button(::add, enabled = ready) { Text(stringResource(R.string.add)) }
            }
        }
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
}

@Composable
fun Confirm(@StringRes title: Int, text: String, @StringRes action: Int, onClose: () -> Unit, titleText: String = stringResource(title), onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onClose,
    title = { Text(titleText) },
    text = { Text(text) },
    confirmButton = { TextButton(onClick = { onClose(); onConfirm() }) { Text(stringResource(action), color = MaterialTheme.colorScheme.error) } },
    dismissButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.cancel)) } },
)

@Composable
fun BackButton(onClick: () -> Unit) = IconButton(onClick) { Icon(painterResource(R.drawable.ic_back), stringResource(R.string.back)) }

@Composable
fun SmallIcon(@DrawableRes icon: Int) = Icon(painterResource(icon), null, Modifier.size(18.dp))
