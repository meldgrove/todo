package io.github.meldgrove.todo

import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject

// The tasks file, the same format as on Omarchy (tasks.js): version 2, or
// version 3 with the state of sync.

class UnreadableFile(message: String) : Exception(message)

fun writeTasks(list: TaskList): String = buildJsonObject {
    put("version", JsonPrimitive(if (list.sync == null) 2 else 3))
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
    val version = file["version"].long()
    if (version !in 1L..3L) throw UnreadableFile("unsupported format version")
    val tasks = (file["tasks"] as? JsonArray ?: throw UnreadableFile("tasks is not a list")).mapIndexed { i, task ->
        readTask(task) ?: throw UnreadableFile("task ${i + 1} is not valid")
    }
    if (tasks.distinctBy { it.id }.size != tasks.size) throw UnreadableFile("a task is there twice")
    val sync = if (version == 3L) readSync(file["sync"], tasks) ?: throw UnreadableFile("sync state is not valid") else null
    return TaskList(tasks, sync)
}

internal fun taskJson(task: Task) = buildJsonObject {
    put("id", JsonPrimitive(task.id))
    put("text", JsonPrimitive(task.text))
    put("description", JsonPrimitive(task.description))
    put("due", JsonPrimitive(task.due))
    put("starred", JsonPrimitive(task.starred))
    put("createdAt", JsonPrimitive(task.createdAt))
    put("doneAt", JsonPrimitive(task.doneAt))
}

private val defaults = mapOf("description" to JsonPrimitive(""), "due" to JsonNull, "starred" to JsonPrimitive(false), "doneAt" to JsonNull)

internal fun readTask(json: JsonElement): Task? {
    if (json !is JsonObject) return null
    val id = json["id"].string()?.takeIf(taskId::matches) ?: return null
    return readTask(id, json["createdAt"]) { json[it] ?: defaults[it] ?: JsonNull }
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
}

internal fun readSync(json: JsonElement?, tasks: List<Task>): SyncState? {
    fun map(name: String) = (json as? JsonObject)?.get(name) as? JsonObject
    val stamps = map("stamps") ?: return null
    val state = SyncState(
        device = (json as JsonObject)["device"].string() ?: return null,
        clock = json["clock"].string() ?: return null,
        epoch = json["epoch"].string() ?: return null,
        cursor = json["cursor"].long() ?: return null,
        stamps = stamps.mapValues { (_, of) -> (of as? JsonObject ?: return null).mapValues { it.value.string() ?: return null } },
        extra = (map("extra") ?: return null).mapValues { (_, of) -> (of as? JsonObject ?: return null).mapValues { it.value as? JsonArray ?: return null } },
        deleted = (map("deleted") ?: return null).mapValues { it.value.string() ?: return null },
        seen = (map("seen") ?: return null).mapValues { it.value.long() ?: return null },
        pending = (map("pending") ?: return null).keys,
    )
    return state.takeIf { tasks.all { task -> state.stamps[task.id]?.keys?.containsAll(fieldNames) == true } }
}
