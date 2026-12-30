package io.github.meldgrove.todo

import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.booleanOrNull
import kotlinx.serialization.json.buildJsonObject

// Which change to a task is newer and how changes of other devices are
// merged: the same as sync.js in the root of the repository, function by
// function. docs/sync.md has the rules, test/sync-vectors.json tests both.

private const val BEFORE_SYNC = "00000000"
private const val MAX_TIME = 8_640_000_000_000_000
private val stampFormat = Regex("""\d{13}-[0-9a-f]{4}-[a-z0-9]{8}""")

/** The stamp of an added field that nobody has changed. Any other is later. */
private const val NEVER = "0000000000000-0000-00000000"

/** The stamp of the task after a repeating one: devices that finish it at the same time make the same task. */
private const val NEXT = "0000000000001-0000-00000000"

/** In every record. */
private val firstFields = listOf("text", "description", "due", "starred", "doneAt")

/** Added since, with their value until somebody changes it. */
private val addedFields = listOf("start", "repeat", "kind", "parent", "order", "focusOrder").associateWith<String, Any?> { null }
val fieldNames = firstFields + addedFields.keys

/** Each checklist item is a field of its own, "item-" and its id. null: removed. */
private const val ITEM = "item-"
private fun isItem(name: String) = name.startsWith(ITEM) && itemId.matches(name.substring(ITEM.length))

/** The fields in these, with their items. */
private fun fieldsIn(vararg names: Set<String>) = fieldNames + names.flatMapTo(linkedSetOf()) { it.filter(::isItem) }
private val Task.itemFields get() = checklist.keys.mapTo(linkedSetOf()) { ITEM + it }

private fun Task.field(name: String): Any? = when (name) {
    "text" -> text
    "description" -> description
    "start" -> start
    "due" -> due
    "repeat" -> repeat
    "starred" -> starred
    "doneAt" -> doneAt
    "kind" -> kind?.key
    "parent" -> parent
    "order" -> order
    "focusOrder" -> focusOrder
    else -> checklist[name.substring(ITEM.length)]
}

private fun Task.with(name: String, from: Task) = when (name) {
    "text" -> copy(text = from.text)
    "description" -> copy(description = from.description)
    "start" -> copy(start = from.start)
    "due" -> copy(due = from.due)
    "repeat" -> copy(repeat = from.repeat)
    "starred" -> copy(starred = from.starred)
    "doneAt" -> copy(doneAt = from.doneAt)
    "kind" -> copy(kind = from.kind)
    "parent" -> copy(parent = from.parent)
    "order" -> copy(order = from.order)
    "focusOrder" -> copy(focusOrder = from.focusOrder)
    else -> name.substring(ITEM.length).let { id -> copy(checklist = from.checklist[id]?.let { checklist + (id to it) } ?: (checklist - id)) }
}

/** The latest version of records this can read: 2 for areas, projects, and headings, which versions before skip. */
const val RECORDS = 2L

/** The state of sync, stored next to the tasks. sync.js describes the parts. */
data class SyncState(
    val device: String,
    val clock: String = "",
    val epoch: String = "",
    val cursor: Long = 0,
    val stamps: Map<String, Map<String, String>> = emptyMap(),
    val extra: Map<String, Map<String, JsonArray>> = emptyMap(),
    val deleted: Map<String, String> = emptyMap(),
    val seen: Map<String, Long> = emptyMap(),
    val pending: Set<String> = emptySet(),
)

data class TaskList(val tasks: List<Task>, val sync: SyncState?)

/** A change of the hub. record is null when it could not be decrypted. */
class Change(val seq: Long, val record: JsonElement?)
class Outgoing(val id: String, val base: Long, val revision: String, val record: JsonObject)
class Ack(val id: String, val seq: Long, val revision: String)

// ---- values in JSON -----------------------------------------------------------

internal fun JsonElement?.string() = (this as? JsonPrimitive)?.takeIf { it.isString }?.content

