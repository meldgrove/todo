package io.github.meldgrove.todo

import androidx.activity.compose.BackHandler
import androidx.activity.compose.PredictiveBackHandler
import androidx.annotation.DrawableRes
import androidx.compose.animation.AnimatedVisibility
import androidx.compose.animation.fadeIn
import androidx.compose.animation.fadeOut
import androidx.compose.animation.slideInVertically
import androidx.compose.animation.slideOutVertically
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.Orientation
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.gestures.draggable
import androidx.compose.foundation.gestures.rememberDraggableState
import androidx.compose.foundation.gestures.waitForUpOrCancellation
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.BoxScope
import androidx.compose.foundation.layout.BoxWithConstraints
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.defaultMinSize
import androidx.compose.foundation.layout.fillMaxHeight
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.offset
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.width
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Snackbar
import androidx.compose.material3.SnackbarHost
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.rememberUpdatedState
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.graphics.Shape
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.hapticfeedback.HapticFeedbackType
import androidx.compose.ui.input.pointer.AwaitPointerEventScope
import androidx.compose.ui.input.pointer.PointerEventTimeoutCancellationException
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.input.pointer.positionChanged
import androidx.compose.ui.layout.LayoutCoordinates
import androidx.compose.ui.layout.onGloballyPositioned
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalHapticFeedback
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.onClick
import androidx.compose.ui.semantics.role
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import java.time.LocalDate
import java.util.concurrent.CancellationException

private const val SYNC_SCREEN = "sync"
private const val SEARCH_SCREEN = "search"

/** From this width on, the sidebar is always there. */
private val WIDE = 700.dp

/** The list with the sidebar behind it, and over it a search or sync. */
@Composable
fun Screens(app: TodoApp) {
    var screen by rememberSaveable { mutableStateOf("") }
    // Before the list, which is set first: loaded with the list from before would look as if everything was deleted.
    val loaded by app.store.loaded.collectAsStateWithLifecycle()
    val list by app.store.list.collectAsStateWithLifecycle()
    val error by app.store.error.collectAsStateWithLifecycle()
    val status by app.sync.status.collectAsStateWithLifecycle()
    val shared by app.shared.collectAsStateWithLifecycle()
    val today = rememberToday()
    val home = rememberHome(app)
    val places = remember(list.tasks) { Places(list.tasks) }
    if (!loaded) return
    LaunchedEffect(places) { home.check(places) }
    LaunchedEffect(shared) {
        home.take(shared ?: return@LaunchedEffect)
        app.shared.value = null
        screen = ""
    }

    BoxWithConstraints(Modifier.fillMaxSize().background(LocalPalette.current.side)) {
        val wide = maxWidth >= WIDE
        val scope = rememberCoroutineScope()
        val drawer = remember { Drawer(scope, false) }
        val covered = !wide && drawer.open
        val top = !wide && !drawer.open && home.open == null && !home.selecting && screen == ""

        fun go(view: String) {
            home.go(view)
            drawer.settle(false)
        }
        val sidebar = @Composable { Sidebar(app, home, drawer, places, today, status, ::go, onSync = { screen = SYNC_SCREEN }) }

        // Back goes from the list to the sidebar, and from there out of the app.
        PredictiveBackHandler(top) { progress ->
            try {
                progress.collect { drawer.follow(it.progress * 0.35f) }
                drawer.settle(true)
            } catch (e: CancellationException) {
                drawer.settle(false)
                throw e
            }
        }
        BackHandler(home.selecting) { home.unselect() }
        BackHandler(home.open != null) { home.close() }

        if (wide) Row {
            Box(Modifier.width(300.dp)) { sidebar() }
            Box(Modifier.weight(1f).fillMaxHeight()) { Main(app, home, places, today, error, null) { screen = SEARCH_SCREEN } }
        } else {
            val open = minOf(maxWidth * 0.8f, 340.dp)
            Box(Modifier.width(open).graphicsLayer {
                alpha = if (drawer.shown == 0f) 0f else 0.35f + drawer.shown * 0.65f
                translationX = (drawer.shown - 1) * 36.dp.toPx()
            }) { if (drawer.shown > 0f || drawer.open) sidebar() }
            val far = with(LocalDensity.current) { open.toPx() }
            // By a finger, where there is no row to swipe.
            val pull = Modifier.draggable(
                rememberDraggableState { drawer.follow(drawer.shown + it / far) }, Orientation.Horizontal, enabled = top || covered,
                onDragStopped = { speed -> drawer.settle(if (speed > 600) true else if (speed < -600) false else drawer.shown > 0.5f) },
            )
            Box(
                Modifier.fillMaxSize().graphicsLayer {
                    translationX = drawer.shown * far
                    shape = RoundedCornerShape(30.dp.toPx() * drawer.shown)
                    clip = drawer.shown > 0f
                    shadowElevation = 16.dp.toPx() * drawer.shown
                }.then(pull),
            ) {
                Main(app, home, places, today, error, drawer, ::go) { screen = SEARCH_SCREEN }
                if (covered) {
                    val label = stringResource(R.string.close_lists)
                    Box(Modifier.fillMaxSize().semantics {
                        contentDescription = label
                        onClick {
                            drawer.settle(false)
                            true
                        }
                    }.pointerInput(Unit) { detectTapGestures { drawer.settle(false) } })
                }
            }
        }
        Sheets(app, home, places, today)
        when (screen) {
            SYNC_SCREEN -> {
                BackHandler { screen = "" }
                SyncScreen(app, onBack = { screen = "" })
            }
            SEARCH_SCREEN -> {
                BackHandler { screen = "" }
                SearchScreen(places, today, onBack = { screen = "" }) { view, task ->
                    screen = ""
                    home.go(view, task)
                }
            }
        }
    }
}

