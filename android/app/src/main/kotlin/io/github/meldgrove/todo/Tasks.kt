package io.github.meldgrove.todo

import java.io.Serializable
import java.text.Normalizer
import java.time.DateTimeException
import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId
import java.time.temporal.ChronoUnit
import java.util.Locale

// Task logic, the same as tasks.js in the root of the repository: cleaning,
// changes, and sorting. Tested against test/sync-vectors.json.

const val MAX_TITLE = 1000
const val MAX_DESCRIPTION = 10000

// With these, a task stays well below what the hub takes.
const val MAX_ITEM = 200
const val MAX_ITEMS = 100

/** Items that sync knows of one task, with the removed ones. */
const val MAX_KNOWN_ITEMS = 400

/** A start date without a day: not now, but not forgotten. */
const val SOMEDAY = "someday"

/** A task has none. Areas, projects, and headings are stored next to the tasks in them: see Places.kt. */
enum class Kind(val key: String) { AREA("area"), PROJECT("project"), HEADING("heading") }

/** due is a local day "YYYY-MM-DD", start too or SOMEDAY; repeat as Repeat reads it; createdAt and doneAt are ms since 1970. */
data class Task(
    val id: String,
    val text: String,
    val description: String = "",
    /** Items by id, each one text: see parseItem. */
    val checklist: Map<String, String> = emptyMap(),
    val start: String? = null,
    val due: String? = null,
    val repeat: String? = null,
    val starred: Boolean = false,
    val createdAt: Long,
    val doneAt: Long? = null,
    val kind: Kind? = null,
    /** The id of the area, project, or heading it is in. */
    val parent: String? = null,
    /** Its place in a list and in Focus, null until somebody moves it: see orderKey. */
    val order: String? = null,
    val focusOrder: String? = null,
) : Serializable {
    val open get() = doneAt == null
    val startDate: LocalDate? get() = start?.takeIf { it != SOMEDAY }?.let(LocalDate::parse)
    val dueDate: LocalDate? get() = due?.let(LocalDate::parse)

    /** When it starts or is due, whichever is first. */
    val planned: LocalDate? get() = listOfNotNull(startDate, dueDate).minOrNull()

    /** When one device chose Someday and another a star or a due date, those count. */
    val someday get() = start == SOMEDAY && due == null && !starred
}

// What JavaScript's trim() takes away; Kotlin's differs.
private fun isJsSpace(c: Char) = c in '\t'..'\r' || c == ' ' || c == '\u00a0' || c == '\u1680' || c in '\u2000'..'\u200a' ||
    c == '\u2028' || c == '\u2029' || c == '\u202f' || c == '\u205f' || c == '\u3000' || c == '\ufeff'

private fun cut(text: String, max: Int): String {
    if (text.length <= max) return text
    val end = if (text[max - 1].isHighSurrogate()) max - 1 else max
    return text.substring(0, end).trimEnd(::isJsSpace)
}

private val lineBreaks = Regex("[\r\n\t]+")
private val lineEndings = Regex("\r\n?")

/** One line. */
fun cleanTitle(text: String) = cleanLine(text, MAX_TITLE)

fun cleanItem(text: String) = cleanLine(text, MAX_ITEM)

private fun cleanLine(text: String, max: Int) = cut(lineBreaks.replace(text, " ").trim(::isJsSpace), max)

fun cleanDescription(text: String) = cut(lineEndings.replace(text, "\n").trim(::isJsSpace), MAX_DESCRIPTION)

private val dayFormat = Regex("""\d{4}-\d{2}-\d{2}""")

fun isDay(text: String) = dayFormat.matches(text) && try {
    // tasks.js writes earlier years with fewer digits and so refuses them.
    LocalDate.parse(text).year >= 1000
} catch (_: DateTimeException) {
    false
}

fun isStart(text: String) = text == SOMEDAY || isDay(text)

val taskId = Regex("[A-Za-z0-9_-]{1,64}")