/** A whole number, also when written like 1.8e12. */
internal fun JsonElement?.long(): Long? {
    val text = (this as? JsonPrimitive)?.takeIf { !it.isString }?.content ?: return null
    return text.toLongOrNull() ?: text.toDoubleOrNull()?.takeIf { it % 1 == 0.0 && it in -9e15..9e15 }?.toLong()
}

private fun JsonElement.boolean() = (this as? JsonPrimitive)?.takeIf { !it.isString }?.booleanOrNull

private fun JsonElement.plain(): Any? = when (this) {
    JsonNull -> null
    is JsonPrimitive -> if (isString) content else booleanOrNull ?: content.toDouble()
    else -> this
}

// ---- stamps ---------------------------------------------------------------------

private fun stamp(ms: Long, counter: Int, device: String) =
    ms.toString().padStart(13, '0') + "-" + counter.toString(16).padStart(4, '0') + "-" + device

fun nextStamp(clock: String, now: Long, device: String): String {
    if (clock.isEmpty()) return stamp(now, 0, device)
    val last = clock.substring(0, 13).toLong()
    if (now > last) return stamp(now, 0, device)
    val counter = clock.substring(14, 18).toInt(16) + 1
    return if (counter > 0xffff) stamp(last + 1, 0, device) else stamp(last, counter, device)
}

private fun isStamp(value: String?) = value != null && stampFormat.matches(value)

private fun rank(value: Any?) = when (value) {
    null -> 0
    is Boolean -> 1
    is Number -> 2
    is String -> 3
    else -> 4
}

private fun outranks(a: Any?, b: Any?): Boolean {
    if (rank(a) != rank(b)) return rank(a) > rank(b)
    return when (a) {
        null -> false
        is Boolean -> a && !(b as Boolean)
        is Number -> a.toDouble() > (b as Number).toDouble()
        else -> a.toString() > b.toString()
    }
}

// ---- state ------------------------------------------------------------------------

/** Ids of removed items of a task that sync still knows, for addItems. */
fun TaskList.removedItems(id: String): List<String> {
    val task = tasks.find { it.id == id } ?: return emptyList()
    return sync?.stamps?.get(id).orEmpty().keys.filter { isItem(it) && task.field(it) == null }.map { it.substring(ITEM.length) }
}

private fun Task.untouched(name: String) = name in addedFields && field(name) == addedFields[name]

private fun firstStamps(task: Task): Map<String, String> {
    val created = stamp(task.createdAt, 0, BEFORE_SYNC)
    val done = task.doneAt?.let { stamp(maxOf(it, task.createdAt), 0, BEFORE_SYNC) } ?: created
    return fieldsIn(task.itemFields).associateWith {
        when {
            it == "doneAt" -> done
            task.untouched(it) -> NEVER
            it !in firstFields -> stamp(maxOf(task.createdAt, 1), 0, BEFORE_SYNC)
            else -> created
        }
    }
}

/** Fields an older version kept in extra move into the tasks. null when the state is not valid. */
internal fun withAddedFields(tasks: List<Task>, state: SyncState): TaskList? {
    val stamps = state.stamps.toMutableMap()
    val extra = state.extra.toMutableMap()
    val pending = state.pending.toMutableSet()
    val list = tasks.map { stored ->
        var task = stored
        val own = stamps[task.id]
        if (own == null) {
            // Added to the file by hand.
            stamps[task.id] = firstStamps(task)
            pending += task.id
            return@map task
        }
        val fields = fieldsIn(own.keys, task.itemFields, extra[task.id].orEmpty().keys)
        if (!own.keys.containsAll(firstFields) || !fields.all { it !in own || isStamp(own[it]) }) return null
        val found = own.toMutableMap()
        for (name in fields - own.keys) {
            if (isItem(name) && task.field(name) != null) {
                // An item added to the file by hand.
                found[name] = firstStamps(task).getValue(name)
                pending += task.id
                continue
            }
            if (!isItem(name)) found[name] = NEVER
            val kept = extra[task.id]?.get(name) ?: continue
            val rest = extra.getValue(task.id) - name
            if (rest.isEmpty()) extra -= task.id else extra[task.id] = rest
            task = readTask(task.id, JsonPrimitive(task.createdAt), task.itemFields + name) { if (it == name) kept[0] else task.field(it).json() } ?: continue
            found[name] = kept[1].string()!!
        }
        stamps[task.id] = found
        task
    }
    return TaskList(list, state.copy(stamps = stamps, extra = extra, pending = pending))
}

