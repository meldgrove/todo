package io.github.meldgrove.todo

import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.animate
import androidx.compose.animation.core.spring
import androidx.compose.foundation.gestures.scrollBy
import androidx.compose.foundation.lazy.LazyListLayoutInfo
import androidx.compose.foundation.lazy.LazyListState
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.withFrameNanos
import androidx.compose.ui.unit.dp
import androidx.compose.ui.platform.LocalDensity

/**
 * A row dragged to another place in a list. The list shows order while it is not null.
 * mayPass: whether the dragged row can change places with this neighbour.
 */
@Stable
class Reorder<T : Any>(private val list: LazyListState, private val key: (T) -> String, private val mayPass: (dragged: T, other: T) -> Boolean) {
    var order by mutableStateOf<List<T>?>(null)
        private set
    var dragged by mutableStateOf<String?>(null)
        private set
    private var held = false

    // Where the row is in the window of the list, wherever it scrolls to.
    private var top by mutableFloatStateOf(0f)
    // The layout the last change of places was made in: the next waits for a new one.
    private var passed: LazyListLayoutInfo? = null

    private fun place(of: String?) = list.layoutInfo.visibleItemsInfo.find { it.key == of }

    /** How far the dragged row is from its place in the list. */
    val offset get() = place(dragged)?.let { top - it.offset } ?: 0f

    fun start(id: String, rows: List<T>) {
        top = place(id)?.offset?.toFloat() ?: return
        order = rows
        dragged = id
        held = true
    }

    fun drag(by: Float) {
        if (!held) return
        top += by
        pass()
    }

    private fun pass() {
        val rows = order ?: return
        val info = list.layoutInfo
        if (info === passed) return
        val now = place(dragged) ?: return
        val from = rows.indexOfFirst { key(it) == dragged }
        val down = top > now.offset
        val to = if (down) from + 1 else from - 1
        val other = rows.getOrNull(to) ?: return
        val next = place(key(other)) ?: return
        if (!mayPass(rows[from], other)) return
        // Past the middle of a neighbour, the two change places.
        val middle = next.offset + next.size / 2f
        if (if (down) top + now.size < middle else top > middle) return
        passed = info
        // The list would follow its first row to the new place.
        if (minOf(now.index, next.index) <= list.firstVisibleItemIndex) list.requestScrollToItem(list.firstVisibleItemIndex, list.firstVisibleItemScrollOffset)
        order = rows.toMutableList().also { it.add(to, it.removeAt(from)) }
    }

    /** Near an end of the list, it scrolls on. */
    suspend fun scroll(edge: Float) {
        while (held) {
            withFrameNanos {}
            val now = place(dragged) ?: continue
            val info = list.layoutInfo
            val start = info.viewportStartOffset + edge
            val end = info.viewportEndOffset - edge * 1.5f
            val by = if (top < start) (top - start) / 8 else if (top + now.size > end) (top + now.size - end) / 8 else 0f
            if (by != 0f && list.scrollBy(by.coerceIn(-24f, 24f)) != 0f) pass()
        }
    }

    /** Lets go: the row slides into its place. Then the rows, with the dragged one, or null when it is where it was. */
    suspend fun drop(rows: List<T>, onDrop: (List<T>, Int) -> Unit) {
        val order = order ?: return
        held = false
        val at = order.indexOfFirst { key(it) == dragged }
        if (order.map(key) != rows.map(key)) onDrop(order, at)
        val now = place(dragged)
        if (now != null) animate(offset, 0f, animationSpec = spring(stiffness = Spring.StiffnessMediumLow)) { value, _ -> top = (place(dragged)?.offset ?: now.offset) + value }
        if (held) return
        dragged = null
        this.order = null
    }
}

@Composable
fun ScrollWhileDragging(reorder: Reorder<*>) {
    val edge = with(LocalDensity.current) { 72.dp.toPx() }
    LaunchedEffect(reorder.dragged) { if (reorder.dragged != null) reorder.scroll(edge) }
}
