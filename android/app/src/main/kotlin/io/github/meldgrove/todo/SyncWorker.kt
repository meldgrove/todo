package io.github.meldgrove.todo

import android.content.Context
import androidx.work.Constraints
import androidx.work.CoroutineWorker
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import androidx.work.WorkerParameters
import java.util.concurrent.TimeUnit
import kotlin.time.Duration.Companion.seconds

private const val REGULARLY = "sync"
private const val SOON = "sync-now"

/** Syncs while the app is closed: about every 15 minutes, as Android allows. */
class SyncWorker(context: Context, parameters: WorkerParameters) : CoroutineWorker(context, parameters) {
    override suspend fun doWork(): Result {
        val app = applicationContext as TodoApp
        return if (app.sync.syncOnce(60.seconds)) Result.success() else Result.retry()
    }

    companion object {
        /** now: there are changes the hub does not have yet. */
        fun schedule(context: Context, on: Boolean, now: Boolean) {
            val work = WorkManager.getInstance(context)
            if (!on) {
                work.cancelUniqueWork(REGULARLY)
                work.cancelUniqueWork(SOON)
                return
            }
            val connected = Constraints(requiredNetworkType = NetworkType.CONNECTED)
            work.enqueueUniquePeriodicWork(
                REGULARLY, ExistingPeriodicWorkPolicy.KEEP,
                PeriodicWorkRequestBuilder<SyncWorker>(15, TimeUnit.MINUTES).setConstraints(connected).build(),
            )
            if (now) work.enqueueUniqueWork(SOON, ExistingWorkPolicy.REPLACE, OneTimeWorkRequestBuilder<SyncWorker>().setConstraints(connected).build())
        }
    }
}