/** The state when sync is turned on for these tasks. */
fun startSync(tasks: List<Task>, device: String): SyncState {
    val stamps = tasks.associate { it.id to firstStamps(it) }
    return SyncState(device, clock = stamps.values.flatMap { it.values }.maxOrNull() ?: "", stamps = stamps, pending = tasks.mapTo(mutableSetOf()) { it.id })
}

/** The stamp of a field of a new task. */
private fun newStamp(task: Task, name: String, clock: String) = if (task.untouched(name)) NEVER else if (isNext(task.id)) NEXT else clock

/** The state after this device changed the tasks. */
fun SyncState.changed(before: List<Task>, after: List<Task>, now: Long): SyncState {
    if (before === after) return this
    val clock = nextStamp(clock, now, device)
    val old = before.associateByTo(mutableMapOf()) { it.id }
    val stamps = stamps.toMutableMap()
    val pending = pending.toMutableSet()
    var any = false
    for (task in after) {
        val was = old.remove(task.id)
        val touched = fieldsIn(was?.itemFields.orEmpty(), task.itemFields).filter { was == null || was.field(it) != task.field(it) }
        if (touched.isEmpty()) continue
        stamps[task.id] = (if (was == null) emptyMap() else stamps.getValue(task.id)) + touched.associateWith { if (was == null) newStamp(task, it, clock) else clock }
        pending += task.id
        any = true
    }
    if (!any && old.isEmpty()) return this
    return copy(
        clock = clock,
        stamps = stamps - old.keys,
        extra = extra - old.keys,
        deleted = deleted + old.keys.associateWith { clock },
        pending = pending + old.keys,
    )
}

// ---- records ------------------------------------------------------------------------

private fun Any?.json(): JsonPrimitive = when (this) {
    null -> JsonNull
    is Boolean -> JsonPrimitive(this)
    is Number -> JsonPrimitive(this)
    else -> JsonPrimitive(this as String)
}

private fun SyncState.record(task: Task) = buildJsonObject {
    put("v", JsonPrimitive(if (task.kind == null) 1 else 2))
    put("id", JsonPrimitive(task.id))
    put("createdAt", JsonPrimitive(task.createdAt))
    val stamps = stamps.getValue(task.id)
    put("fields", JsonObject(extra[task.id].orEmpty() + fieldsIn(stamps.keys).filter { it !in addedFields || stamps[it] != NEVER }.associateWith {
        JsonArray(listOf(task.field(it).json(), JsonPrimitive(stamps.getValue(it))))
    }))
}

private fun SyncState.deletion(id: String) = buildJsonObject {
    put("v", JsonPrimitive(1))
    put("id", JsonPrimitive(id))
    put("deleted", JsonPrimitive(deleted.getValue(id)))
}

/** The latest stamp in what this device has of a task. */
private fun SyncState.revision(id: String): String? = deleted[id]
    ?: stamps[id]?.let { stamps -> (stamps.values + extra[id].orEmpty().values.map { it[1].string()!! }).max() }

/** A record that can be merged. task is null for a deletion. */
class Record(val id: String, val deleted: String?, val task: Task?, val stamps: Map<String, String>, val extra: Map<String, JsonArray>) {
    val revision get() = deleted ?: (stamps.values + extra.values.map { it[1].string()!! }).max()
}

