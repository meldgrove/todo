package io.github.meldgrove.todo

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject

// The tasks file, the same format as on Omarchy (tasks.js): version 5, with
// the state of sync once it has been turned on.

class UnreadableFile(message: String) : Exception(message)

fun writeTasks(list: TaskList): String = buildJsonObject {
    put("version", JsonPrimitive(5))
    put("tasks", JsonArray(list.tasks.map(::taskJson)))
    list.sync?.let { put("sync", syncJson(it)) }
}.toString()

/** Refuses a file it can't read completely, so saving never loses a part. */
fun readTasks(text: String): TaskList {
    if (text.isBlank()) return TaskList(emptyList(), null)
    val json = try {
        Json.parseToJsonElement(text)
    } catch (_: SerializationException) {
        throw UnreadableFile("not valid JSON")
    }
    val file = json as? JsonObject ?: throw UnreadableFile("unexpected content")
    val version = file["version"].long() ?: 0
    if (version !in 1L..5L) throw UnreadableFile("unsupported format version")
    val tasks = (file["tasks"] as? JsonArray ?: throw UnreadableFile("tasks is not a list")).mapIndexed { i, task ->
        readTask(task) ?: throw UnreadableFile("task ${i + 1} is not valid")
    }
    if (tasks.distinctBy { it.id }.size != tasks.size) throw UnreadableFile("a task is there twice")
    // Saving would drop what a newer version added.
    if (version >= 4 && !file["tasks"]!!.jsonArray.all { taskFields.containsAll(it.jsonObject.keys) }) throw UnreadableFile("made by a newer version of To Do")
    if (version < 3 || (version >= 4 && (file["sync"] ?: JsonNull) == JsonNull)) return TaskList(tasks, null)
    return readSync(file["sync"], tasks) ?: throw UnreadableFile("sync state is not valid")
}

private val taskFields = setOf("id", "createdAt", "checklist") + fieldNames

internal fun taskJson(task: Task) = buildJsonObject {
    put("id", JsonPrimitive(task.id))
    put("text", JsonPrimitive(task.text))
    put("description", JsonPrimitive(task.description))
    put("checklist", objectOf(task.checklist, ::JsonPrimitive))
    put("start", JsonPrimitive(task.start))
    put("due", JsonPrimitive(task.due))
    put("repeat", JsonPrimitive(task.repeat))
    put("starred", JsonPrimitive(task.starred))
    put("createdAt", JsonPrimitive(task.createdAt))
    put("doneAt", JsonPrimitive(task.doneAt))
    put("kind", JsonPrimitive(task.kind?.key))
    put("parent", JsonPrimitive(task.parent))
    put("order", JsonPrimitive(task.order))
    put("focusOrder", JsonPrimitive(task.focusOrder))
}

private val defaults = mapOf("description" to JsonPrimitive(""), "starred" to JsonPrimitive(false))

internal fun readTask(json: JsonElement): Task? {
    if (json !is JsonObject) return null
    val id = json["id"].string()?.takeIf(taskId::matches) ?: return null
    val items = (json["checklist"] ?: JsonObject(emptyMap())) as? JsonObject ?: return null
    if (!items.all { (id, item) -> itemId.matches(id) && item !is JsonNull }) return null
    val fields = items.mapKeys { "item-" + it.key }
    return readTask(id, json["createdAt"], fields.keys) { fields[it] ?: json[it] ?: defaults[it] ?: JsonNull }
}

private fun <V> objectOf(map: Map<String, V>, value: (V) -> JsonElement) = JsonObject(map.mapValues { value(it.value) })

internal fun syncJson(sync: SyncState) = buildJsonObject {
    put("device", JsonPrimitive(sync.device))
    put("clock", JsonPrimitive(sync.clock))
    put("epoch", JsonPrimitive(sync.epoch))
    put("cursor", JsonPrimitive(sync.cursor))
    put("stamps", objectOf(sync.stamps) { stamps -> objectOf(stamps, ::JsonPrimitive) })
    put("extra", objectOf(sync.extra, ::JsonObject))
    put("deleted", objectOf(sync.deleted, ::JsonPrimitive))
    put("seen", objectOf(sync.seen, ::JsonPrimitive))
    put("pending", JsonObject(sync.pending.associateWith { JsonPrimitive(true) }))
    put("records", JsonPrimitive(RECORDS))
}

internal fun readSync(json: JsonElement?, tasks: List<Task>): TaskList? {
    fun map(name: String) = (json as? JsonObject)?.get(name) as? JsonObject
    val stamps = map("stamps") ?: return null
    val state = SyncState(
        device = (json as JsonObject)["device"].string() ?: return null,
        clock = json["clock"].string() ?: return null,
        epoch = json["epoch"].string() ?: return null,
        // When the version before could not read all records, every change is read again.
        cursor = (json["cursor"].long() ?: return null).takeIf { json["records"].long() == RECORDS } ?: 0,
        stamps = stamps.mapValues { (_, of) -> (of as? JsonObject ?: return null).mapValues { it.value.string() ?: return null } },
        extra = (map("extra") ?: return null).mapValues { (_, of) -> (of as? JsonObject ?: return null).mapValues { it.value as? JsonArray ?: return null } },
        deleted = (map("deleted") ?: return null).mapValues { it.value.string() ?: return null },
        seen = (map("seen") ?: return null).mapValues { it.value.long() ?: return null },
        pending = (map("pending") ?: return null).keys,
    )
    return withAddedFields(tasks, state)
}
