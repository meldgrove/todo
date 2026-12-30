package io.github.meldgrove.todo

// Markdown in descriptions: the rules of markdown.js, tested against the same vectors.

private const val MAX_LEVEL = 6
private val fenceLine = Regex("""[ \t]*(```+|~~~+)([^`]*)""")
private val blank = Regex("""[ \t]*""")
private val headingLine = Regex("""(#{1,6})[ \t]+([^\n]*)""")
private val ruleLine = Regex("""[ \t]*(?:-[ \t]*){3,}|[ \t]*(?:\*[ \t]*){3,}|[ \t]*(?:_[ \t]*){3,}""")
private val itemLine = Regex("""([ \t]*)([-*+]|[0-9]{1,9}[.)])[ \t]+(?:\[([ xX])][ \t]+)?([^\n]*)""")
private val quoteLine = Regex("""[ \t]*>[ \t]?([^\n]*)""")
private val imagePart = Regex("""!\[[^\[\]]*]\([^() \t\u00A0]+(?:\([^() \t\u00A0]*\)[^() \t\u00A0]*)*\)""")
private val linkPart = Regex("""\[([^\[\]]+)]\(([^() \t\u00A0]+(?:\([^() \t\u00A0]*\)[^() \t\u00A0]*)*)\)""")
private val addressPart = Regex("""https?://[^ \t\u00A0<>]+""", RegexOption.IGNORE_CASE)
private val onlyScheme = Regex("""https?://""", RegexOption.IGNORE_CASE)
private val safe = Regex("""(?:https?://|mailto:)[^ \t\u00A0]+""", RegexOption.IGNORE_CASE)

enum class LineKind { TEXT, HEADING, ITEM, QUOTE, CODE, RULE }

/** line: its number in the text, from 0. level: 1 to 6 for a heading, from 0 for an item. marker: what stands before an item. */
data class Line(val kind: LineKind, val line: Int, val spans: List<Span>, val level: Int? = null, val marker: String? = null)

data class Style(val bold: Boolean = false, val italic: Boolean = false, val strike: Boolean = false, val code: Boolean = false, val link: String? = null)

data class Span(val text: String, val style: Style = Style())

/** The fences around code are left out. */
fun parseMarkdown(text: String): List<Line> {
    val out = mutableListOf<Line>()
    var fence = ""
    text.split('\n').forEachIndexed { n, line ->
        val mark = fenceLine.matchEntire(line)?.groupValues
        if (fence.isNotEmpty()) {
            if (mark != null && mark[1][0] == fence[0] && mark[1].length >= fence.length && blank.matches(mark[2])) fence = ""
            else out += Line(LineKind.CODE, n, if (line.isEmpty()) emptyList() else listOf(Span(line, Style(code = true))))
            return@forEachIndexed
        }
        if (mark != null) {
            fence = mark[1]
            return@forEachIndexed
        }
        headingLine.matchEntire(line)?.groupValues?.let { (_, marks, title) ->
            out += Line(LineKind.HEADING, n, inline(headingText(title)), level = marks.length)
            return@forEachIndexed
        }
        if (ruleLine.matches(line)) {
            out += Line(LineKind.RULE, n, emptyList())
            return@forEachIndexed
        }
        itemLine.matchEntire(line)?.let { m ->
            val (indent, marker, _, says) = m.destructured
            val box = m.groups[3]?.value
            out += Line(
                LineKind.ITEM, n, inline(says), level = minOf(indent.replace("\t", "    ").length / 2, MAX_LEVEL),
                marker = if (box == null) marker.takeIf { it.length > 1 } ?: "•" else if (box == " ") "☐" else "☑",
            )
            return@forEachIndexed
        }
        val quote = quoteLine.matchEntire(line)
        out += if (quote != null) Line(LineKind.QUOTE, n, inline(quote.groupValues[1])) else Line(LineKind.TEXT, n, inline(line))
    }
    return out
}

/** One line without its marks, or as it is when nothing is left. */
fun plainLine(line: String) = parseMarkdown(line).firstOrNull()?.spans.orEmpty().joinToString("") { it.text }.ifEmpty { line }

/** Without the marks that may close a heading: "Title ##". */
private fun headingText(text: String): String {
    val whole = text.trimEnd(' ', '\t')
    val open = whole.trimEnd('#')
    return if (open.isEmpty() || open.last() == ' ' || open.last() == '\t') open.trimEnd(' ', '\t') else whole
}

private fun inline(text: String) = mutableListOf<Span>().also { walk(text, Style(), it) }

private fun MutableList<Span>.put(text: String, style: Style) {
    if (text.isEmpty()) return
    val last = lastOrNull()
    if (last?.style == style) this[lastIndex] = Span(last.text + text, style) else add(Span(text, style))
}