/** The list and what floats over it. drawer: null while the sidebar is always there. */
@Composable
private fun Main(app: TodoApp, home: Home, places: Places, today: LocalDate, error: StoreError?, drawer: Drawer?, go: (String) -> Unit = {}, onSearch: () -> Unit) {
    Box(Modifier.fillMaxSize()) {
        key(home.view) { ListPane(app, home, places, today, error) }
        Below(!home.selecting && home.open == null) {
            Row(Modifier.fillMaxWidth(), Arrangement.SpaceBetween) {
                Row(Modifier.floating(CircleShape).padding(horizontal = 5.dp)) {
                    if (drawer != null) MenuButton(drawer, places.counts(today)[View.INBOX.key].takeIf { home.view != View.INBOX.key } ?: 0, go)
                    IconButton(onSearch, Modifier.size(56.dp)) { Icon(painterResource(R.drawable.ic_search), stringResource(R.string.search), Modifier.size(24.dp)) }
                }
                if (error != StoreError.UNREADABLE) Box(
                    Modifier.size(64.dp, 58.dp).shadow(8.dp, RoundedCornerShape(22.dp)).background(MaterialTheme.colorScheme.primary).clickable(role = Role.Button) { home.add(places) },
                    Alignment.Center,
                ) { Icon(painterResource(R.drawable.ic_add), stringResource(R.string.add_task), Modifier.size(27.dp), MaterialTheme.colorScheme.onPrimary) }
            }
        }
        Below(home.selecting) { SelectionBar(home, places) }
        SnackbarHost(home.snackbar, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(bottom = if (home.open == null) 86.dp else 6.dp)) {
            Snackbar(it, Modifier.widthIn(max = 560.dp), shape = RoundedCornerShape(16.dp), actionColor = MaterialTheme.colorScheme.inversePrimary)
        }
    }
}

@Composable
private fun Modifier.floating(shape: Shape) = shadow(8.dp, shape).background(LocalPalette.current.card)

@Composable
private fun BoxScope.Below(visible: Boolean, content: @Composable () -> Unit) = AnimatedVisibility(
    visible, Modifier.align(Alignment.BottomCenter).navigationBarsPadding().padding(start = 16.dp, end = 16.dp, bottom = 14.dp).widthIn(max = 640.dp),
    fadeIn() + slideInVertically { it }, fadeOut() + slideOutVertically { it },
) { content() }

