package io.github.meldgrove.todo

import java.time.Instant
import java.time.LocalDate
import java.time.YearMonth
import java.time.ZoneId

// Where tasks are: areas, projects, and headings, the lists of the sidebar,
// the order made by hand, and planning. The same as places.js in the root of
// the repository, which has the rules. Tested against test/sync-vectors.json.

/** The lists that are always there. An area or a project is a list too, by its id. */
enum class View(val key: String) {
    INBOX("inbox"), FOCUS("focus"), UPCOMING("upcoming"), ANYTIME("anytime"), SOMEDAY("someday"), DONE("done");

    companion object {
        fun of(key: String) = entries.find { it.key == key }
    }
}

/** An area or a project in the sidebar. */
data class SidebarPlace(val task: Task, val inArea: Boolean)
data class Progress(val done: Int, val total: Int)

/** A part of a list. key: a list, a day, a month like "2027-03", or the id of an area, a project, or a heading. */
data class Section(val key: String, val tasks: List<Task>, val day: LocalDate? = null, val month: YearMonth? = null, val place: String? = null)

const val PROJECTS = "projects"

// ---- order --------------------------------------------------------------------

private const val DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"

/** The place of a task nobody has moved: by when it was made, so new ones come last. The "i" leaves room on both sides. */
fun timeKey(ms: Long) = ms.coerceAtLeast(0).toString(36).padStart(9, '0') + "i"

val Task.orderKey get() = order ?: timeKey(createdAt)

private val byOrder = compareBy<Task>({ it.orderKey }, { it.id })

/** A text between a and b. a: "" for the start; b: null for the end. */
fun between(a: String, b: String?): String {
    val end = b?.takeIf { a < it }
    if (end != null) {
        val same = end.indices.takeWhile { (a.getOrNull(it) ?: '0') == end[it] }.size
        if (same > 0) return end.substring(0, same) + between(a.drop(same), end.substring(same))
    }
    val low = a.firstOrNull()?.let(DIGITS::indexOf) ?: 0
    val high = end?.let { DIGITS.indexOf(it[0]) } ?: 36
    return when {
        high - low > 1 -> DIGITS[(low + high) / 2].toString()
        end != null && end.length > 1 -> end.substring(0, 1)
        else -> DIGITS[low] + between(a.drop(1), null)
    }
}

/** The key for a place between two neighbours, either null at an end. At the end it is the time, so tasks made later still come after it. */
private fun keyBetween(before: Task?, after: Task?, now: Long): String {
    val low = before?.orderKey ?: ""
    if (after != null) return between(low, after.orderKey)
    return timeKey(now).takeIf { it > low } ?: between(low, null)
}

// ---- areas, projects, headings, and lists -------------------------------------

/** What is in what in these tasks, and the lists. */
class Places(val tasks: List<Task>) {
    private val ids = tasks.associateBy { it.id }
    private val inPlace by lazy { tasks.filter { it.kind == null }.groupBy { placeOf(it)?.id } }

    operator fun get(id: String?) = ids[id]

    /** What a task or container is in, or null, also when that is gone or of the wrong kind. */
    fun parentOf(task: Task): Task? {
        val parent = ids[task.parent] ?: return null
        val fits = when (task.kind) {
            null -> parent.kind != null
            Kind.PROJECT -> parent.kind == Kind.AREA
            Kind.HEADING -> parent.kind == Kind.PROJECT
            Kind.AREA -> false
        }
        return parent.takeIf { fits }
    }

    /** The area or project a task is in, past its heading, or null. */
    fun placeOf(task: Task): Task? = parentOf(task)?.let { if (it.kind == Kind.HEADING) parentOf(it) else it }

    private fun ofKind(kind: Kind) = tasks.filter { it.kind == kind && it.open }.sortedWith(byOrder)

