package io.github.meldgrove.todo

import androidx.compose.animation.core.Animatable
import androidx.compose.animation.core.Spring
import androidx.compose.animation.core.spring
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Rect
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.launch

/** The sidebar behind the list, from 0, covered, to 1. */
@Stable
class Drawer(private val scope: CoroutineScope, open: Boolean) {
    private val part = Animatable(if (open) 1f else 0f)
    val shown get() = part.value
    var open by mutableStateOf(open)
        private set

    /** Where the lists are on the screen, for a finger that slides over them. */
    val places = mutableMapOf<String, Rect>()
    /** The list under the finger. */
    var under by mutableStateOf<String?>(null)

    fun find(at: Offset) = places.entries.find { at in it.value }?.key

    fun follow(part: Float) = scope.launch { this@Drawer.part.snapTo(part.coerceIn(0f, 1f)) }

    fun settle(open: Boolean) {
        this.open = open
        scope.launch { part.animateTo(if (open) 1f else 0f, spring(dampingRatio = 0.9f, stiffness = Spring.StiffnessMediumLow)) }
    }
}
