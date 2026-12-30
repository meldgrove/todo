package io.github.meldgrove.todo

import android.app.Application
import android.net.ConnectivityManager
import android.net.Network
import kotlin.time.Duration.Companion.seconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.launch

class TodoApp : Application() {
    // The list changes in one place at a time, and never on the main thread.
    private val thread = Dispatchers.IO.limitedParallelism(1)
    val scope = CoroutineScope(SupervisorJob() + thread)

    lateinit var store: Store
        private set
    lateinit var sync: SyncClient
        private set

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

    /** A change made by the person. */
    fun edit(change: (List<Task>) -> List<Task>) {
        scope.launch { if (store.edit(change)) sync.changed() }
    }

    /** Adds each line as an item. */
    fun addItems(id: String, text: String) = edit { it.addItems(id, text, System.currentTimeMillis(), Math.random(), store.list.value.removedItems(id)) }

    /** Finishes a task or opens it again. */
    fun setDone(id: String, done: Boolean) = edit { it.setDone(id, done, System.currentTimeMillis(), store.list.value.sync?.deleted?.keys.orEmpty()) }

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
