package io.github.meldgrove.todo

import androidx.compose.foundation.gestures.detectVerticalDragGestures
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.relocation.BringIntoViewRequester
import androidx.compose.foundation.relocation.bringIntoViewRequester
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.alpha
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlinx.coroutines.launch

/** The checklist of an opened task: its items, each edited in place and dragged by its handle, and a field that adds more. */
@Composable
fun Checklist(app: TodoApp, task: Task, modifier: Modifier = Modifier) {
    val id = task.id
    val add = remember { FocusRequester() }
    val focus = LocalFocusManager.current
    var dragged by remember(id) { mutableStateOf<String?>(null) }
    // The order while an item is dragged, and until its new place is stored.
    var order by remember(id) { mutableStateOf<List<String>?>(null) }
    var offset by remember(id) { mutableFloatStateOf(0f) }
    val heights = remember(id) { mutableMapOf<String, Int>() }
    val items = order.let { ids -> if (ids == null) task.items else task.items.sortedBy { item -> ids.indexOf(item.id).takeIf { it >= 0 } ?: ids.size } }
    val shown by rememberUpdatedState(items)
    LaunchedEffect(task.checklist) { if (dragged == null) order = null }

    fun drag(item: String, by: Float) {
        offset += by
        val ids = order ?: return
        val from = ids.indexOf(item)
        val to = if (offset > 0) from + 1 else from - 1
        val height = heights[ids.getOrNull(to)] ?: return
        // Past the middle of a neighbour, the two change places.
        if (kotlin.math.abs(offset) < height / 2f) return
        offset -= if (to > from) height else -height
        order = ids.toMutableList().also { it.add(to, it.removeAt(from)) }
    }

    fun drop(item: String) {
        val to = order?.indexOf(item) ?: -1
        dragged = null
        offset = 0f
        if (to < 0 || task.items.getOrNull(to)?.id == item) order = null
        else app.edit { it.moveItem(id, item, to) }
    }

    Column(modifier) {
        items.forEachIndexed { index, item ->
            key(item.id) {
                val lifted = dragged == item.id
                // The gesture outlives the composition it started in.
                val dropped by rememberUpdatedState { drop(item.id) }
                ItemRow(
                    app, id, item, onEnter = { if (items.size < MAX_ITEMS) add.requestFocus() else focus.clearFocus() },
                    Modifier.zIndex(if (lifted) 1f else 0f).graphicsLayer { translationY = if (lifted) offset else 0f }.alpha(if (lifted) 0.6f else 1f)
                        .onSizeChanged { heights[item.id] = it.height },
                    move = { by -> app.edit { it.moveItem(id, item.id, index + by) } },
                    handle = Modifier.pointerInput(item.id) {
                        detectVerticalDragGestures(
                            onDragStart = {
                                order = shown.map { it.id }
                                offset = 0f
                                dragged = item.id
                            },
                            onDragEnd = { dropped() }, onDragCancel = { dropped() },
                        ) { change, by ->
                            change.consume()
                            drag(item.id, by)
                        }
                    },
                )
            }
        }
        if (items.size < MAX_ITEMS) AddItem(id, first = items.isEmpty(), items.size, Modifier.focusRequester(add)) { text, failed -> app.addItems(id, text, failed) }
    }
}

@Composable
private fun ItemRow(app: TodoApp, task: String, item: Item, onEnter: () -> Unit, modifier: Modifier, move: (Int) -> Unit, handle: Modifier) {
    val draft = rememberDraft(item.id, item.text, ::cleanItem, needsText = true) { text, failed -> app.editText(failed) { it.editItem(task, item.id, text) } }
    var focused by remember { mutableStateOf(false) }
    val up = stringResource(R.string.move_up)
    val down = stringResource(R.string.move_down)

    fun remove() = app.edit { it.editItem(task, item.id, "") }
    // An emptied item is removed on leaving it.
    fun leave() = if (cleanItem(draft.text).isEmpty()) remove() else draft.leave(item.text)
    DisposableEffect(item.id) { onDispose { if (cleanItem(draft.text).isEmpty()) remove() } }

    Row(modifier.padding(end = 4.dp), verticalAlignment = Alignment.CenterVertically) {
        Tick(item.done, item.text, round = true) { done -> app.edit { it.tickItem(task, item.id, done) } }
        ItemField(
            draft.text,
            { text ->
                draft.type(text.replace('\n', ' '))
                if ('\n' in text) onEnter()
            },
            Modifier.weight(1f).onFocusChanged {
                if (focused && !it.isFocused) leave()
                focused = it.isFocused
            },
            item.done,
        )
        if (focused) IconButton(::remove) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.delete), tint = MaterialTheme.colorScheme.outline) }
        Box(
            handle.size(40.dp, 48.dp).semantics {
                customActions = listOf(CustomAccessibilityAction(up) { move(-1); true }, CustomAccessibilityAction(down) { move(1); true })
            },
            Alignment.Center,
        ) { Icon(painterResource(R.drawable.ic_drag), stringResource(R.string.move), Modifier.size(20.dp), MaterialTheme.colorScheme.outline) }
    }
}

/** Enter adds an item and stays for the next; leaving the field adds it too. Pasted lines are one each. */
@Composable
private fun AddItem(task: String, first: Boolean, count: Int, modifier: Modifier, onAdd: (String, () -> Unit) -> Unit) {
    var text by remember(task) { mutableStateOf("") }
    var focused by remember { mutableStateOf(false) }
    val view = remember { BringIntoViewRequester() }
    val scope = rememberCoroutineScope()
    LaunchedEffect(count) { if (focused) view.bringIntoView() }

    fun add() {
        val new = text
        text = ""
        // Not saved: back into the field, unless the next one is being typed.
        // Only after it was shown empty: the field would not notice, and ignore the next Enter.
        if (new.isNotBlank()) onAdd(new) {
            scope.launch {
                repeat(2) { withFrameNanos {} }
                if (text.isEmpty()) text = new.trim('\n')
            }
        }
    }
    LifecycleEventEffect(Lifecycle.Event.ON_PAUSE) { add() }
    DisposableEffect(task) { onDispose { add() } }

    Row(Modifier.padding(end = 16.dp).bringIntoViewRequester(view), verticalAlignment = Alignment.CenterVertically) {
        Box(Modifier.size(48.dp), Alignment.Center) { Icon(painterResource(R.drawable.ic_add), null, Modifier.size(20.dp), MaterialTheme.colorScheme.outline) }
        ItemField(
            text,
            {
                text = it
                if ('\n' in it) add()
            },
            modifier.weight(1f).onFocusChanged {
                if (focused && !it.isFocused) add()
                focused = it.isFocused
            },
            placeholder = stringResource(if (first) R.string.add_checklist else R.string.add_item),
        )
    }
}

@Composable
private fun ItemField(text: String, onType: (String) -> Unit, modifier: Modifier, done: Boolean = false, placeholder: String = "") {
    val colors = MaterialTheme.colorScheme
    BasicTextField(
        text, onType, modifier.tabMovesOn().padding(vertical = 14.dp),
        textStyle = MaterialTheme.typography.bodyMedium.copy(
            color = if (done) colors.onSurfaceVariant else colors.onSurface, textDecoration = if (done) TextDecoration.LineThrough else null,
        ),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences), cursorBrush = SolidColor(colors.primary),
    ) { field ->
        Box {
            if (text.isEmpty()) Text(placeholder, color = colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
            field()
        }
    }
}