/** Letters and digits that compare as text. Never ends in 0: nothing would fit before it. */
private val orderFormat = Regex("[0-9a-z]{0,199}[1-9a-z]")

fun isOrder(text: String) = orderFormat.matches(text)

// ---- repeating ----------------------------------------------------------------

private val repeatFormat = Regex("""([1-9]\d{0,2})([dwmy])(\+|@(?:29|30|31))?""")

fun isRepeat(text: String) = Repeat.parse(text) != null

/**
 * "2w" every 2 weeks, "2w+" 2 weeks after it was done, "1m@31" every month on the 31st, though its date is on an earlier day because
 * this month is shorter. unit: d, w, m, y for days to years.
 */
data class Repeat(val every: Int, val unit: Char, val afterDone: Boolean = false, val day: Int? = null) {
    override fun toString() = "$every$unit" + (if (afterDone) "+" else "") + (day?.let { "@$it" } ?: "")

    companion object {
        fun parse(text: String): Repeat? {
            val (every, unit, end) = repeatFormat.matchEntire(text)?.destructured ?: return null
            if (end.startsWith("@") && unit in "dw") return null
            return Repeat(every.toInt(), unit[0], end == "+", end.removePrefix("@").toIntOrNull())
        }
    }
}

/** A new date sets its own day of the month. */
internal fun withoutDay(repeat: String?) = repeat?.substringBefore('@')

private fun monthsLater(date: LocalDate, months: Long, day: Int): LocalDate =
    YearMonth.from(date).plusMonths(months).let { it.atDay(minOf(day, it.lengthOfMonth())) }

/** The first day after today on the schedule that has a turn on base. */
private fun nextTurn(base: LocalDate, every: Int, unit: Char, day: Int, today: LocalDate): LocalDate {
    if (unit in "dw") {
        val days = if (unit == 'w') 7L * every else every.toLong()
        return base.plusDays(days * maxOf(1, Math.floorDiv(ChronoUnit.DAYS.between(base, today), days) + 1))
    }
    val months = if (unit == 'y') 12L * every else every.toLong()
    var turn = maxOf(1, Math.floorDiv(ChronoUnit.MONTHS.between(YearMonth.from(base), YearMonth.from(today)), months))
    while (monthsLater(base, months * turn, day) <= today) turn++
    return monthsLater(base, months * turn, day)
}

/**
 * The task that follows a repeating one when it is done, or null: nextTask in tasks.js. It depends only on that task, so every device
 * makes the same one.
 */
fun nextTask(task: Task, id: String): Task? {
    val repeat = task.repeat?.let(Repeat::parse) ?: return null
    if (task.doneAt == null || id.length > 64) return null
    val today = Instant.ofEpochMilli(task.doneAt).atZone(ZoneId.systemDefault()).toLocalDate()
    val base = task.dueDate ?: task.startDate ?: today
    val day = repeat.day ?: base.dayOfMonth
    val every = repeat.every.toLong()
    val date = if (!repeat.afterDone) nextTurn(base, repeat.every, repeat.unit, day, today) else when (repeat.unit) {
        'd' -> today.plusDays(every)
        'w' -> today.plusWeeks(every)
        'm' -> today.plusMonths(every)
        else -> today.plusYears(every)
    }
    val early = task.dueDate?.let { due -> task.startDate?.let { date.minusDays(ChronoUnit.DAYS.between(it, due)) } }
    if (listOfNotNull(date, early).any { it.year !in 1000..9999 }) return null
    val short = !repeat.afterDone && repeat.unit in "my" && date.dayOfMonth != day
    return Task(
        id, task.text, task.description, task.checklist.mapValues { "-" + it.value.drop(1) },
        start = (if (task.due != null) early else date)?.toString(), due = if (task.due != null) date.toString() else null,
        repeat = repeat.copy(day = if (short) day else null).toString(), createdAt = task.doneAt,
        parent = task.parent, order = task.order,
    )
}

private val nextFormat = Regex("(.*)-r([0-9]+)")

