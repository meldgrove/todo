package io.github.meldgrove.todo

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.SerializationException
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.buildJsonObject
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody.Companion.toRequestBody
import okhttp3.Response
import okhttp3.WebSocket
import okhttp3.WebSocketListener

// What the hub understands: docs/sync.md, "Hub API".

/** Most the hub takes in one message, less some room. */
private const val MESSAGE_SIZE = 700_000

/** Of the messages and the records in them; the hub has to have the same. */
private const val VERSION = 2

/** The connection of this device. key is the list key. */
data class HubConfig(val hub: String, val device: String, val token: String, val key: String)

data class HubDevice(val id: String, val name: String, val current: Boolean)

class PairLink(val hub: String, val code: String, val key: String)

enum class Problem { ADDRESS, INSECURE, LINK, UNREACHABLE, NOT_A_HUB, BAD_KEY, NO_SETUP_KEY, OTHER_LIST, TOO_MANY, REMOVED }

class HubException(val problem: Problem) : Exception(problem.name)

/** "https://host" of what was typed. Without encryption only for this device. */
fun hubAddress(text: String): String {
    val typed = text.trim()
    val url = (if ("://" in typed) typed else "https://$typed").toHttpUrlOrNull() ?: throw HubException(Problem.ADDRESS)
    if (!url.isHttps && url.host != "localhost") throw HubException(Problem.INSECURE)
    return url.newBuilder("/")!!.build().toString().trimEnd('/')
}

private val linkFormat = Regex("""(.+)/pair#([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{43})""")

fun readPairLink(text: String): PairLink {
    val (hub, code, key) = linkFormat.matchEntire(text.trim())?.destructured ?: throw HubException(Problem.LINK)
    return PairLink(hubAddress(hub), code, key)
}

private val http = OkHttpClient.Builder()
    .callTimeout(20, TimeUnit.SECONDS)
    // Finds out within this time that a connection is gone.
    .pingInterval(25, TimeUnit.SECONDS)
    .build()

private fun request(hub: String, path: String, bearer: String) =
    Request.Builder().url("$hub/api/$path").header("Authorization", "Bearer $bearer")

private fun parse(text: String): JsonObject? = try {
    Json.parseToJsonElement(text) as? JsonObject
} catch (_: SerializationException) {
    null
}

private fun problemOf(response: Response, answer: JsonObject?) = when (answer?.get("code").string()) {
    "unknown-device" -> Problem.REMOVED
    "bad-key" -> Problem.BAD_KEY
    "no-setup-key" -> Problem.NO_SETUP_KEY
    "other-list" -> Problem.OTHER_LIST
    "too-many" -> Problem.TOO_MANY
    else -> if (response.isSuccessful && answer != null) null else Problem.NOT_A_HUB
}

private suspend fun call(request: Request.Builder): JsonObject = withContext(Dispatchers.IO) {
    try {
        http.newCall(request.build()).execute().use { response ->
            val answer = parse(response.body.string())
            problemOf(response, answer)?.let { throw HubException(it) }
            answer!!
        }
    } catch (_: IOException) {
        throw HubException(Problem.UNREACHABLE)
    }
}

private val jsonType = "application/json".toMediaType()

/** Adds this device. bearer: the setup key, or the code of a link. */
suspend fun joinHub(hub: String, bearer: String, key: String, name: String): HubConfig {
    // Anything else can't be sent and can't be right.
    if (bearer.any { it !in '!'..'~' }) throw HubException(Problem.BAD_KEY)
    val body = buildJsonObject {
        put("name", JsonPrimitive(name))
        put("check", JsonPrimitive(Box(key).check))
    }
    val answer = call(request(hub, "devices", bearer).post(body.toString().toRequestBody(jsonType)))
    return HubConfig(hub, answer["device"].string()!!, answer["token"].string()!!, key)
}

/** A link that adds one more device within 10 minutes. */
suspend fun HubConfig.newLink(): String {
    val code = call(request(hub, "pairing", token).post("".toRequestBody()))["code"].string()
    return "$hub/pair#$code.$key"
}

