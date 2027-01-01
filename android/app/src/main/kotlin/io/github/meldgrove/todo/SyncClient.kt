package io.github.meldgrove.todo

import kotlin.random.Random
import kotlin.time.Duration
import kotlin.time.Duration.Companion.minutes
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Job
import kotlinx.coroutines.NonCancellable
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
    // The key of a new list, until the hub's answer arrives. The hub may have it already, and then takes no other.
    private var newKey: String? = null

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

    // These go on when the screen that asked is gone, also because the phone was turned: a link works only once, and the hub would
    // list a phone that does not know.

    /** Adds this phone, and joins its list with the one on the hub. */
    suspend fun join(link: PairLink, name: String) = start { joinHub(link.hub, link.code, link.key, name) }

    /** Adds this phone as the first device. */
    suspend fun setUp(hub: String, setupKey: String, name: String) {
        val address = hubAddress(hub)
        start { joinHub(address, setupKey.trim(), newKey ?: newListKey().also { newKey = it }, name) }
    }

    private suspend fun start(join: suspend () -> HubConfig) = withContext(NonCancellable + thread) {
        // First: with a full storage this fails, and the link still works.
        store.backUp()
        val new = join()
        configFile.write(new)
        newKey = null
        config = new
        refused = false
        startList(new)
        disconnect()
        connect()
    }

    private fun startList(config: HubConfig) = store.update { it.copy(sync = it.sync?.copy(device = config.device) ?: startSync(it.tasks, config.device)) }

    /** Returns whether the hub knows: without a connection it keeps listing this phone. */
    suspend fun leave(): Boolean = withContext(NonCancellable + thread) {
        val reached = config?.let {
            try {
                it.removeDevice(it.device)
                true
            } catch (e: HubException) {
                e.problem == Problem.REMOVED
            }
        } ?: true
        config = null
        refused = false
        outdated = false
        configFile.write(null)
        disconnect()
        reached
    }

    // ---- the connection -----------------------------------------------------------

    private fun connect() {
        val config = config ?: return
        if (holders == 0 || socket != null || refused) return
        retry?.cancel()
        // Again, if the state could not be saved when this phone joined.
        if (startList(config) == Update.FAILED) return tryLater()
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

    /** What could not be saved may not count as merged: the next connection starts from what is saved. */
    private fun save(change: (TaskList) -> TaskList) {
        if (store.update(change) == Update.FAILED) tryLater()
    }

    private fun tryLater() {
        val next = wait
        disconnect()
        if (refused || holders == 0) return
        wait = minOf(next * 2, 1.minutes)
        retry = scope.launch {
            delay(next * Random.nextDouble(0.75, 1.25))
            connect()
        }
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
        tryLater()
    }
}
