package io.github.meldgrove.todo

import kotlin.random.Random
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import kotlinx.coroutines.withTimeoutOrNull

private const val BATCH = 200

/** SYNCED: connected, and nothing left to send. OUTDATED: the hub has another version. REFUSED: removed from the hub. */
enum class SyncStatus { OFF, OFFLINE, CONNECTING, ONLINE, SYNCED, OUTDATED, REFUSED }

/**
 * Keeps the store in sync while someone holds the connection: the open app,
 * or the check in the background. Everything not marked suspend runs on thread.
 */
class SyncClient(private val scope: CoroutineScope, private val thread: CoroutineDispatcher, private val store: Store, private val configFile: ConfigFile) : HubSocket.Listener {
    private val state = MutableStateFlow(SyncStatus.OFF)
    val status: StateFlow<SyncStatus> = state.asStateFlow()

    var config: HubConfig? = null
        private set
    private var holders = 0
    private var socket: HubSocket? = null
    private var ready = false
    private var pushing = false
    // The hub removed this device; it does not try again.
    private var refused = false
    private var outdated = false
    private var retry: Job? = null
    private var wait = 1.seconds

    fun load() {
        store.load()
        config = configFile.read()
        if (config != null) state.value = SyncStatus.OFFLINE
    }

    /** Stays connected until release(). */
    fun hold() {
        holders++
        connect()
    }

    fun release() {
        holders--
        if (holders == 0) disconnect()
    }

    /** The phone has a network again: no need to wait for the next try. */
    fun networkBack() {
        wait = 1.seconds
        if (socket == null) connect()
    }

    /** Exchanges everything once. Returns whether it worked. */
    suspend fun syncOnce(timeout: Duration): Boolean = withContext(thread) {
        if (config == null || refused) return@withContext true
        hold()
        try {
            withTimeoutOrNull(timeout) { status.first { it == SyncStatus.SYNCED || it == SyncStatus.OUTDATED || it == SyncStatus.REFUSED || it == SyncStatus.OFF } } != null
        } finally {
            release()
        }
    }

    /** The person changed something. */
    fun changed() = push()

    // ---- devices ----------------------------------------------------------------

    /** Adds this phone, and joins its list with the one on the hub. */
    suspend fun join(link: PairLink, name: String) = start(joinHub(link.hub, link.code, link.key, name))

    /** Adds this phone as the first device. */
    suspend fun setUp(hub: String, setupKey: String, name: String) = start(joinHub(hubAddress(hub), setupKey.trim(), newListKey(), name))

    private suspend fun start(new: HubConfig) = withContext(thread) {
        store.backUp()
        configFile.write(new)
        config = new
        refused = false
        store.update { it.copy(sync = it.sync?.copy(device = new.device) ?: startSync(it.tasks, new.device)) }
        disconnect()
        connect()
    }

    /** Returns whether the hub knows: without a connection it keeps listing this phone. */
    suspend fun leave(): Boolean {
        val reached = config?.let {
            try {
                it.removeDevice(it.device)
                true
            } catch (e: HubException) {
                e.problem == Problem.REMOVED
            }
        } ?: true
        withContext(thread) {
            config = null
            refused = false
            outdated = false
            configFile.write(null)
            disconnect()
        }
        return reached
    }

    // ---- the connection -----------------------------------------------------------

    private fun connect() {
        val config = config ?: return
        if (holders == 0 || socket != null || refused) return
        retry?.cancel()
        // The state could not be saved when this phone joined.
        if (store.list.value.sync == null) store.update { it.copy(sync = startSync(it.tasks, config.device)) }
        val sync = store.list.value.sync ?: return
        state.value = SyncStatus.CONNECTING
        socket = HubSocket(config, sync.epoch, sync.cursor, this)
    }

    private fun disconnect() {
        retry?.cancel()
        socket?.close()
        socket = null
        ready = false
        pushing = false
        wait = 1.seconds
        state.value = when {
            config == null -> SyncStatus.OFF
            refused -> SyncStatus.REFUSED
            outdated -> SyncStatus.OUTDATED
            else -> SyncStatus.OFFLINE
        }
    }

    private fun push() {
        val socket = socket
        if (socket == null || !ready || pushing) return
        val records = store.list.value.outgoing(BATCH)
        if (records.isEmpty()) {
            state.value = SyncStatus.SYNCED
            return
        }
        state.value = SyncStatus.ONLINE
        pushing = true
        socket.push(records)
    }

    /** Messages of a connection given up by now are dropped. */
    private fun on(from: HubSocket, action: () -> Unit) {
        scope.launch { if (from === socket) action() }
    }

    /** While nothing can be saved, nothing may count as merged. */
    private fun save(change: (TaskList) -> TaskList) {
        store.update(change)
        if (store.error.value != null) disconnect()
    }

    override fun welcome(socket: HubSocket, epoch: String) = on(socket) { save { it.copy(sync = it.sync!!.connected(epoch)) } }

    override fun changes(socket: HubSocket, changes: List<Change>) = on(socket) { save { it.merge(changes) } }

    override fun ready(socket: HubSocket) = on(socket) {
        ready = true
        outdated = false
        wait = 1.seconds
        push()
    }

    override fun pushed(socket: HubSocket, acks: List<Ack>, changes: List<Change>) = on(socket) {
        pushing = false
        save { list -> list.merge(changes).let { it.copy(sync = it.sync!!.sent(acks)) } }
        push()
    }

    override fun closed(socket: HubSocket, reason: HubSocket.Closed) = on(socket) {
        refused = reason == HubSocket.Closed.REMOVED
        outdated = reason == HubSocket.Closed.OUTDATED
        val next = wait
        disconnect()
        if (refused || holders == 0) return@on
        wait = minOf(next * 2, 1.minutes)
        retry = scope.launch {
            delay(next * Random.nextDouble(0.75, 1.25))
            connect()
        }
    }
}
