package io.github.meldgrove.todo

import android.content.Context
import android.util.AtomicFile
import java.io.File
import java.io.FileNotFoundException
import java.io.IOException
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow

enum class StoreError { UNREADABLE, NOT_SAVED }

/** What became of a change. NOTHING: it changes nothing. */
enum class Update { NOTHING, SAVED, FAILED }

/** The task list and its file. Everything that changes it runs on one thread (TodoApp.scope). */
class Store(context: Context) {
    private val file = AtomicFile(File(context.filesDir, "tasks.json"))
    private val backup = File(context.filesDir, "tasks-before-sync.json")

    private val current = MutableStateFlow(TaskList(emptyList(), null))
    val list: StateFlow<TaskList> = current.asStateFlow()

    /** While the file can't be read, nothing is changed, so nothing is lost. */
    private val problem = MutableStateFlow<StoreError?>(null)
    val error: StateFlow<StoreError?> = problem.asStateFlow()

    private val read = MutableStateFlow(false)
    val loaded: StateFlow<Boolean> = read.asStateFlow()

    fun load() {
        if (read.value) return
        try {
            current.value = readTasks(file.readFully().decodeToString())
        } catch (_: FileNotFoundException) {
            // The first start.
        } catch (_: IOException) {
            problem.value = StoreError.UNREADABLE
        } catch (_: UnreadableFile) {
            problem.value = StoreError.UNREADABLE
        }
        read.value = true
    }

    /** A change made by the person. */
    fun edit(change: (List<Task>) -> List<Task>) = update { now ->
        val tasks = change(now.tasks)
        if (tasks === now.tasks) now else TaskList(tasks, now.sync?.changed(now.tasks, tasks, System.currentTimeMillis()))
    }

    fun update(change: (TaskList) -> TaskList): Update {
        load()
        if (problem.value == StoreError.UNREADABLE) return Update.FAILED
        val before = current.value
        val after = change(before)
        if (after == before) return Update.NOTHING
        if (!write(after)) return Update.FAILED
        current.value = after
        return Update.SAVED
    }

    /** A copy of the list as it was before sync, once. */
    fun backUp() {
        if (!backup.exists() && current.value.sync == null) backup.writeText(writeTasks(current.value))
    }

    private fun write(list: TaskList): Boolean {
        val stream = try {
            file.startWrite()
        } catch (_: IOException) {
            problem.value = StoreError.NOT_SAVED
            return false
        }
        return try {
            stream.write(writeTasks(list).toByteArray())
            file.finishWrite(stream)
            problem.value = null
            true
        } catch (_: IOException) {
            file.failWrite(stream)
            problem.value = StoreError.NOT_SAVED
            false
        }
    }
}
