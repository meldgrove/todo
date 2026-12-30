package io.github.meldgrove.todo

import android.content.Context
import androidx.annotation.DrawableRes
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.animation.core.spring
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.detectDragGesturesAfterLongPress
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.rotate
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.layout.boundsInRoot
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.selected
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.zIndex
import androidx.core.content.edit
import java.time.LocalDate
import kotlinx.coroutines.launch

/** The areas that are folded up on this device. */
private class Folded(context: Context) {
    private val stored = context.getSharedPreferences("sidebar", Context.MODE_PRIVATE)
    var areas by mutableStateOf(stored.getStringSet(KEY, null).orEmpty().toSet())
        private set

    fun toggle(area: String) {
        areas = if (area in areas) areas - area else areas + area
        stored.edit { putStringSet(KEY, areas) }
    }

    private companion object {
        const val KEY = "folded"
    }
}

/** All lists, near the thumb: the ones that are always there, then projects and areas. Projects are dragged to another place or area. */
@Composable
fun Sidebar(app: TodoApp, home: Home, drawer: Drawer, places: Places, today: LocalDate, status: SyncStatus, onGo: (String) -> Unit, onSync: () -> Unit) {
    val context = LocalContext.current
    val folded = remember { Folded(context) }
    val counts = remember(places, today) { places.counts(today) }
    val list = rememberLazyListState()
    val scope = rememberCoroutineScope()
    val haptic = LocalHapticFeedback.current
    val reorder = remember { Reorder<SidebarPlace>(list, { it.task.id }) { _, _ -> true } }
    val now = places.sidebar.filter { !it.inArea || places.parentOf(it.task)?.id !in folded.areas }
    val rows by rememberUpdatedState(now)
    val shown = reorder.order ?: now
    ScrollWhileDragging(reorder)
    LaunchedEffect(drawer.under) { if (drawer.under != null) haptic.performHapticFeedback(HapticFeedbackType.SegmentTick) }

    /** A project was let go at this place: it is in the area above it. */
    fun drop(order: List<SidebarPlace>, at: Int) {
        val id = order[at].task.id
        val area = order.take(at).lastOrNull { it.task.kind == Kind.AREA }?.task?.id
        // Between the projects of that area, also those that are folded up.
        val before = order.getOrNull(at - 1)?.task?.let { above ->
            if (above.kind == Kind.PROJECT) above.id else places.sidebar.lastOrNull { it.task.id != id && places.parentOf(it.task)?.id == above.id && above.id in folded.areas }?.task?.id
        }
        val after = order.getOrNull(at + 1)?.task?.takeIf { it.kind == Kind.PROJECT }?.id
        app.edit { it.move(id, before, after, System.currentTimeMillis(), To(area)) }
    }

    Column(Modifier.fillMaxHeight().systemBarsPadding().padding(horizontal = 10.dp)) {
        LazyColumn(Modifier.weight(1f).fillMaxWidth(), list, verticalArrangement = Arrangement.Bottom) {
            items(View.entries.filter { it != View.DONE }, { it.key }) { view ->
                Box(Modifier.padding(bottom = if (view == View.INBOX) 12.dp else if (view == View.SOMEDAY && shown.isNotEmpty()) 16.dp else 0.dp)) {
                    SidebarItem(home, drawer, view.key, stringResource(view.title), counts[view.key], onGo = onGo) { ViewIcon(view, tint = it ?: view.color()) }
                }
            }
            items(shown, { it.task.id }) { (task, inArea) ->
                val lifted = reorder.dragged == task.id
                val area = task.kind == Kind.AREA
                Box(
                    Modifier.animateItem(placementSpec = if (lifted) null else spring(stiffness = 500f)).zIndex(if (lifted) 1f else 0f)
                        .graphicsLayer { translationY = if (lifted) reorder.offset else 0f }
                        .then(if (area) Modifier.padding(top = 8.dp) else Modifier.padding(start = if (inArea) 14.dp else 0.dp).pointerInput(task.id) {
                            detectDragGesturesAfterLongPress(
                                onDragStart = {
                                    haptic.performHapticFeedback(HapticFeedbackType.LongPress)
                                    reorder.start(task.id, rows)
                                },
                                onDragEnd = { scope.launch { reorder.drop(rows, ::drop) } }, onDragCancel = { scope.launch { reorder.drop(rows, ::drop) } },
                            ) { change, by ->
                                change.consume()
                                reorder.drag(by.y)
                            }
                        }).then(if (lifted) Modifier.shadow(8.dp, RoundedCornerShape(14.dp)).background(LocalPalette.current.card) else Modifier),
                ) {
                    SidebarItem(
                        home, drawer, task.id, task.text, counts[task.id].takeIf { !area }, bold = area, onGo = onGo,
                        tag = task.dueDate?.takeIf { it <= today }?.let { dueLabel(it, today) to if (it < today) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary },
                        end = if (!area || places.sidebar.none { places.parentOf(it.task)?.id == task.id }) null else ({
                            val turn by animateFloatAsState(if (task.id in folded.areas) -90f else 0f)
                            IconButton({ folded.toggle(task.id) }, Modifier.size(44.dp)) {
                                Icon(
                                    painterResource(R.drawable.ic_expand), stringResource(if (task.id in folded.areas) R.string.unfold else R.string.fold, task.text),
                                    Modifier.size(20.dp).rotate(turn), MaterialTheme.colorScheme.onSurfaceVariant,
                                )
                            }
                        }),
                    ) { PlaceIcon(task, places, color = it ?: MaterialTheme.colorScheme.primary) }
                }
            }
            item("new") {
                Row(
                    Modifier.fillMaxWidth().heightIn(min = 48.dp).clip(RoundedCornerShape(14.dp)).clickable { home.sheet = Sheet.New(null) }.padding(horizontal = 14.dp),
                    Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
                ) {
                    Icon(painterResource(R.drawable.ic_add), null, Modifier.size(23.dp), MaterialTheme.colorScheme.onSurfaceVariant)
                    Text(stringResource(R.string.new_place), color = MaterialTheme.colorScheme.onSurfaceVariant, style = MaterialTheme.typography.bodyLarge)
                }
            }
        }
        Row(Modifier.padding(top = 10.dp, bottom = 12.dp, start = 4.dp), Arrangement.spacedBy(6.dp)) {
            Foot(R.drawable.ic_check, stringResource(R.string.done), chosen = home.view == View.DONE.key) { onGo(View.DONE.key) }
            val off = status == SyncStatus.OFFLINE || status == SyncStatus.CONNECTING || status == SyncStatus.REFUSED
            Foot(if (off) R.drawable.ic_cloud_off else R.drawable.ic_cloud, stringResource(R.string.sync), if (status == SyncStatus.REFUSED) MaterialTheme.colorScheme.error else null, onClick = onSync)
        }
    }
}

