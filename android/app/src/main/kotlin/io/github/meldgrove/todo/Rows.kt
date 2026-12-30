package io.github.meldgrove.todo

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.spring
import androidx.compose.animation.core.tween
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.gestures.detectHorizontalDragGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.material3.Icon
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.onSizeChanged
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.CustomAccessibilityAction
import androidx.compose.ui.semantics.customActions
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import kotlin.math.abs
import kotlin.math.sign
import kotlinx.coroutines.delay
import kotlinx.coroutines.launch

/** What a swipe does. leaves: the task goes out of the list, so the row slides away. */
class Swipe(@param:StringRes val label: Int, @param:DrawableRes val icon: Int, val color: Color, val leaves: Boolean = false, val act: () -> Unit)

/** Holding a row picks it. Moving on without letting go drags it. */
class Hold(val onHold: () -> Unit, val onDrag: (Float) -> Unit = {}, val onDrop: () -> Unit = {})

/**
 * A row that can be swiped: right for one thing, left for the other. Without either, it still listens: when the listener goes while a finger is
 * down, such as when a held row is picked, Compose also cancels the hold.
 */
@Composable
fun SwipeRow(right: Swipe?, left: Swipe?, content: @Composable () -> Unit) {
    val x = remember { Animatable(0f) }
    var pulled by remember { mutableFloatStateOf(0f) }
    var width by remember { mutableFloatStateOf(0f) }
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val density = LocalDensity.current
    val limit = with(density) { 74.dp.toPx() }
    val far = with(density) { 150.dp.toPx() }
    val swipe = if (pulled > 0) right else if (pulled < 0) left else null
    val ready = abs(pulled) > limit
    val rights by rememberUpdatedState(right)
    val lefts by rememberUpdatedState(left)

    Box(
        Modifier.fillMaxWidth().onSizeChanged { width = it.width.toFloat() }.pointerInput(Unit) {
            fun settle(chosen: Swipe?) = scope.launch {
                if (chosen?.leaves == true) x.animateTo(sign(pulled) * width, tween(150))
                chosen?.act?.invoke()
                // It may stay in this list after all.
                if (chosen?.leaves == true) delay(250)
                x.animateTo(0f, tween(200))
                pulled = 0f
            }
            // When Android takes the finger away, such as for Back, nothing happens.
            detectHorizontalDragGestures(
                onDragStart = { pulled = 0f }, onDragCancel = { settle(null) },
                onDragEnd = { settle((if (pulled > 0) rights else lefts)?.takeIf { abs(pulled) > limit }) },
            ) { change, by ->
                if (rights == null && lefts == null) return@detectHorizontalDragGestures
                change.consume()
                val was = abs(pulled) > limit
                pulled += by
                if (abs(pulled) > limit != was) haptic.performHapticFeedback(if (was) HapticFeedbackType.SegmentFrequentTick else HapticFeedbackType.GestureThresholdActivate)
                // Far enough, it opens so that what it does can be read. After that, it gets harder to pull.
                val shown = if (abs(pulled) <= limit) abs(pulled) else if (abs(pulled) > far) far + (abs(pulled) - far) * 0.3f else far
                scope.launch { x.animateTo(sign(pulled) * shown, spring(stiffness = 3000f)) }
            }
        },
    ) {
        if (swipe != null) {
            val color = if (ready) MaterialTheme.colorScheme.surface else MaterialTheme.colorScheme.onSurfaceVariant
            Row(
                Modifier.matchParentSize().background(if (ready) swipe.color else LocalPalette.current.soft).padding(horizontal = 22.dp),
                Arrangement.spacedBy(10.dp, if (pulled > 0) Alignment.Start else Alignment.End), Alignment.CenterVertically,
            ) {
                val icon = @Composable { Icon(painterResource(swipe.icon), null, Modifier.size(22.dp), color) }
                if (pulled > 0) icon()
                Text(stringResource(swipe.label), color = color, fontWeight = FontWeight.SemiBold, style = MaterialTheme.typography.bodyMedium)
                if (pulled < 0) icon()
            }
        }
        Box(Modifier.graphicsLayer { translationX = x.value }) { content() }
    }
}