/** The id of the task after this one: "t1", "t1-r2", "t1-r3". Deleted ones are skipped, since they would be deleted again. */
fun nextId(id: String, deleted: Set<String>): String {
    val (root, number) = nextFormat.matchEntire(id)?.destructured?.let { (root, number) -> root to number.toLong() } ?: (id to 1L)
    return generateSequence(number + 1) { it + 1 }.map { "$root-r$it" }.first { it !in deleted }
}

/** Whether a new task with this id follows a repeating one. */
fun isNext(id: String) = nextFormat.matches(id)

// ---- checklist ----------------------------------------------------------------

private const val ITEM_GAP = 1024L
private val itemFormat = Regex("""([x-])([1-9]\d{0,14}) ([\s\S]+)""")
val itemId = Regex("[a-z0-9]{1,16}")

/** order: its place among the items; items with the same go by id. Stored as "x2048 Buy milk", "-" in place of "x" while it is open. */
data class Item(val id: String, val done: Boolean, val order: Long, val text: String) {
    fun stored() = (if (done) "x" else "-") + order + " " + text
}

fun parseItem(id: String, stored: String): Item? {
    val (mark, order, text) = itemFormat.matchEntire(stored)?.destructured ?: return null
    return Item(id, mark == "x", order.toLong(), text).takeIf { cleanItem(text) == text }
}

val Task.items get() = checklist.mapNotNull { (id, stored) -> parseItem(id, stored) }.sortedWith(compareBy({ it.order }, { it.id }))

/** "2/5", or null without a checklist. */
val Task.progress get() = items.takeIf { it.isNotEmpty() }?.let { all -> "${all.count { it.done }}/${all.size}" }

private fun List<Task>.changeItems(id: String, change: (List<Item>) -> List<Item>) = change(id) { task ->
    task.copy(checklist = change(task.items).associate { it.id to it.stored() })
}

private val itemLine = Regex("""\s*(?:[-*+]\s+)?(?:\[([ xX])]\s+)?([\s\S]*)""")
private val anyLineBreaks = Regex("[\r\n]+")

/**
 * Adds each line of the text as an item at the end, without the marks of a Markdown list. random: from 0 to below 1.
 * removed: ids of removed items that sync still knows. Past MAX_KNOWN_ITEMS, those are used again, from a random one on: two devices
 * then hardly ever take the same.
 */
fun List<Task>.addItems(id: String, text: String, now: Long, random: Double, removed: List<String> = emptyList()) = changeItems(id) { items ->
    val all = items.toMutableList()
    var order = items.lastOrNull()?.order ?: 0
    var known = items.size + removed.size
    text.split(anyLineBreaks).forEachIndexed { n, line ->
        val (mark, rest) = itemLine.matchEntire(line)!!.destructured
        val says = cleanItem(rest)
        if (says.isEmpty() || all.size >= MAX_ITEMS) return@forEachIndexed
        val next = if (known < MAX_KNOWN_ITEMS || removed.isEmpty()) now.toString(36) + (random * 36 * 36 * 36 * 36).toInt().toString(36) + n.toString(36)
        else removed[((random * removed.size).toInt() + n) % removed.size]
        if (all.any { it.id == next }) return@forEachIndexed
        order += ITEM_GAP
        known++
        all += Item(next, mark.lowercase() == "x", order, says)
    }
    all
}

/** An emptied item is removed. */
fun List<Task>.editItem(id: String, item: String, text: String) = changeItems(id) { items ->
    val says = cleanItem(text)
    items.mapNotNull { if (it.id != item) it else if (says.isEmpty()) null else it.copy(text = says) }
}

fun List<Task>.tickItem(id: String, item: String, done: Boolean) = changeItems(id) { items -> items.map { if (it.id == item) it.copy(done = done) else it } }

