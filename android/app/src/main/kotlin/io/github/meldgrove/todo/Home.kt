package io.github.meldgrove.todo

import android.content.res.Resources
import androidx.compose.material3.SnackbarDuration
import androidx.compose.material3.SnackbarHostState
import androidx.compose.material3.SnackbarResult
import androidx.compose.runtime.Composable
import androidx.compose.runtime.Stable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshotFlow
import androidx.compose.ui.platform.LocalResources
import java.io.Serializable
import java.time.LocalDate
import kotlin.random.Random
import kotlin.time.Duration.Companion.milliseconds
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.delay
import kotlinx.coroutines.flow.first
import kotlinx.coroutines.launch

/** What is asked for over the list. */
sealed interface Sheet : Serializable {
    data object Add : Sheet
    data class Day(val ids: List<String>, val due: Boolean = false) : Sheet
    data class Move(val ids: List<String>) : Sheet
    /** A new area, project, or heading. kind is null while an area or a project can be chosen. */
    data class New(val kind: Kind?, val parent: String? = null) : Sheet
    data class Rename(val id: String) : Sheet
    data class Delete(val ids: List<String>) : Sheet
    data class Finish(val project: String) : Sheet
    data object ClearDone : Sheet
}

val noTask = Task("", "", createdAt = 0)

/**
 * What the screen shows, and what the person does with it. A change that takes a task out of sight says in a message what happened, with
 * Undo.
 */
@Stable
class Home(private val app: TodoApp, private val scope: CoroutineScope, saved: List<Any?>? = null) {
    /** The list shown: a View by its key, or an area or project by its id. */
    var view by mutableStateOf(saved?.get(0) as String? ?: View.FOCUS.key)
        private set
    /** The task that is open in the list. */
    var open by mutableStateOf(saved?.get(1) as String?)
        private set
    @Suppress("UNCHECKED_CAST")
    var selected by mutableStateOf((saved?.get(2) as List<String>?).orEmpty().toSet())
        private set
    var sheet by mutableStateOf(saved?.get(3) as Sheet?)
    /** The task being typed. It stays when its sheet closes without adding it. */
    var draft by mutableStateOf(saved?.get(4) as Task? ?: noTask)
    /** Shown as done for a moment, before they leave the list. */
    var ticking by mutableStateOf(emptySet<String>())
        private set

    val snackbar = SnackbarHostState()
    lateinit var resources: Resources
    private val today get() = LocalDate.now()
    val selecting get() = selected.isNotEmpty()

    fun save() = listOf(view, open, ArrayList(selected), sheet, draft)

    fun go(to: String, task: String? = null) {
        view = to
        open = task
        selected = emptySet()
    }

    fun open(id: String) {
        selected = emptySet()
        open = id
    }

    fun close() {
        open = null
    }

    fun toggle(id: String) {
        open = null
        selected = if (id in selected) selected - id else selected + id
    }

    fun unselect() {
        selected = emptySet()
    }

    /** What is shown may have been deleted, also on another device. */
    fun check(places: Places) {
        if (View.of(view) == null && places[view]?.kind.let { it != Kind.AREA && it != Kind.PROJECT }) go(View.FOCUS.key)
        if (selected.any { places[it] == null }) selected = selected.filterTo(mutableSetOf()) { places[it] != null }
    }

    // ---- new ----------------------------------------------------------------

    /** Types a task for the list that is shown, or for a day. */
    fun add(places: Places, day: LocalDate? = null) {
        if (draft.text.isBlank() && draft.description.isBlank()) draft = noTask.copy(
            start = day?.toString() ?: when (View.of(view)) {
                View.FOCUS -> today.toString()
                View.UPCOMING -> today.plusDays(1).toString()
                View.SOMEDAY -> SOMEDAY
                else -> null
            },
            parent = view.takeIf { places[it]?.open == true },
        )
        sheet = Sheet.Add
    }

    /** How many new tasks could not be saved. Each gets a new sheet: the closed one would be shown again, still hidden. */
    var refused by mutableIntStateOf(0)
        private set

    fun addDraft() {
        val new = draft
        draft = noTask
        val now = System.currentTimeMillis()
        val random = Random.nextInt()
        // Not saved: back into the sheet, once it has closed and no other task is being typed.
        val failed = {
            scope.launch {
                snapshotFlow { sheet == null && draft.text.isBlank() && draft.description.isBlank() }.first { it }
                draft = new
                refused++
                sheet = Sheet.Add
            }
            Unit
        }
        app.edit({ it.add(new, now, random) }, failed) { before, after ->
            val task = after.first()
            val places = Places(after)
            val at = places.viewOf(task, today) ?: return@edit
            val place = places.placeOf(task)
            // It can be seen: nothing to say.
            if (view == at.key || view == place?.id) return@edit
            say(resources.getString(R.string.added_to, place?.text ?: resources.getString(at.title)), before, after)
        }
    }