/**
 * A task or a project in a list. place: the area or project it is in, when the list does not say so. excerpt: where the words of a search
 * are, when not in the title. inDay: under the day it is planned for.
 */
@Composable
fun TaskRow(
    task: Task, places: Places, today: LocalDate, modifier: Modifier = Modifier, place: Task? = null, excerpt: String = "", inDay: Boolean = false, ticked: Boolean = !task.open,
    selected: Boolean = false, actions: List<CustomAccessibilityAction> = emptyList(), hold: Hold? = null, onTick: (() -> Unit)?, onClick: () -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val held by rememberUpdatedState(hold)
    Row(
        modifier.fillMaxWidth().heightIn(min = 52.dp).background(if (selected) colors.primaryContainer else colors.surface).clickable(onClick = onClick)
            .then(if (hold == null) Modifier else Modifier.pointerInput(task.id) {
                detectDragGesturesAfterLongPress(onDragStart = { held?.onHold?.invoke() }, onDragEnd = { held?.onDrop?.invoke() }, onDragCancel = { held?.onDrop?.invoke() }) { change, by ->
                    change.consume()
                    held?.onDrag?.invoke(by.y)
                }
            })
            .semantics {
                customActions = actions
                if (hold != null) this.selected = selected
            }
            .padding(start = 8.dp, end = 20.dp),
    ) {
        // As high as the first line of the title, with the space above and below it.
        Box(Modifier.heightIn(min = 26.dp + with(LocalDensity.current) { MaterialTheme.typography.bodyLarge.lineHeight.toDp() }), Alignment.Center) {
            if (task.kind == null || !task.open) Tick(ticked, stringResource(if (task.open) R.string.mark_done else R.string.mark_open) + ": " + task.text, enabled = onTick != null) { onTick?.invoke() }
            else Box(Modifier.size(48.dp), Alignment.Center) { PlaceIcon(task, places) }
        }
        Column(Modifier.weight(1f).padding(top = 13.dp, bottom = 12.dp, start = 2.dp)) {
            Row {
                if (task.starred && task.open) Icon(painterResource(R.drawable.ic_star), stringResource(R.string.starred), Modifier.padding(top = 3.dp, end = 6.dp).size(16.dp), LocalPalette.current.sand)
                Text(task.text, color = if (ticked) colors.onSurfaceVariant else colors.onSurface, style = MaterialTheme.typography.bodyLarge, maxLines = 3, overflow = TextOverflow.Ellipsis)
            }
            if (excerpt.isNotEmpty()) Small(excerpt)
            val repeat = task.repeat?.takeIf { task.open }?.let(Repeat::parse)
            val notes = listOfNotNull(
                place?.text, if (task.kind == Kind.PROJECT) places.progress(task.id).takeIf { it.total > 0 }?.let { "${it.done}/${it.total}" } else task.progress,
                stringResource(R.string.note).takeIf { task.description.isNotEmpty() && excerpt.isEmpty() }, repeat?.let { repeatLabel(it) },
            )
            if (notes.isNotEmpty()) Small(notes.joinToString(" · "))
        }
        if (task.open) Tag(task, today, inDay)
    }
}

@Composable
private fun Small(text: String) =
    Text(text, Modifier.padding(top = 1.dp), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodySmall, maxLines = 1, overflow = TextOverflow.Ellipsis)

/** The date that matters: when it is due, else when it starts. */
@Composable
private fun Tag(task: Task, today: LocalDate, inDay: Boolean) {
    val colors = MaterialTheme.colorScheme
    val due = task.dueDate
    val start = task.startDate
    val text = when {
        due != null && inDay && due == task.planned -> stringResource(R.string.due_here)
        due != null -> dueLabel(due, today)
        inDay -> return
        start != null && start > today -> dayLabel(start, today)
        task.someday -> stringResource(R.string.someday)
        else -> return
    }
    Text(
        text, Modifier.padding(start = 12.dp, top = 15.dp), maxLines = 1, style = MaterialTheme.typography.bodySmall,
        color = if (due != null && due < today) colors.error else if (due == today) colors.primary else colors.onSurfaceVariant,
        fontWeight = if (due != null && due <= today) FontWeight.SemiBold else null,
    )
}
