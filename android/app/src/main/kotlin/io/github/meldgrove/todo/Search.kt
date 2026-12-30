package io.github.meldgrove.todo

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.consumeWindowInsets
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.imePadding
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.LazyListScope
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TextField
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.heading
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.unit.dp
import java.time.LocalDate

/** Finds tasks, areas, and projects. onGo: to a list, and there to a task. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun SearchScreen(places: Places, today: LocalDate, onBack: () -> Unit, onGo: (view: String, task: String?) -> Unit) {
    var query by rememberSaveable { mutableStateOf("") }
    val focus = remember { FocusRequester() }
    val manager = LocalFocusManager.current
    val list = rememberLazyListState()
    val found = remember(places, today, query) { places.tasks.search(query, today) }

    fun go(task: Task) = when (val view = places.viewOf(task, today)) {
        null -> onGo(task.id, null)
        View.ANYTIME -> onGo(places.placeOf(task)!!.id, task.id)
        else -> onGo(view.key, task.id.takeIf { task.kind == null })
    }

    Scaffold(topBar = {
        TopAppBar(
            navigationIcon = { BackButton(onBack) },
            title = {
                TextField(
                    query,
                    {
                        query = it
                        list.requestScrollToItem(0)
                    },
                    Modifier.fillMaxWidth().focusRequester(focus), singleLine = true, colors = plainField(),
                    textStyle = MaterialTheme.typography.bodyLarge, placeholder = { Text(stringResource(R.string.search)) },
                    keyboardOptions = KeyboardOptions(imeAction = ImeAction.Search), keyboardActions = KeyboardActions { manager.clearFocus() },
                )
            },
            actions = { if (query.isNotEmpty()) IconButton({ query = "" }) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.clear_search)) } },
        )
    }) { padding ->
        Box(Modifier.padding(padding).consumeWindowInsets(padding).imePadding().fillMaxSize()) {
            if (found.places.isEmpty() && found.open.isEmpty() && found.done.isEmpty()) {
                Text(
                    stringResource(if (query.isBlank()) R.string.search_hint else R.string.search_empty), Modifier.align(Alignment.Center).padding(32.dp),
                    color = MaterialTheme.colorScheme.onSurfaceVariant,
                )
            } else LazyColumn(Modifier.fillMaxSize(), list, PaddingValues(bottom = 24.dp)) {
                val row = @Composable { task: Task ->
                    TaskRow(task, places, today, place = places.placeOf(task), excerpt = remember(task, query) { task.searchExcerpt(query) }, onTick = null) { go(task) }
                }
                part(R.string.areas_and_projects, found.places, row)
                part(R.string.to_do, found.open, row)
                part(R.string.done, found.done, row)
            }
        }
    }
    LaunchedEffect(Unit) { focus.requestFocus() }
}

private fun LazyListScope.part(title: Int, tasks: List<Task>, row: @Composable (Task) -> Unit) {
    if (tasks.isEmpty()) return
    item("title $title") {
        Text(
            stringResource(title), Modifier.padding(start = 22.dp, end = 22.dp, top = 18.dp, bottom = 4.dp).semantics { heading() },
            color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.titleSmall,
        )
    }
    items(tasks, { it.id }) { row(it) }
}