    /** Text from another app, to add as a task. One that is being typed is added first, so it is not lost. */
    fun take(shared: Task) {
        if (draft.text.isNotBlank()) addDraft()
        val notes = if (draft.text.isBlank()) draft.description else ""
        draft = if (notes.isBlank()) shared else shared.copy(description = cleanDescription(listOf(shared.description, notes).filter { it.isNotBlank() }.joinToString("\n\n")))
        close()
        sheet = Sheet.Add
    }

    fun addPlace(name: String, kind: Kind, parent: String?) {
        val now = System.currentTimeMillis()
        app.edit({ it.add(noTask.copy(text = name, kind = kind, parent = parent), now, Random.nextInt()) }) { _, after ->
            if (kind != Kind.HEADING) scope.launch { go(after.first().id) }
        }
    }

    // ---- changes --------------------------------------------------------------

    private fun many(ids: List<String>, text: String) = if (ids.size == 1) text else resources.getQuantityString(R.plurals.many_tasks, ids.size, ids.size, text)

    /** Plans tasks for a day, SOMEDAY, or null for no day. */
    fun plan(ids: List<String>, day: String?) {
        unselect()
        app.edit({ tasks -> ids.fold(tasks) { list, id -> list.plan(id, day, today) } }) { before, after ->
            val was = before.associateBy { it.id }
            val changed = after.filter { it.id in ids }.map { was.getValue(it.id) to it }
            val also = listOfNotNull(
                R.string.due_moved.takeIf { changed.any { (old, new) -> old.due != null && new.due != null && old.due != new.due } },
                R.string.due_removed.takeIf { changed.any { (old, new) -> old.due != null && new.due == null } },
                R.string.star_removed.takeIf { changed.any { (old, new) -> old.starred && !new.starred } },
            )
            say((listOf(many(ids, name(day))) + also.map(resources::getString)).joinToString(" · "), before, after)
        }
    }

    private fun name(day: String?) = when (day) {
        null -> resources.getString(R.string.no_day)
        SOMEDAY -> resources.getString(R.string.someday)
        else -> dayLabel(LocalDate.parse(day), today, resources, resources.configuration.locales[0])
    }

    fun setDue(ids: List<String>, due: LocalDate?) = app.edit { tasks -> ids.fold(tasks) { list, id -> list.setDue(id, due) } }

    /** Finishes tasks, or opens them again. */
    fun finish(tasks: List<Task>) {
        // None: a second tap while the bar slides away.
        val done = (tasks.firstOrNull() ?: return).open
        val ids = tasks.filter { it.open == done }.map { it.id }
        close()
        unselect()
        scope.launch {
            ticking = ticking + ids
            // Long enough to see the tick.
            if (done) delay(280.milliseconds)
            app.setDone(ids, done) { before, after ->
                val says = if (!done) resources.getString(R.string.open_again) else if (ids.size == 1) resources.getString(R.string.task_done) else many(ids, resources.getString(R.string.done))
                say(says, before, after)
            }
            delay(400.milliseconds)
            ticking = ticking - ids.toSet()
        }
    }

    fun finishProject(id: String) {
        go(View.FOCUS.key)
        app.edit({ it.finishProject(id, System.currentTimeMillis()) }) { before, after -> say(resources.getString(R.string.project_done), before, after) }
    }

    fun delete(ids: List<String>) {
        close()
        unselect()
        if (view in ids) go(View.FOCUS.key)
        app.edit { tasks -> ids.fold(tasks) { list, id -> list.remove(id) } }
    }

    /** Puts tasks into an area, a project, or a heading, or a project into an area. */
    fun move(ids: List<String>, parent: String?) {
        unselect()
        val now = System.currentTimeMillis()
        app.edit({ tasks -> ids.foldIndexed(tasks) { n, list, id -> list.setParent(id, parent, now + n) } }) { before, after ->
            val name = after.find { it.id == parent }?.text
            say(many(ids, if (name == null) resources.getString(R.string.moved_out) else resources.getString(R.string.moved_to, name)), before, after)
        }
    }

    fun edit(change: (List<Task>) -> List<Task>) = app.edit(change)

    private fun say(text: String, before: List<Task>, after: List<Task>) {
        scope.launch {
            snackbar.currentSnackbarData?.dismiss()
            if (snackbar.showSnackbar(text, resources.getString(R.string.undo), duration = SnackbarDuration.Long) == SnackbarResult.ActionPerformed) app.edit { it.undo(before, after) }
        }
    }
}

@Composable
fun rememberHome(app: TodoApp): Home {
    val scope = rememberCoroutineScope()
    val resources = LocalResources.current
    val home = rememberSaveable(saver = remember { listSaver({ it.save() }, { Home(app, scope, it) }) }) { Home(app, scope) }
    home.resources = resources
    return home
}