    /** The areas and open projects: first the projects without an area, then each area with its projects. */
    val sidebar: List<SidebarPlace> by lazy {
        val projects = ofKind(Kind.PROJECT).groupBy { parentOf(it)?.id }
        projects[null].orEmpty().map { SidebarPlace(it, false) } +
            ofKind(Kind.AREA).flatMap { area -> listOf(SidebarPlace(area, false)) + projects[area.id].orEmpty().map { SidebarPlace(it, true) } }
    }

    /** The open headings of a project. */
    fun headings(project: String) = ofKind(Kind.HEADING).filter { parentOf(it)?.id == project }

    /** Of the tasks in a project. */
    fun progress(id: String) = inPlace[id].orEmpty().let { all -> Progress(all.count { !it.open }, all.size) }

    /** Open tasks in a project, also under its headings. */
    fun openIn(id: String) = progress(id).let { it.total - it.done }

    /** The list a task is in, or null for areas, headings, and open projects. */
    fun viewOf(task: Task, today: LocalDate): View? {
        if (!task.open) return if (task.kind == null || task.kind == Kind.PROJECT) View.DONE else null
        return when {
            task.kind != null -> null
            task.inFocus(today) -> View.FOCUS
            task.someday -> View.SOMEDAY
            task.planned != null -> View.UPCOMING
            placeOf(task) != null -> View.ANYTIME
            else -> View.INBOX
        }
    }

    /** How many tasks are in each list and, by id, how many open ones in each area and project. Without those that are empty. */
    fun counts(today: LocalDate): Map<String, Int> =
        tasks.mapNotNull { viewOf(it, today)?.key }.groupingBy { it }.eachCount() +
            inPlace.mapNotNull { (id, tasks) -> id?.let { it to tasks.count { task -> task.open } } }.filter { it.second > 0 }

    /** The parts of a list: one of View by its key, or an area or project by its id. Only Upcoming and headings have empty ones. */
    fun sections(view: String, today: LocalDate): List<Section> {
        fun one(tasks: List<Task>) = if (tasks.isEmpty()) emptyList() else listOf(Section(view, tasks))
        val of = View.of(view)
        fun inView() = tasks.filter { viewOf(it, today) == of }
        return when (of) {
            View.DONE -> tasks.done().groupBy { Instant.ofEpochMilli(it.doneAt!!).atZone(ZoneId.systemDefault()).toLocalDate() }.map { (day, tasks) -> Section(day.toString(), tasks, day) }
            View.FOCUS -> one(inView().sortedWith(inFocusOrder(today)))
            View.INBOX, View.SOMEDAY -> one(inView().sortedWith(byOrder))
            View.UPCOMING -> upcoming(inView().sortedWith(byDay(today)), today)
            View.ANYTIME -> anytime(inView())
            null -> {
                val place = ids[view] ?: return emptyList()
                val inside = tasks.filter { it.open && parentOf(it) == place }.sortedWith(byOrder)
                val own = one(inside.filter { it.kind == null })
                when (place.kind) {
                    Kind.AREA -> inside.filter { it.kind == Kind.PROJECT }.let { if (it.isEmpty()) emptyList() else listOf(Section(PROJECTS, it)) } + own
                    null -> emptyList()
                    else -> own + inside.filter { it.kind == Kind.HEADING }
                        .map { heading -> Section(heading.id, tasks.filter { it.open && it.kind == null && parentOf(it) == heading }.sortedWith(byOrder), place = heading.id) }
                }
            }
        }
    }

    /** Whether a list is in an order made by hand. */
    fun ordered(list: String) = when (View.of(list)) {
        View.INBOX, View.FOCUS, View.SOMEDAY -> true
        null -> list == SIDEBAR || ids[list]?.let { it.open && (it.kind == Kind.AREA || it.kind == Kind.PROJECT) } == true
        else -> false
    }