/** null when it can't be merged, such as a title that is not clean. */
fun readRecord(json: JsonElement?): Record? {
    if (json !is JsonObject || json["v"].long().let { it != 1L && it != 2L }) return null
    val id = json["id"].string()?.takeIf(taskId::matches) ?: return null
    if ("deleted" in json) return json["deleted"].string()?.takeIf(::isStamp)?.let { Record(id, it, null, emptyMap(), emptyMap()) }
    val fields = json["fields"] as? JsonObject ?: return null
    if (!fields.values.all { it is JsonArray && it.size == 2 && isStamp(it[1].string()) }) return null
    if (!fields.keys.containsAll(firstFields)) return null
    fun value(name: String) = (fields[name] as JsonArray?)?.get(0) ?: addedFields[name].json()
    val names = fieldsIn(fields.keys)
    val task = readTask(id, json["createdAt"], fields.keys, ::value) ?: return null
    return Record(
        id, null, task,
        names.associateWith { (fields[it] as JsonArray?)?.get(1).string() ?: NEVER },
        (fields - names.toSet()).mapValues { it.value as JsonArray },
    )
}

/** null unless every value is exactly what To Do would store. names: the fields there are, for the items in them. */
internal fun readTask(id: String, created: JsonElement?, names: Set<String>, value: (String) -> JsonElement): Task? {
    val createdAt = created.long()?.takeIf { it in 0..MAX_TIME } ?: return null
    val text = value("text").string()?.takeIf { it.isNotEmpty() && cleanTitle(it) == it } ?: return null
    val description = value("description").string()?.takeIf { cleanDescription(it) == it } ?: return null
    var valid = true
    fun text(name: String, isValid: (String) -> Boolean) = value(name).takeIf { it !is JsonNull }?.let { json ->
        json.string()?.takeIf(isValid).also { if (it == null) valid = false }
    }
    val start = text("start", ::isStart)
    val due = text("due", ::isDay)
    val repeat = text("repeat", ::isRepeat)
    val kind = text("kind") { key -> Kind.entries.any { it.key == key } }
    val parent = text("parent", taskId::matches)
    val order = text("order", ::isOrder)
    val focusOrder = text("focusOrder", ::isOrder)
    if (!valid) return null
    val starred = value("starred").boolean() ?: return null
    val doneAt = value("doneAt").let { if (it is JsonNull) null else it.long()?.takeIf { ms -> ms in 1..MAX_TIME } ?: return null }
    val checklist = names.filter(::isItem).mapNotNull { name ->
        val item = name.substring(ITEM.length)
        val stored = value(name)
        if (stored is JsonNull) null else item to (stored.string()?.takeIf { parseItem(item, it) != null } ?: return null)
    }.toMap()
    return Task(id, text, description, checklist, start, due, repeat, starred, createdAt, doneAt, Kind.entries.find { it.key == kind }, parent, order, focusOrder)
}

// ---- the hub --------------------------------------------------------------------------

/** The state after the hub said which database it has. */
fun SyncState.connected(epoch: String) =
    if (this.epoch == epoch) this else copy(epoch = epoch, cursor = 0, seen = emptyMap(), pending = stamps.keys + deleted.keys)

/** The bytes of the longest record the hub takes, once encrypted: 200,000 characters of base64. */
private const val MAX_RECORD = 149_000

/**
 * Up to limit records to send. One that is too long waits until the task is shorter: the hub would refuse all that comes with it. Only
 * checklists filled on several devices at once get there.
 */
fun TaskList.outgoing(limit: Int): List<Outgoing> {
    val sync = sync ?: return emptyList()
    val byId = tasks.associateBy { it.id }
    return sync.pending.asSequence().mapNotNull { id ->
        val record = byId[id]?.let(sync::record) ?: if (id in sync.deleted) sync.deletion(id) else return@mapNotNull null
        if (record.toString().toByteArray().size > MAX_RECORD) return@mapNotNull null
        Outgoing(id, sync.seen[id] ?: 0, sync.revision(id)!!, record)
    }.take(limit).toList()
}

/** After the hub took records. A task changed again since then stays pending. */
fun SyncState.sent(acks: List<Ack>) = copy(
    seen = seen + acks.associate { it.id to it.seq },
    pending = pending - acks.filter { ack -> revision(ack.id).let { it == null || it == ack.revision } }.mapTo(mutableSetOf()) { it.id },
    cursor = maxOf(cursor, acks.maxOfOrNull { it.seq } ?: 0),
)

