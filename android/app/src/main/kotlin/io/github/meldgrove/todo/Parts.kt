package io.github.meldgrove.todo

import androidx.annotation.DrawableRes
import androidx.annotation.StringRes
import androidx.compose.animation.animateColorAsState
import androidx.compose.animation.core.animateFloatAsState
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.clickable
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.AlertDialog
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.material3.TextFieldDefaults
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

// Small parts that several screens share.

@get:StringRes
val View.title get() = when (this) {
    View.INBOX -> R.string.inbox
    View.FOCUS -> R.string.focus
    View.UPCOMING -> R.string.upcoming
    View.ANYTIME -> R.string.anytime
    View.SOMEDAY -> R.string.someday
    View.DONE -> R.string.done
}

@get:DrawableRes
val View.icon get() = when (this) {
    View.INBOX -> R.drawable.ic_inbox
    View.FOCUS -> R.drawable.ic_focus
    View.UPCOMING -> R.drawable.ic_upcoming
    View.ANYTIME -> R.drawable.ic_anytime
    View.SOMEDAY -> R.drawable.ic_someday
    View.DONE -> R.drawable.ic_check
}

@Composable
fun View.color() = when (this) {
    View.INBOX -> LocalPalette.current.blue
    View.FOCUS -> MaterialTheme.colorScheme.primary
    View.UPCOMING -> LocalPalette.current.red
    View.ANYTIME -> LocalPalette.current.teal
    View.SOMEDAY -> LocalPalette.current.sand
    View.DONE -> MaterialTheme.colorScheme.onSurfaceVariant
}

@Composable
fun ViewIcon(view: View, size: Dp = 23.dp, tint: Color = view.color()) = Icon(painterResource(view.icon), null, Modifier.size(size), tint)

/** An area, or a project: a circle that fills up as its tasks get done. */
@Composable
fun PlaceIcon(place: Task, places: Places, size: Dp = 23.dp, color: Color = MaterialTheme.colorScheme.primary) {
    if (place.kind == Kind.AREA) return Icon(painterResource(R.drawable.ic_area), null, Modifier.size(size), color)
    if (!place.open) return Icon(painterResource(R.drawable.ic_check), null, Modifier.size(size), color)
    val progress = places.progress(place.id)
    val part by animateFloatAsState(if (progress.total == 0) 0f else progress.done.toFloat() / progress.total)
    Canvas(Modifier.size(size)) {
        val unit = this.size.width / 24
        drawCircle(color, 9 * unit, style = Stroke(1.9f * unit))
        drawArc(color, -90f, 360 * part, true, Offset(5.7f * unit, 5.7f * unit), Size(12.6f * unit, 12.6f * unit))
    }
}

/** The box, or for a checklist the circle, that is ticked. A finger may miss it by a bit. */
@Composable
fun Tick(done: Boolean, label: String, modifier: Modifier = Modifier, round: Boolean = false, enabled: Boolean = true, onTick: (Boolean) -> Unit) {
    val fill by animateFloatAsState(if (done) 1f else 0f)
    val colors = MaterialTheme.colorScheme
    val edge by animateColorAsState(if (done || round) colors.primary else LocalPalette.current.faint)
    val shape = if (round) CircleShape else RoundedCornerShape(7.dp)
    Box(
        modifier.size(48.dp).clip(CircleShape).toggleable(done, enabled = enabled, role = Role.Checkbox, onValueChange = onTick).semantics { contentDescription = label },
        Alignment.Center,
    ) {
        Box(Modifier.size(if (round) 19.dp else 21.dp).border(1.8.dp, edge, shape).clip(shape).background(colors.primary.copy(alpha = fill)), Alignment.Center) {
            Icon(
                painterResource(R.drawable.ic_check), null,
                Modifier.size(15.dp).graphicsLayer {
                    alpha = fill
                    scaleX = 0.5f + fill / 2
                    scaleY = 0.5f + fill / 2
                },
                colors.onPrimary,
            )
        }
    }
}

/** Something of a task that can be set: only an icon until it is. */
@Composable
fun Chip(@DrawableRes icon: Int, name: String, value: String?, modifier: Modifier = Modifier, strong: Boolean = false, onClick: () -> Unit) {
    val colors = MaterialTheme.colorScheme
    Row(
        modifier.heightIn(min = 42.dp).clip(CircleShape).background(if (strong) colors.primaryContainer else LocalPalette.current.soft).clickable(role = Role.Button, onClick = onClick)
            .semantics(mergeDescendants = true) { contentDescription = if (value == null) name else "$name: $value" }.padding(horizontal = 13.dp),
        Arrangement.spacedBy(7.dp), Alignment.CenterVertically,
    ) {
        Icon(painterResource(icon), null, Modifier.size(18.dp), if (strong) colors.onPrimaryContainer else colors.onSurfaceVariant)
        if (value != null) Text(
            value, color = if (strong) colors.onPrimaryContainer else colors.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis,
            style = MaterialTheme.typography.bodyMedium,
        )
    }
}

@Composable
fun StarButton(starred: Boolean, onClick: () -> Unit) = IconButton(onClick) {
    Icon(
        painterResource(if (starred) R.drawable.ic_star else R.drawable.ic_star_outline),
        stringResource(if (starred) R.string.unstar else R.string.star), Modifier.size(22.dp),
        tint = if (starred) LocalPalette.current.sand else MaterialTheme.colorScheme.onSurfaceVariant,
    )
}

@Composable
fun plainField() = TextFieldDefaults.colors(
    focusedContainerColor = Color.Transparent, unfocusedContainerColor = Color.Transparent,
    focusedIndicatorColor = Color.Transparent, unfocusedIndicatorColor = Color.Transparent,
)

@Composable
fun Confirm(title: String, text: String, @StringRes action: Int, onClose: () -> Unit, loses: Boolean = true, onConfirm: () -> Unit) = AlertDialog(
    onDismissRequest = onClose,
    title = { Text(title) },
    text = { Text(text) },
    confirmButton = { TextButton(onClick = { onClose(); onConfirm() }) { Text(stringResource(action), color = if (loses) MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary) } },
    dismissButton = { TextButton(onClick = onClose) { Text(stringResource(R.string.cancel)) } },
)

@Composable
fun BackButton(onClick: () -> Unit) = IconButton(onClick) { Icon(painterResource(R.drawable.ic_back), stringResource(R.string.back)) }