    /** The next seven days, also empty ones, then the months. */
    private fun upcoming(tasks: List<Task>, today: LocalDate): List<Section> {
        val byDay = tasks.groupBy { it.planned!! }
        val week = (1L..7L).map { today.plusDays(it) }
        return week.map { Section(it.toString(), byDay[it].orEmpty(), it) } +
            tasks.filter { it.planned!! > week.last() }.groupBy { YearMonth.from(it.planned) }.map { (month, tasks) -> Section(month.toString(), tasks, month = month) }
    }

    /** By area and project, in the order of the sidebar, a project's headings one after the other. Tasks in a project that is done come last. */
    private fun anytime(list: List<Task>): List<Section> {
        val headings = ofKind(Kind.HEADING).withIndex().associate { it.value.id to it.index }
        val sorted = list.sortedWith(compareBy<Task> { headings[parentOf(it)?.id] ?: -1 }.then(byOrder)).groupBy { placeOf(it)!!.id }
        return (sidebar.map { it.task } + tasks.filter { it.kind == Kind.PROJECT && !it.open })
            .mapNotNull { place -> sorted[place.id]?.let { Section(place.id, it, place = place.id) } }
    }
}

/** Whether a task is starred, overdue, due today, or has started. */
fun Task.inFocus(today: LocalDate) = open && kind == null && (starred || planned?.let { it <= today } == true)

/** What nobody has moved first, starred ones before the others by day, then the order made by hand. */
private fun inFocusOrder(today: LocalDate): Comparator<Task> {
    val unmoved = compareByDescending<Task> { it.starred }.then(byDay(today))
    val moved = compareBy<Task>({ it.focusOrder }, { it.id })
    return Comparator { a, b ->
        if (a.focusOrder != null && b.focusOrder != null) moved.compare(a, b)
        else if (a.focusOrder == null && b.focusOrder == null) unmoved.compare(a, b)
        else if (a.focusOrder == null) -1 else 1
    }
}

// ---- moving -----------------------------------------------------------------------

/** A new parent, or none. */
class To(val parent: String?)

/** Tasks made in the same moment have the same place. Nothing fits between them until first and those after it get places of their own. */
private fun List<Task>.spread(first: Task): List<Task> {
    val same = first.orderKey
    val next = map { it.orderKey }.filter { it > same }.minOrNull()
    var low = same
    val keys = filter { it.orderKey == same && it.id >= first.id }.sortedWith(byOrder).associate { task -> task.id to between(low, next).also { low = it } }
    return map { task -> keys[task.id]?.let { task.copy(order = it) } ?: task }
}

/** Puts a task, project, area, or heading between two others, either null at an end. to: null when it stays in its parent. */
fun List<Task>.move(id: String, before: String?, after: String?, now: Long, to: To? = null): List<Task> {
    if (before == id || after == id) return this
    val low = find { it.id == before }
    val high = find { it.id == after }
    val apart = if (low != null && high != null && low.orderKey == high.orderKey) spread(high) else this
    val key = keyBetween(low, apart.find { it.id == after }, now)
    if (!isOrder(key)) return this
    return apart.change(id) { it.copy(order = key, parent = if (to == null) it.parent else to.parent) }
}

/** Moves a task to a place in the Focus list. Tasks after it that nobody has moved yet get their places too: they stay after it. */
fun List<Task>.moveInFocus(id: String, index: Int, today: LocalDate): List<Task> {
    val list = Places(this).sections(View.FOCUS.key, today).firstOrNull()?.tasks.orEmpty().toMutableList()
    val from = list.indexOfFirst { it.id == id }
    if (from < 0) return this
    list.removeAt(from)
    val to = index.coerceIn(0, list.size)
    if (to == from) return this
    val low = list.getOrNull(to - 1)?.focusOrder ?: ""
    var next: String? = null
    val keys = mutableMapOf<String, String>()
    for (task in list.drop(to).asReversed()) next = task.focusOrder ?: between(low, next).also { keys[task.id] = it }
    keys[id] = between(low, next)
    if (!keys.values.all(::isOrder)) return this
    return map { task -> keys[task.id]?.let { task.copy(focusOrder = it) } ?: task }
}