@Composable
private fun SidebarItem(
    home: Home, drawer: Drawer, key: String, name: String, count: Int?, bold: Boolean = false, tag: Pair<String, Color>? = null, onGo: (String) -> Unit, end: (@Composable () -> Unit)? = null,
    icon: @Composable (Color?) -> Unit,
) {
    val colors = MaterialTheme.colorScheme
    val chosen = home.view == key
    val under = drawer.under == key
    val text = if (under) colors.onPrimary else colors.onSurface
    DisposableEffect(key) { onDispose { drawer.places -= key } }
    Row(
        Modifier.fillMaxWidth().heightIn(min = 48.dp).onGloballyPositioned { drawer.places[key] = it.boundsInRoot() }.clip(RoundedCornerShape(14.dp))
            .background(if (under) colors.primary else if (chosen) colors.surface else Color.Transparent).clickable(role = Role.Tab) { onGo(key) }.semantics { selected = chosen }
            .padding(start = 14.dp, end = if (end == null) 14.dp else 2.dp),
        Arrangement.spacedBy(14.dp), Alignment.CenterVertically,
    ) {
        icon(if (under) colors.onPrimary else null)
        Text(name, Modifier.weight(1f), text, style = MaterialTheme.typography.bodyLarge, fontWeight = if (chosen || bold) FontWeight.SemiBold else null, maxLines = 1, overflow = TextOverflow.Ellipsis)
        if (tag != null) Text(tag.first, color = if (under) colors.onPrimary else tag.second, style = MaterialTheme.typography.bodySmall, fontWeight = FontWeight.SemiBold)
        if (count != null && count > 0) Text("$count", color = if (under) colors.onPrimary else colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium)
        end?.invoke()
    }
}

@Composable
private fun Foot(@DrawableRes icon: Int, name: String, tint: Color? = null, chosen: Boolean = false, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.heightIn(min = 44.dp).clip(RoundedCornerShape(12.dp)).background(if (chosen) colors.surface else Color.Transparent).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 12.dp),
        Arrangement.spacedBy(9.dp), Alignment.CenterVertically,
    ) {
        Icon(painterResource(icon), null, Modifier.size(20.dp), tint ?: colors.onSurfaceVariant)
        Text(name, color = tint ?: colors.onSurfaceVariant, style = MaterialTheme.typography.bodyMedium, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}