/** Moves an item to this place in the list. Only its own place changes, unless there is no number left between its neighbours. */
fun List<Task>.moveItem(id: String, item: String, index: Int) = changeItems(id) { items ->
    val from = items.indexOfFirst { it.id == item }
    if (from < 0) return@changeItems items
    val others = items - items[from]
    val to = index.coerceIn(0, others.size)
    if (to == from) return@changeItems items
    val before = others.getOrNull(to - 1)?.order ?: 0
    val place = others.getOrNull(to)?.let { (before + it.order) / 2 } ?: (before + ITEM_GAP)
    val all = others.toMutableList().also { it.add(to, items[from].copy(order = place)) }
    if (place > before) all else all.mapIndexed { n, it -> it.copy(order = (n + 1) * ITEM_GAP) }
}

// ---- changes: each returns a new list, or the same when nothing changes -----

internal fun List<Task>.change(id: String, change: (Task) -> Task): List<Task> {
    val at = indexOfFirst { it.id == id }
    if (at < 0) return this
    val new = change(this[at])
    return if (new == this[at]) this else toMutableList().also { it[at] = new }
}

/** The draft's id and time are not used. */
fun List<Task>.add(draft: Task, now: Long, random: Int): List<Task> {
    val text = cleanTitle(draft.text)
    if (text.isEmpty()) return this
    val id = "t" + now.toString(36) + random.mod(36 * 36 * 36 * 36).toString(36)
    val start = draft.start.takeIf { it != SOMEDAY || draft.someday }
    return listOf(draft.copy(id = id, text = text, description = cleanDescription(draft.description), checklist = emptyMap(), start = start, createdAt = now, order = null, focusOrder = null)) + this
}

/** An empty title keeps the old one. */
fun List<Task>.edit(id: String, title: String? = null, description: String? = null) = change(id) { task ->
    task.copy(
        text = title?.let(::cleanTitle)?.ifEmpty { null } ?: task.text,
        description = description?.let(::cleanDescription) ?: task.description,
    )
}

// A star or a due date brings a task back from Someday, and Someday takes both away. A new day takes a task's place in Focus away: it may
// come back much later.

/** start: a day, SOMEDAY, or null. */
fun Task.withStart(start: String?) = if (start == SOMEDAY) copy(start = SOMEDAY, due = null, repeat = withoutDay(repeat), starred = false, focusOrder = null)
    else copy(start = start, repeat = if (due == null) withoutDay(repeat) else repeat, focusOrder = null)

fun Task.withDue(due: LocalDate?) =
    copy(due = due?.toString(), start = start.takeIf { due == null || it != SOMEDAY }, repeat = withoutDay(repeat), focusOrder = null)

fun Task.withStar(starred: Boolean) = if (!starred) copy(starred = false) else copy(starred = true, start = start.takeIf { it != SOMEDAY })

fun List<Task>.setStart(id: String, start: String?) = change(id) { if (it.open) it.withStart(start) else it }

fun List<Task>.setDue(id: String, due: LocalDate?) = change(id) { if (it.open) it.withDue(due) else it }

fun List<Task>.setRepeat(id: String, repeat: Repeat?) = change(id) { if (it.open) it.copy(repeat = repeat?.toString()) else it }

fun List<Task>.toggleStar(id: String) = change(id) { if (it.open) it.withStar(!it.starred) else it }

/**
 * Finishing a repeating task adds the next one, and opening it again takes that one away unless it was changed since.
 * deleted: ids that sync has seen deleted.
 */
fun List<Task>.setDone(id: String, done: Boolean, now: Long, deleted: Set<String> = emptySet()): List<Task> {
    val task = find { it.id == id }?.takeIf { it.open == done } ?: return this
    val after = change(id) { it.copy(doneAt = if (done) now else null) }
    val next = nextTask(if (done) task.copy(doneAt = now) else task, nextId(id, deleted)) ?: return after
    val there = find { it.id == next.id }
    return if (done) if (there == null) listOf(next) + after else after
    // Finished on two devices, createdAt is from the one that was first.
    else if (there?.copy(createdAt = next.createdAt) == next) after.filter { it.id != next.id } else after
}