private fun isWord(c: Char) = c in '0'..'9' || c in 'A'..'Z' || c in 'a'..'z' || c in '\u00C0'..'\u1FFF' || c >= '\u2C00'
private fun isSpace(c: Char?) = c == null || c == ' ' || c == '\t' || c == '\u00A0'
private fun isMark(c: Char) = c in '!'..'/' || c in ':'..'@' || c in '['..'`' || c in '{'..'~'

private fun walk(text: String, style: Style, spans: MutableList<Span>) {
    var i = 0
    // Where the search for the end of a mark found none: later ones have none either.
    val none = mutableSetOf<String>()
    while (i < text.length) {
        val c = text[i]
        if (c == '\\' && i + 1 < text.length && isMark(text[i + 1])) {
            spans.put(text.substring(i + 1, i + 2), style)
            i += 2
            continue
        }
        if (c == '`') {
            val ticks = text.runAt(i)
            val end = if ("`$ticks" in none) -1 else text.codeEnd(i + ticks, ticks)
            if (end < 0) {
                none += "`$ticks"
                spans.put(text.substring(i, i + ticks), style)
                i += ticks
            } else {
                spans.put(text.substring(i + ticks, end), style.copy(code = true))
                i = end + ticks
            }
            continue
        }
        if (c == '!' && text.getOrNull(i + 1) == '[') {
            val image = imagePart.matchAt(text.substring(i, minOf(i + 2500, text.length)), 0)
            if (image != null) {
                spans.put(image.value, style)
                i += image.value.length
                continue
            }
        }
        if (style.link == null && c == '[') {
            val link = linkPart.matchAt(text.substring(i, minOf(i + 2500, text.length)), 0)
            if (link != null && safe.matches(link.groupValues[2])) {
                walk(link.groupValues[1], style.copy(link = link.groupValues[2]), spans)
                i += link.value.length
                continue
            }
        }
        if (style.link == null && (c == 'h' || c == 'H') && !(i > 0 && isWord(text[i - 1]))) {
            val address = addressPart.matchAt(text.substring(i, minOf(i + 2500, text.length)), 0)?.value?.let(::trimAddress)
            if (address != null) {
                spans.put(address, if (onlyScheme.matches(address)) style else style.copy(link = address))
                i += address.length
                continue
            }
        }
        if (c == '*' || c == '_' || c == '~') {
            val length = text.runAt(i)
            // Three marks are both: bold outside, italic inside.
            val size = if (length == 1) 1 else 2
            val styled = when {
                length > 3 -> null
                c == '~' -> style.copy(strike = true).takeIf { length == 2 && !style.strike }
                size == 1 -> style.copy(italic = true).takeIf { !style.italic }
                else -> style.copy(bold = true).takeIf { !style.bold }
            }?.takeIf { text.opens(i, length) }
            val close = if (styled == null || "$c$size" in none) -1 else text.markEnd(i + size, c, size)
            if (close < 0) {
                if (styled != null) none += "$c$size"
                spans.put(text.substring(i, i + length), style)
                i += length
            } else {
                walk(text.substring(i + size, close), styled!!, spans)
                i = close + size
            }
            continue
        }
        spans.put(c.toString(), style)
        i++
    }
}

private fun String.runAt(i: Int): Int {
    var end = i + 1
    while (end < length && this[end] == this[i]) end++
    return end - i
}

private fun String.codeEnd(from: Int, ticks: Int): Int {
    var i = from
    while (i < length) {
        val run = if (this[i] == '`') runAt(i) else 0
        if (run == ticks) return i
        i += maxOf(run, 1)
    }
    return -1
}

/** "_" inside a word is part of it: snake_case. */
private fun String.opens(i: Int, run: Int) = !isSpace(getOrNull(i + run)) && !(this[i] == '_' && i > 0 && isWord(this[i - 1]))

/** Where the mark that ends this one starts, or -1. Marks in code and after a backslash don't count. */
private fun String.markEnd(start: Int, mark: Char, size: Int): Int {
    var i = start
    while (i < length) {
        when (this[i]) {
            '\\' -> i += 2
            '`' -> {
                val ticks = runAt(i)
                val end = codeEnd(i + ticks, ticks)
                i = if (end < 0) i + ticks else end + ticks
            }
            mark -> {
                val run = runAt(i)
                val fits = if (size == 1) run % 2 == 1 else run == 2 || run == 3
                if (fits && i > start && !isSpace(this[i - 1]) && !(mark == '_' && getOrNull(i + run)?.let(::isWord) == true)) return i + run - size
                i += run
            }
            else -> i++
        }
    }
    return -1
}

/** Without what belongs to the sentence around it: "(see https://x.org)." */
private fun trimAddress(address: String): String {
    var end = address
    while (end.last() in ".,;:!?'\"*_~`]" || end.last() == ')' && end.count { it == ')' } > end.count { it == '(' }) end = end.dropLast(1)
    return end
}