suspend fun HubConfig.devices() = (call(request(hub, "devices", token))["devices"] as JsonArray).map {
    it as JsonObject
    HubDevice(it["id"].string()!!, it["name"].string()!!, it["current"] == JsonPrimitive(true))
}

suspend fun HubConfig.removeDevice(id: String) {
    call(request(hub, "devices/$id", token).delete())
}

/** One connection for changes. The listener is called from other threads. */
class HubSocket(private val config: HubConfig, epoch: String, cursor: Long, private val listener: Listener) {
    interface Listener {
        fun welcome(socket: HubSocket, epoch: String)
        fun changes(socket: HubSocket, changes: List<Change>)
        /** Everything missed has arrived. */
        fun ready(socket: HubSocket)
        /** The answer to push(). changes: records the hub has a newer one of. */
        fun pushed(socket: HubSocket, acks: List<Ack>, changes: List<Change>)
        /** Called once. */
        fun closed(socket: HubSocket, reason: Closed)
    }

    /** REMOVED: this device is no longer on the hub. OUTDATED: the hub has another version. */
    enum class Closed { LOST, REMOVED, OUTDATED }

    private val box = Box(config.key)
    // Records sent and not answered, by the hub's id.
    @Volatile private var sent = emptyMap<String, Outgoing>()

    private val socket = http.newWebSocket(request(config.hub, "sync", config.token).build(), object : WebSocketListener() {
        private var over = false

        override fun onOpen(webSocket: WebSocket, response: Response) {
            webSocket.send(buildJsonObject {
                put("type", JsonPrimitive("hello"))
                put("version", JsonPrimitive(VERSION))
                put("epoch", JsonPrimitive(epoch))
                put("cursor", JsonPrimitive(cursor))
            }.toString())
        }

        override fun onMessage(webSocket: WebSocket, text: String) {
            val message = parse(text) ?: return
            when (message["type"].string()) {
                "welcome" -> listener.welcome(this@HubSocket, message["epoch"].string().orEmpty())
                "changes" -> listener.changes(this@HubSocket, open(message["changes"]))
                "ready" -> listener.ready(this@HubSocket)
                "pushed" -> {
                    val acks = (message["accepted"] as JsonArray).mapNotNull {
                        it as JsonObject
                        sent[it["id"].string()]?.let { out -> Ack(out.id, it["seq"].long()!!, out.revision) }
                    }
                    sent = emptyMap()
                    listener.pushed(this@HubSocket, acks, open(message["conflicts"]))
                }
            }
        }

        override fun onClosing(webSocket: WebSocket, code: Int, reason: String) {
            webSocket.close(1000, null)
            end(when (code) { 4001 -> Closed.REMOVED; 4002 -> Closed.OUTDATED; else -> Closed.LOST })
        }

        override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) =
            end(if (response?.code == 401 && problemOf(response, parse(response.body.string())) == Problem.REMOVED) Closed.REMOVED else Closed.LOST)

        private fun end(reason: Closed) {
            if (over) return
            over = true
            listener.closed(this@HubSocket, reason)
        }
    })

    private fun open(changes: JsonElement?) = (changes as JsonArray).map {
        it as JsonObject
        Change(it["seq"].long()!!, box.open(it["id"].string()!!, it["blob"].string()!!))
    }

    /** Sends as many of the records as fit. Only once the last ones were answered. */
    fun push(records: List<Outgoing>) {
        val changes = mutableListOf<JsonObject>()
        val sending = mutableMapOf<String, Outgoing>()
        var size = 0
        for (record in records) {
            val id = box.hubId(record.id)
            val blob = box.seal(record.record)
            size += blob.length + 100
            if (changes.isNotEmpty() && size > MESSAGE_SIZE) break
            sending[id] = record
            changes += buildJsonObject {
                put("id", JsonPrimitive(id))
                put("base", JsonPrimitive(record.base))
                put("blob", JsonPrimitive(blob))
            }
        }
        sent = sending
        socket.send(buildJsonObject {
            put("type", JsonPrimitive("push"))
            put("changes", JsonArray(changes))
        }.toString())
    }

    fun close() = socket.cancel()
}
