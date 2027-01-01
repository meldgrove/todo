package io.github.meldgrove.todo

import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.gestures.detectTapGestures
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.FlowRow
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.widthIn
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardActions
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Icon
import androidx.compose.material3.IconButton
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.draw.shadow
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.ImeAction
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.unit.dp
import java.time.LocalDate

/** An opened task, in its place in the list. What is typed is saved as it is typed. */
@Composable
fun TaskCard(app: TodoApp, home: Home, task: Task, places: Places, today: LocalDate, ticked: Boolean) {
    val id = task.id
    val title = rememberDraft(id, task.text, ::cleanTitle, needsText = true) { text, failed -> app.editText(failed) { it.edit(id, title = text) } }
    val description = rememberDraft(id, task.description, ::cleanDescription) { text, failed -> app.editText(failed) { it.edit(id, description = text) } }
    val focus = LocalFocusManager.current
    val colors = MaterialTheme.colorScheme
    val shape = RoundedCornerShape(20.dp)

    Column(
        Modifier.padding(horizontal = 10.dp, vertical = 10.dp).fillMaxWidth().shadow(8.dp, shape).background(LocalPalette.current.card, shape).border(0.5.dp, colors.outlineVariant, shape)
            // A tap between the fields does not close it.
            .pointerInput(Unit) { detectTapGestures { focus.clearFocus() } }.padding(bottom = 8.dp),
    ) {
        Row(Modifier.padding(end = 4.dp)) {
            Tick(ticked, stringResource(if (task.open) R.string.mark_done else R.string.mark_open) + ": " + task.text) {
                // Saves what is typed: a repeating task hands it on.
                focus.clearFocus()
                home.finish(listOf(task))
            }
            BasicTextField(
                title.text, { title.type(it.replace('\n', ' ')) },
                Modifier.weight(1f).tabMovesOn().onFocusChanged { if (!it.isFocused) title.leave(task.text) }.padding(top = 12.dp, bottom = 10.dp, start = 2.dp),
                textStyle = MaterialTheme.typography.titleMedium.copy(color = if (task.open) colors.onSurface else colors.onSurfaceVariant, fontWeight = FontWeight.SemiBold),
                keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences, imeAction = ImeAction.Done), keyboardActions = KeyboardActions { focus.clearFocus() },
                cursorBrush = SolidColor(colors.primary),
            ) { field ->
                if (title.text.isEmpty()) Text(stringResource(R.string.title), color = colors.onSurfaceVariant)
                field()
            }
            if (task.open) StarButton(task.starred) { app.edit { it.toggleStar(id) } }
        }
        Box(Modifier.padding(start = 34.dp)) { Description(description, task.description) }
        Checklist(app, task, Modifier.padding(start = 38.dp))
        Row(Modifier.padding(start = 10.dp, end = 4.dp, top = 6.dp), verticalAlignment = Alignment.Bottom) {
            FlowRow(Modifier.weight(1f), Arrangement.spacedBy(6.dp), Arrangement.spacedBy(6.dp)) {
                if (task.open) {
                    val start = task.startDate
                    Chip(R.drawable.ic_upcoming, stringResource(R.string.plan), if (task.someday) stringResource(R.string.someday) else start?.let { dayLabel(it, today) }) { home.sheet = Sheet.Day(listOf(id)) }
                    Chip(R.drawable.ic_flag, stringResource(R.string.due), task.dueDate?.let { dayLabel(it, today) }) { home.sheet = Sheet.Day(listOf(id), due = true) }
                    RepeatChip(task.repeat) { repeat -> app.edit { it.setRepeat(id, repeat) } }
                }
                PlaceChip(places.parentOf(task), places) { home.sheet = Sheet.Move(listOf(id)) }
            }
            IconButton({ home.sheet = Sheet.Delete(listOf(id)) }, Modifier.size(42.dp)) { Icon(painterResource(R.drawable.ic_delete), stringResource(R.string.delete), Modifier.size(22.dp), colors.onSurfaceVariant) }
        }
    }
}

/** Where a task is: an area, a project, or a heading in it. */
@Composable
fun PlaceChip(parent: Task?, places: Places, onClick: () -> Unit) {
    val text = parent?.let { if (it.kind == Kind.HEADING) listOfNotNull(places.parentOf(it)?.text, it.text).joinToString(" › ") else it.text }
    Chip(if (parent?.kind == Kind.AREA) R.drawable.ic_area else R.drawable.ic_project, stringResource(R.string.place), text, Modifier.widthIn(max = 260.dp), onClick = onClick)
}
