package io.github.meldgrove.todo

import java.time.DateTimeException
import java.time.LocalDate
import java.time.temporal.ChronoUnit

// Task logic, the same as tasks.js in the root of the repository: cleaning,
// changes, and sorting. Tested against test/sync-vectors.json.

const val MAX_TITLE = 1000
const val MAX_DESCRIPTION = 10000

/** start and due are local days "YYYY-MM-DD"; createdAt and doneAt are ms since 1970. */
data class Task(
    val id: String,
    val text: String,
    val description: String = "",
    val start: String? = null,
    val due: String? = null,
    val starred: Boolean = false,
    val createdAt: Long,
    val doneAt: Long? = null,
) {
    val open get() = doneAt == null
    val startDate: LocalDate? get() = start?.let(LocalDate::parse)
    val dueDate: LocalDate? get() = due?.let(LocalDate::parse)

    /** When it starts or is due, whichever is first. */
    val planned: LocalDate? get() = listOfNotNull(startDate, dueDate).minOrNull()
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
fun cleanTitle(text: String) = cut(lineBreaks.replace(text, " ").trim(::isJsSpace), MAX_TITLE)

fun cleanDescription(text: String) = cut(lineEndings.replace(text, "\n").trim(::isJsSpace), MAX_DESCRIPTION)

private val dayFormat = Regex("""\d{4}-\d{2}-\d{2}""")

fun isDay(text: String) = dayFormat.matches(text) && try {
    // tasks.js writes earlier years with fewer digits and so refuses them.
    LocalDate.parse(text).year >= 1000
} catch (_: DateTimeException) {
    false
}

val taskId = Regex("[A-Za-z0-9_-]{1,64}")

// ---- changes: each returns a new list, or the same when nothing changes -----

private fun List<Task>.change(id: String, change: (Task) -> Task): List<Task> {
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
    return listOf(draft.copy(id = id, text = text, description = cleanDescription(draft.description), createdAt = now)) + this
}

/** An empty title keeps the old one. */
fun List<Task>.edit(id: String, title: String? = null, description: String? = null) = change(id) { task ->
    task.copy(
        text = title?.let(::cleanTitle)?.ifEmpty { null } ?: task.text,
        description = description?.let(::cleanDescription) ?: task.description,
    )
}

fun List<Task>.setStart(id: String, start: LocalDate?) = change(id) { if (it.open) it.copy(start = start?.toString()) else it }

fun List<Task>.setDue(id: String, due: LocalDate?) = change(id) { if (it.open) it.copy(due = due?.toString()) else it }

fun List<Task>.toggleStar(id: String) = change(id) { if (it.open) it.copy(starred = !it.starred) else it }

fun List<Task>.setDone(id: String, done: Boolean, now: Long) = change(id) { if (done != it.open) it else it.copy(doneAt = if (done) now else null) }

fun List<Task>.remove(id: String) = if (any { it.id == id }) filter { it.id != id } else this

fun List<Task>.clearDone() = if (all { it.open }) this else filter { it.open }

// ---- lists ------------------------------------------------------------------

enum class Group(val key: String) {
    STARRED("starred"), OVERDUE("overdue"), TODAY("today"), TOMORROW("tomorrow"), UPCOMING("upcoming"), NONE("none")
}

/** By the day a task comes up, all that have by today alike, then by due date. */
private fun order(today: LocalDate) = compareBy<Task, LocalDate?>(nullsLast()) { it.planned?.coerceAtLeast(today) }
    .thenBy(nullsLast()) { it.dueDate }.thenBy { it.createdAt }.thenBy { it.id }

/** Open tasks: starred ones first, then by the day they come up. Without empty groups. */
fun List<Task>.openGroups(today: LocalDate): Map<Group, List<Task>> =
    filter { it.open }.sortedWith(order(today)).groupBy { task ->
        val day = task.planned
        when {
            task.starred -> Group.STARRED
            day == null -> Group.NONE
            task.dueDate?.let { it < today } == true -> Group.OVERDUE
            day <= today -> Group.TODAY
            ChronoUnit.DAYS.between(today, day) == 1L -> Group.TOMORROW
            else -> Group.UPCOMING
        }
    }.toSortedMap()

/** Open tasks that are starred, overdue, due today, or have started. */
fun List<Task>.focusGroups(today: LocalDate) = openGroups(today).filterKeys { it in focusGroups }

private val focusGroups = setOf(Group.STARRED, Group.OVERDUE, Group.TODAY)
