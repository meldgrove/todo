package io.github.meldgrove.todo

import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusDirection
import androidx.compose.ui.input.key.Key
import androidx.compose.ui.input.key.KeyEventType
import androidx.compose.ui.input.key.isShiftPressed
import androidx.compose.ui.input.key.key
import androidx.compose.ui.input.key.onPreviewKeyEvent
import androidx.compose.ui.input.key.type
import androidx.compose.ui.platform.LocalFocusManager
import androidx.lifecycle.Lifecycle
import androidx.lifecycle.compose.LifecycleEventEffect
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.delay

/**
 * A text edited in place. It saves shortly after typing stops, and shows a
 * change from another device unless there is typing it would replace.
 */
@Stable
class Draft(stored: String, private val clean: (String) -> String, private val needsText: Boolean, private val save: (String, () -> Unit) -> Unit) {
    var text by mutableStateOf(stored)
        private set
    /** Where editing starts. */
    var cursor = 0
    // Set again from the thread that saves.
    @Volatile private var edited = false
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
        // What could not be saved is saved with the next try.
        save(text) { edited = true }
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

/** needsText: emptied, it is not saved. save: gets the text, and what to call when it could not be saved. */
@Composable
fun rememberDraft(id: String, stored: String, clean: (String) -> String, needsText: Boolean = false, save: (String, () -> Unit) -> Unit): Draft {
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