// ---- rows let go at another place ---------------------------------------------------

/** The areas and projects of the sidebar, as a list for the functions below. */
const val SIDEBAR = "sidebar"

/** Whether a row may change places with another one: a task also with a heading, a project also with an area. It is then in the one above it. */
fun mayPass(task: Task, other: Task) =
    task.kind == other.kind || (task.kind == null && other.kind == Kind.HEADING) || (task.kind == Kind.PROJECT && other.kind == Kind.AREA)

/** The rows a task, project, area, or heading can be moved among, itself too. */
private fun Places.rowsAround(list: String, task: Task, today: LocalDate): List<Task> {
    if (!ordered(list)) return emptyList()
    val rows = if (list == SIDEBAR) sidebar.map { it.task } else sections(list, today).flatMap { listOfNotNull(this[it.place]) + it.tasks }
    return rows.filter { mayPass(task, it) }
}

/**
 * Puts a row where it was let go. shown: the ids of the rows as they were on the screen then, with this one in its new place; what is no id
 * is ignored. The list may have changed since, also on another device: the row goes below the same row, or the next one above that is still
 * there. When that is the one it is below already, it stays. folded: the areas folded up in the sidebar; below one is after the projects it hides.
 */
fun List<Task>.drop(list: String, shown: List<String>, id: String, today: LocalDate, now: Long, folded: Set<String> = emptySet()): List<Task> {
    val places = Places(this)
    val task = places[id] ?: return this
    val rows = places.rowsAround(list, task, today)
    val from = rows.indexOf(task)
    if (from < 0) return this
    val others = rows - task
    var to = shown.takeWhile { it != id }.asReversed().firstNotNullOfOrNull { above -> others.indexOfFirst { it.id == above }.takeIf { it >= 0 } }?.plus(1) ?: 0
    if (to == others.take(from).indexOfLast { it.id in shown } + 1) return this
    if (others.getOrNull(to - 1)?.id in folded) while (others.getOrNull(to)?.let { it.kind == Kind.PROJECT && it.id !in shown } == true) to++
    if (list == View.FOCUS.key) return moveInFocus(id, to, today)
    fun alike(at: Int) = others.getOrNull(at)?.takeIf { it.kind == task.kind }?.id
    val above = others.take(to).lastOrNull { it.kind != task.kind }
    val parent = if (above != null) To(above.id) else if (list == SIDEBAR) To(null) else if (View.of(list) != null) null else To(list)
    return move(id, alike(to - 1), alike(to), now, parent)
}

/** The rows to drop it with for one step up (-1) or down (1), or null at the end. */
fun Places.stepped(list: String, id: String, by: Int, today: LocalDate): List<String>? {
    val rows = rowsAround(list, this[id] ?: return null, today).map { it.id }
    val to = rows.indexOf(id) + by
    if (id !in rows || to !in rows.indices) return null
    return (rows - id).toMutableList().also { it.add(to, id) }
}

/** Puts a task into an area, a project, or a heading, after what is there, or with null into none. The same for a project and an area. */
fun List<Task>.setParent(id: String, parent: String?, now: Long) =
    change(id) { if (it.id == parent || it.parent == parent) it else it.copy(parent = parent, order = timeKey(now)) }

// ---- planning -----------------------------------------------------------------------

/**
 * Plans a task for a day, SOMEDAY, or null for no day: it is then in the list of that day. So an earlier due date moves along, a star goes
 * when the day is not today, and no day takes the due date too.
 */
fun List<Task>.plan(id: String, day: String?, today: LocalDate) = change(id) { if (it.open && it.kind == null) it.planned(day, today) else it }