/**
 * Each field keeps its latest change. A deleted task stays deleted. When another device finished a repeating task and sent no next one,
 * because its version of To Do has none, it is added here. A deleted one was sent: the repetition ended.
 * So it may have before sync was turned on, where nobody remembers what was deleted.
 */
fun TaskList.merge(changes: List<Change>): TaskList {
    val old = sync!!
    val byId = tasks.associateByTo(mutableMapOf()) { it.id }
    val stamps = old.stamps.toMutableMap()
    val extra = old.extra.toMutableMap()
    val deleted = old.deleted.toMutableMap()
    val seen = old.seen.toMutableMap()
    val pending = old.pending.toMutableSet()
    var clock = old.clock
    var cursor = old.cursor
    val added = mutableListOf<String>()
    val finished = linkedSetOf<String>()

    for (change in changes) {
        cursor = maxOf(cursor, change.seq)
        val record = readRecord(change.record) ?: continue
        val id = record.id
        seen[id] = maxOf(seen[id] ?: 0, change.seq)
        clock = maxOf(clock, record.revision)

        if (record.task == null) {
            deleted[id] = maxOf(deleted[id] ?: "", record.deleted!!)
            byId -= id
            stamps -= id
            extra -= id
            pending -= id
            continue
        }
        if (id in deleted) {
            pending += id
            continue
        }
        val mine = byId[id]
        if (mine == null) {
            byId[id] = record.task
            added += id
            stamps[id] = record.stamps
            if (record.extra.isNotEmpty()) extra[id] = record.extra
            pending -= id
            finished += id
            continue
        }

        // Whether this device has something the hub does not.
        var newer = false
        var task: Task = mine
        val merged = stamps.getValue(id).toMutableMap()
        for (name in fieldsIn(merged.keys, record.stamps.keys)) {
            val theirs = record.stamps[name] ?: NEVER
            val own = merged[name] ?: NEVER
            if (theirs > own || (theirs == own && outranks(record.task.field(name), task.field(name)))) {
                task = task.with(name, record.task)
                merged[name] = theirs
            } else if (theirs != own || record.task.field(name) != task.field(name)) {
                newer = true
            }
        }
        val others = extra[id].orEmpty().toMutableMap()
        if (!record.extra.keys.containsAll(others.keys)) newer = true
        for ((name, theirs) in record.extra) {
            val own = others[name]
            val (theirStamp, ownStamp) = theirs[1].string()!! to own?.get(1).string()
            if (own == null || theirStamp > ownStamp!! || (theirStamp == ownStamp && outranks(theirs[0].plain(), own[0].plain()))) {
                others[name] = theirs
            } else if (theirStamp != ownStamp || outranks(own[0].plain(), theirs[0].plain())) {
                newer = true
            }
        }
        if (record.task.createdAt < task.createdAt) task = task.copy(createdAt = record.task.createdAt)
        else if (record.task.createdAt > task.createdAt) newer = true

        if (mine.open && !task.open) finished += id
        byId[id] = task
        stamps[id] = merged
        if (others.isNotEmpty()) extra[id] = others
        if (newer) pending += id else pending -= id
    }

    for (id in finished) {
        if (stamps[id]?.getValue("doneAt")?.endsWith("-$BEFORE_SYNC") != false) continue
        val next = byId[id]?.let { nextTask(it, nextId(id, emptySet())) }?.takeIf { it.id !in byId && it.id !in deleted } ?: continue
        byId[next.id] = next
        added += next.id
        stamps[next.id] = fieldsIn(next.itemFields).associateWith { newStamp(next, it, NEXT) }
        clock = maxOf(clock, NEXT)
        pending += next.id
    }

    val list = added.asReversed().mapNotNull { byId.remove(it) } + tasks.mapNotNull { byId[it.id] }
    return TaskList(if (list == tasks) tasks else list, old.copy(clock = clock, cursor = cursor, stamps = stamps, extra = extra, deleted = deleted, seen = seen, pending = pending))
}