/** Opens the sidebar. Held, the finger slides on to a list and lets go there. */
@Composable
private fun MenuButton(drawer: Drawer, waiting: Int, go: (String) -> Unit) {
    val haptic = LocalHapticFeedback.current
    val goTo by rememberUpdatedState(go)
    var at by remember { mutableStateOf<LayoutCoordinates?>(null) }
    val label = stringResource(R.string.lists) + if (waiting > 0) ", " + pluralStringResource(R.plurals.in_inbox, waiting, waiting) else ""

    suspend fun AwaitPointerEventScope.slide() {
        haptic.performHapticFeedback(HapticFeedbackType.LongPress)
        drawer.settle(true)
        while (true) {
            val change = awaitPointerEvent().changes.first()
            // The button moves away under the finger.
            if (change.positionChanged()) drawer.under = at?.takeIf { it.isAttached }?.localToRoot(change.position)?.let(drawer::find)
            change.consume()
            if (!change.pressed) break
        }
        drawer.under?.let(goTo)
        drawer.under = null
    }

    Box(
        Modifier.size(56.dp).onGloballyPositioned { at = it }.clip(CircleShape).semantics {
            contentDescription = label
            role = Role.Button
            onClick {
                drawer.settle(true)
                true
            }
        }.pointerInput(drawer) {
            awaitEachGesture {
                awaitFirstDown().consume()
                val up = try {
                    withTimeout(230) { waitForUpOrCancellation() != null }
                } catch (_: PointerEventTimeoutCancellationException) {
                    slide()
                    false
                }
                if (up) drawer.settle(true)
            }
        },
        Alignment.Center,
    ) {
        Icon(painterResource(R.drawable.ic_menu), null, Modifier.size(24.dp))
        if (waiting > 0) Box(
            Modifier.align(Alignment.TopEnd).offset((-5).dp, 8.dp).defaultMinSize(19.dp, 19.dp).background(LocalPalette.current.blue, CircleShape).padding(horizontal = 4.dp), Alignment.Center,
        ) { Text("$waiting", color = MaterialTheme.colorScheme.surface, fontSize = 11.5.sp, lineHeight = 13.sp, fontWeight = FontWeight.Bold) }
    }
}

@Composable
private fun SelectionBar(home: Home, places: Places) {
    val ids = home.selected.toList()
    val colors = MaterialTheme.colorScheme
    Row(
        Modifier.fillMaxWidth().shadow(8.dp, RoundedCornerShape(22.dp)).background(colors.inverseSurface).padding(4.dp), verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(home::unselect) { Icon(painterResource(R.drawable.ic_close), stringResource(R.string.unselect), Modifier.size(22.dp), colors.inverseOnSurface) }
        Text(pluralStringResource(R.plurals.selected, ids.size, ids.size), Modifier.weight(1f), colors.inverseOnSurface, style = MaterialTheme.typography.bodyMedium, fontWeight = FontWeight.SemiBold, maxLines = 1)
        SelectionButton(R.drawable.ic_upcoming, stringResource(R.string.plan)) { home.sheet = Sheet.Day(ids) }
        SelectionButton(R.drawable.ic_project, stringResource(R.string.move)) { home.sheet = Sheet.Move(ids) }
        SelectionButton(R.drawable.ic_check, stringResource(R.string.done)) { home.finish(ids.mapNotNull { places[it] }) }
        SelectionButton(R.drawable.ic_delete, stringResource(R.string.delete)) { home.sheet = Sheet.Delete(ids) }
    }
}

@Composable
private fun SelectionButton(@DrawableRes icon: Int, name: String, size: Dp = 58.dp, onClick: () -> Unit) = Column(
    Modifier.defaultMinSize(size, 54.dp).clip(RoundedCornerShape(18.dp)).clickable(role = Role.Button, onClick = onClick).padding(horizontal = 4.dp),
    Arrangement.spacedBy(3.dp, Alignment.CenterVertically), Alignment.CenterHorizontally,
) {
    Icon(painterResource(icon), null, Modifier.size(21.dp), MaterialTheme.colorScheme.inverseOnSurface)
    Text(name, color = MaterialTheme.colorScheme.inverseOnSurface, fontSize = 11.5.sp, lineHeight = 13.sp, maxLines = 1)
}