fun Task.planned(day: String?, today: LocalDate): Task {
    if (day == SOMEDAY) return withStart(day)
    val newDue = if (day == null || due == null) null else maxOf(due, day)
    // A due date on the day says enough.
    val newStart = day?.takeIf { start?.let { it != SOMEDAY } == true || newDue != day }
    val scheduled = if (due != null && day != null) newDue != due else newStart != start || newDue != due
    return copy(
        start = newStart, due = newDue, starred = starred && day != null && day <= today.toString(), focusOrder = null,
        repeat = if (scheduled) withoutDay(repeat) else repeat,
    )
}

// ---- done, deleted, and back ----------------------------------------------------------

/** Finishes a project with the open tasks in it. They don't repeat any more: the next ones would be in a project that is done. */
fun List<Task>.finishProject(id: String, now: Long): List<Task> {
    val places = Places(this)
    if (places[id]?.let { it.kind == Kind.PROJECT && it.open } != true) return this
    return map { if (it.id == id || (it.kind == null && it.open && places.placeOf(it)?.id == id)) it.copy(doneAt = now, repeat = null) else it }
}

/** Deletes a task; a project with its headings and tasks; a heading or an area without what is in it: that moves up to the project, or out of the area. */
fun List<Task>.remove(id: String): List<Task> {
    val places = Places(this)
    val gone = places[id] ?: return this
    if (gone.kind == Kind.PROJECT) return filter { it.id != id && (if (it.kind == null) places.placeOf(it) else places.parentOf(it).takeIf { _ -> it.kind == Kind.HEADING })?.id != id }
    val up = gone.parent.takeIf { gone.kind == Kind.HEADING }
    return filter { it.id != id }.map { if (gone.kind != null && it.parent == id) it.copy(parent = up) else it }
}

/** Deletes the done tasks and projects, and the headings of those projects. */
fun List<Task>.clearDone(): List<Task> {
    val places = Places(this)
    return filter { it.open && (it.kind != Kind.HEADING || places.parentOf(it)?.open != false) }.let { if (it.size == size) this else it }
}

/** Takes back the change from before to after, where nothing was changed since. A deleted task stays deleted: other devices may know already. */
fun List<Task>.undo(before: List<Task>, after: List<Task>): List<Task> {
    val was = before.associateBy { it.id }
    val became = after.associateBy { it.id }
    // Added by the change, such as the next task of a repeating one.
    return filter { !(it.id in became && it.id !in was && it == became[it.id]) }.map { now ->
        val old = was[now.id]
        val new = became[now.id]
        if (old == null || new == null || old == new) return@map now
        fun <T> back(field: (Task) -> T) = if (field(now) == field(new)) field(old) else field(now)
        Task(
            now.id, back { it.text }, back { it.description }, back { it.checklist }, back { it.start }, back { it.due }, back { it.repeat },
            back { it.starred }, now.createdAt, back { it.doneAt }, back { it.kind }, back { it.parent }, back { it.order }, back { it.focusOrder },
        )
    }
}

// ---- typing ---------------------------------------------------------------------------

/** day: "YYYY-MM-DD" or SOMEDAY. */
data class DayAtEnd(val text: String, val day: String)

private val maybeDay = Regex("^[^\\d]{3,}|\\d\\D")
private val beforeDay = Regex(" (on|by|until|am|bis|zum)$", RegexOption.IGNORE_CASE)

/** A day at the end of a typed title, with the title without it, or null. Only offered, never taken by itself: "Enjoy the sun" is not a date. */
fun dayAtEnd(text: String, today: LocalDate): DayAtEnd? {
    val words = cleanTitle(text).split(" ")
    for (n in minOf(3, words.size - 1) downTo 1) {
        val end = words.takeLast(n).joinToString(" ")
        if (n == 1 && !maybeDay.containsMatchIn(end)) continue
        val day = if (isSomeday(end)) SOMEDAY else parseDate(end, today)?.toString()
        val rest = beforeDay.replace(words.dropLast(n).joinToString(" "), "")
        if (day != null && rest.isNotEmpty()) return DayAtEnd(rest, day)
    }
    return null
}
