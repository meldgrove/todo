package io.github.meldgrove.todo

import androidx.compose.foundation.clickable
import androidx.compose.foundation.gestures.awaitEachGesture
import androidx.compose.foundation.gestures.awaitFirstDown
import androidx.compose.foundation.layout.ExperimentalLayoutApi
import androidx.compose.foundation.layout.WindowInsets
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.isImeVisible
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.focus.FocusRequester
import androidx.compose.ui.focus.focusRequester
import androidx.compose.ui.focus.onFocusChanged
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.SolidColor
import androidx.compose.ui.input.pointer.PointerEventPass
import androidx.compose.ui.input.pointer.pointerInput
import androidx.compose.ui.platform.LocalDensity
import androidx.compose.ui.platform.LocalFocusManager
import androidx.compose.ui.platform.LocalUriHandler
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.AnnotatedString
import androidx.compose.ui.text.LinkAnnotation
import androidx.compose.ui.text.ParagraphStyle
import androidx.compose.ui.text.SpanStyle
import androidx.compose.ui.text.TextLayoutResult
import androidx.compose.ui.text.TextLinkStyles
import androidx.compose.ui.text.TextRange
import androidx.compose.ui.text.buildAnnotatedString
import androidx.compose.ui.text.font.FontFamily
import androidx.compose.ui.text.font.FontStyle
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardCapitalization
import androidx.compose.ui.text.input.TextFieldValue
import androidx.compose.ui.text.rememberTextMeasurer
import androidx.compose.ui.text.style.TextDecoration
import androidx.compose.ui.text.style.TextIndent
import androidx.compose.ui.text.withLink
import androidx.compose.ui.text.withStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/** A task's description: its Markdown formatted, and as it was typed while it is edited. A tap edits it. */
@OptIn(ExperimentalLayoutApi::class)
@Composable
fun Description(draft: Draft, stored: String) {
    var editing by rememberSaveable { mutableStateOf(false) }
    if (!editing && draft.text.isNotEmpty()) {
        Formatted(draft.text) { line ->
            draft.cursor = draft.text.split('\n').take(line + 1).sumOf { it.length + 1 } - 1
            editing = true
        }
        return
    }
    val focus = remember { FocusRequester() }
    val manager = LocalFocusManager.current
    var focused by remember { mutableStateOf(false) }
    var typed by remember { mutableStateOf(TextFieldValue(draft.text, TextRange(draft.cursor.coerceIn(0, draft.text.length)))) }
    val style = MaterialTheme.typography.bodyMedium
    BasicTextField(
        // The text may have changed on another device.
        if (typed.text == draft.text) typed else TextFieldValue(draft.text, TextRange(typed.selection.end.coerceAtMost(draft.text.length))),
        {
            typed = it
            draft.type(it.text)
        },
        Modifier.fillMaxWidth().tabMovesOn().focusRequester(focus).onFocusChanged {
            if (it.isFocused) editing = true
            else if (focused) {
                draft.leave(stored)
                editing = false
            }
            focused = it.isFocused
        }.padding(horizontal = 16.dp, vertical = 8.dp),
        textStyle = style.copy(color = MaterialTheme.colorScheme.onSurface), cursorBrush = SolidColor(MaterialTheme.colorScheme.primary),
        keyboardOptions = KeyboardOptions(capitalization = KeyboardCapitalization.Sentences),
    ) { field ->
        if (draft.text.isEmpty()) Text(stringResource(R.string.description), color = MaterialTheme.colorScheme.onSurfaceVariant, style = style)
        field()
    }
    LaunchedEffect(Unit) { if (editing) focus.requestFocus() }
    // Closing the keyboard ends the editing.
    val keyboard = WindowInsets.isImeVisible
    var opened by remember { mutableStateOf(false) }
    LaunchedEffect(keyboard) {
        if (opened && !keyboard && focused) manager.clearFocus()
        opened = keyboard
    }
}

@Composable
private fun Formatted(text: String, onEdit: (line: Int) -> Unit) {
    val colors = MaterialTheme.colorScheme
    val type = MaterialTheme.typography
    val measurer = rememberTextMeasurer()
    val density = LocalDensity.current
    val browser = LocalUriHandler.current
    val lines = remember(text) { parseMarkdown(text) }
    // Where each line starts in what is shown.
    val starts = remember(lines) { mutableListOf<Int>() }

    fun AnnotatedString.Builder.spans(line: Line) = line.spans.forEach { (says, style) ->
        val look = SpanStyle(
            fontWeight = FontWeight.Bold.takeIf { style.bold }, fontStyle = FontStyle.Italic.takeIf { style.italic },
            textDecoration = TextDecoration.LineThrough.takeIf { style.strike }, fontFamily = FontFamily.Monospace.takeIf { style.code },
            background = if (style.code) colors.onSurface.copy(alpha = 0.08f) else Color.Unspecified,
        )
        if (style.link == null) withStyle(look) { append(says) }
        else withLink(
            LinkAnnotation.Url(style.link, TextLinkStyles(SpanStyle(colors.primary, textDecoration = TextDecoration.Underline))) {
                // No app for it, such as for mail.
                try { browser.openUri(style.link) } catch (_: IllegalArgumentException) {}
            },
        ) { withStyle(look) { append(says) } }
    }

    val shown = remember(lines, colors, type) {
        starts.clear()
        buildAnnotatedString {
            lines.forEach { line ->
                val marker = line.marker?.let { "$it " }.orEmpty()
                val indent = if (line.kind == LineKind.QUOTE) 16.sp else ((line.level ?: 0) * 20).takeIf { line.kind == LineKind.ITEM }?.sp ?: 0.sp
                val hang = if (marker.isEmpty()) 0f else with(density) { measurer.measure(marker, type.bodyMedium).size.width.toSp().value }
                starts += length
                withStyle(ParagraphStyle(textIndent = TextIndent(indent, (indent.value + hang).sp))) {
                    append(marker)
                    when (line.kind) {
                        LineKind.HEADING -> withStyle(SpanStyle(fontSize = (if (line.level == 1) type.titleLarge else type.titleMedium).fontSize, fontWeight = FontWeight.Bold)) { spans(line) }
                        LineKind.QUOTE -> withStyle(SpanStyle(colors.onSurfaceVariant, fontStyle = FontStyle.Italic)) { spans(line) }
                        LineKind.RULE -> withStyle(SpanStyle(colors.outline)) { append("────────") }
                        else -> spans(line)
                    }
                    // A paragraph needs a character to be one.
                    if (line.spans.isEmpty()) append(" ")
                }
            }
        }
    }
    // How far down it was touched; null for Enter on a keyboard, which edits the end.
    var touched by remember { mutableStateOf<Float?>(null) }
    var layout by remember { mutableStateOf<TextLayoutResult?>(null) }
    val label = stringResource(R.string.edit_description)
    Text(
        shown,
        Modifier.fillMaxWidth()
            .pointerInput(Unit) { awaitEachGesture { touched = awaitFirstDown(requireUnconsumed = false, PointerEventPass.Initial).position.y - 8.dp.toPx() } }
            .clickable(onClickLabel = label) {
                val y = touched
                touched = null
                // Not by the character: past the end of a line, that is the next one.
                val at = if (y == null) shown.length else layout?.let { it.getLineStart(it.getLineForVerticalPosition(y)) } ?: 0
                onEdit(lines.getOrNull(starts.indexOfLast { it <= at })?.line ?: 0)
            }
            .padding(horizontal = 16.dp, vertical = 8.dp),
        style = type.bodyMedium, onTextLayout = { layout = it },
    )
}
