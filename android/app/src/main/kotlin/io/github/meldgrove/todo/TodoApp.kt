package io.github.meldgrove.todo

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.launch

class TodoApp : Application() {
    // The list changes in one place at a time, and never on the main thread.
    private val thread = Dispatchers.IO.limitedParallelism(1)
    val scope = CoroutineScope(SupervisorJob() + thread)

    lateinit var store: Store
        private set
    lateinit var sync: SyncClient
        private set

    /** Text another app shared, until it is taken over as a new task. */
    val shared = MutableStateFlow<Task?>(null)

    override fun onCreate() {
        super.onCreate()
        store = Store(this)
        sync = SyncClient(scope, thread, store, ConfigFile(this))
        scope.launch { sync.load() }
        getSystemService(ConnectivityManager::class.java).registerDefaultNetworkCallback(object : ConnectivityManager.NetworkCallback() {
            override fun onAvailable(network: Network) {
                scope.launch { sync.networkBack() }
            }
        })
    }

    /**
     * A change made by the person. done: gets the tasks before and after, once they are saved, unless nothing changed. failed: it could not be
     * saved, so the list is as before.
     */
    fun edit(change: (List<Task>) -> List<Task>, failed: () -> Unit = {}, done: (List<Task>, List<Task>) -> Unit) {
        scope.launch {
            store.load()
            val before = store.list.value.tasks
            when (store.edit(change)) {
                Update.NOTHING -> {}
                Update.FAILED -> failed()
                Update.SAVED -> {
                    sync.changed()
                    done(before, store.list.value.tasks)
                }
            }
        }
    }

    fun edit(change: (List<Task>) -> List<Task>) = edit(change) { _, _ -> }

    /** For what is typed: the field has to keep it when it could not be saved. */
    fun editText(failed: () -> Unit, change: (List<Task>) -> List<Task>) = edit(change, failed) { _, _ -> }

    /** Adds each line as an item. */
    fun addItems(id: String, text: String, failed: () -> Unit) = editText(failed) { it.addItems(id, text, System.currentTimeMillis(), Math.random(), store.list.value.removedItems(id)) }

    /** Finishes tasks or opens them again. */
    fun setDone(ids: List<String>, done: Boolean, then: (List<Task>, List<Task>) -> Unit) = edit({ tasks ->
        val deleted = store.list.value.sync?.deleted?.keys.orEmpty()
        ids.fold(tasks) { list, id -> list.setDone(id, done, System.currentTimeMillis(), deleted) }
    }, done = then)

    /** The app is on the screen: connected all the time. */
    fun opened() {
        scope.launch { sync.hold() }
    }

    /** Sends the last changes, then lets go. What is left goes out with SyncWorker. */
    fun closed() {
        scope.launch {
            sync.syncOnce(5.seconds)
            sync.release()
            SyncWorker.schedule(this@TodoApp, on = sync.config != null, now = store.list.value.sync?.pending?.isNotEmpty() == true)
        }
    }
}