// ---- lists ------------------------------------------------------------------

enum class Group(val key: String) {
    STARRED("starred"), OVERDUE("overdue"), TODAY("today"), TOMORROW("tomorrow"), UPCOMING("upcoming"), NONE("none"), SOMEDAY("someday")
}

/** By the day a task comes up, all that have by today alike, then by due date. */
internal fun byDay(today: LocalDate) = compareBy<Task, LocalDate?>(nullsLast()) { it.planned?.coerceAtLeast(today) }
    .thenBy(nullsLast()) { it.dueDate }.thenBy { it.createdAt }.thenBy { it.id }

/** Open tasks: starred ones first, then by the day they come up. Without empty groups. */
fun List<Task>.openGroups(today: LocalDate): Map<Group, List<Task>> =
    filter { it.open && it.kind == null }.sortedWith(byDay(today)).groupBy { task ->
        val day = task.planned
        when {
            task.starred -> Group.STARRED
            task.someday -> Group.SOMEDAY
            day == null -> Group.NONE
            task.dueDate?.let { it < today } == true -> Group.OVERDUE
            day <= today -> Group.TODAY
            ChronoUnit.DAYS.between(today, day) == 1L -> Group.TOMORROW
            else -> Group.UPCOMING
        }
    }.toSortedMap()

/** Done tasks and projects, the last one first. A project comes before the tasks that were finished with it. */
fun List<Task>.done() = filter { !it.open && (it.kind == null || it.kind == Kind.PROJECT) }.sortedWith(compareByDescending<Task> { it.doneAt }.thenByDescending { it.kind == Kind.PROJECT })

private val accents = Regex("[\\u0300-\\u036f]")
private val gaps = Regex("[ \\t\\r\\n\\u00a0]+")

/** Upper and lower case, accents, and "ß" for "ss" make no difference. */
private fun fold(text: String) = accents.replace(Normalizer.normalize(text.lowercase(Locale.ROOT), Normalizer.Form.NFD), "").replace("ß", "ss")

private fun searchWords(query: String) = fold(query).split(gaps).filter { it.isNotEmpty() }
private val Task.searchLines get() = description.split('\n') + items.map { it.text }

/** Whether all words of the query are in the title, also as a part of a word. */
fun Task.matches(query: String) = fold(text).let { title -> searchWords(query).all { it in title } }

class Found(val places: List<Task>, val open: List<Task>, val done: List<Task>)

/**
 * Tasks with every word of the query, also as a part of a word, in the title, the description, or the checklist. Open ones in the order of
 * To do, then done ones; in both, those with all words in the title come first. places: the areas and projects with all the words in their
 * name.
 */
fun List<Task>.search(query: String, today: LocalDate): Found {
    val words = searchWords(query)
    if (words.isEmpty()) return Found(emptyList(), emptyList(), emptyList())
    fun pick(tasks: List<Task>): List<Task> {
        val (first, others) = tasks.partition { it.matches(query) }
        return first + others.filter { task -> fold(task.text + "\n" + task.searchLines.joinToString("\n")).let { all -> words.all { it in all } } }
    }
    return Found(filter { it.open && (it.kind == Kind.AREA || it.kind == Kind.PROJECT) && it.matches(query) }, pick(openGroups(today).values.flatten()), pick(done()))
}

/** The line of the description or the checklist with the first word that the title does not have, or "". A long one starts shortly before it. */
fun Task.searchExcerpt(query: String): String {
    val title = fold(text)
    val word = searchWords(query).find { it !in title } ?: return ""
    val line = searchLines.find { word in fold(it) } ?: return ""
    // The word may be in the marks, such as in the address of a link.
    val says = plainLine(line).takeIf { word in fold(it) } ?: line
    val at = fold(says).indexOf(word)
    val start = if (at > 40) says.lastIndexOf(' ', at - 20) else -1
    return (if (start > 0) "…" + says.substring(start + 1) else says).trim(::isJsSpace)
}
