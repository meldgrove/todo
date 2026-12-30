package io.github.meldgrove.todo

import java.time.LocalDate
import org.junit.Assert.assertEquals
import org.junit.Test

class DropTest {
    private val today = LocalDate.parse("2027-01-15")
    private fun task(id: String, made: Long, more: Task.() -> Task = { this }) = Task(id, id, start = "$today", createdAt = made).more()
    private fun List<Task>.focus() = entries(Places(this), View.FOCUS.key, today)
    private fun List<Entry>.keys() = map { it.key }

    @Test fun aDraggedRowStaysBelowTheSameRow() {
        val before = listOf(task("a", 1), task("b", 2), task("c", 3))
        val (a, b, c) = before.focus()
        // Another device added a starred task while c was dragged between a and b.
        val now = before + task("x", 4) { copy(starred = true) }
        assertEquals(listOf("x", "a", "c", "b"), dropped(now, View.FOCUS.key, listOf(a, c, b), 1, today).focus().keys())
        // Or finished a, or the dragged task itself.
        assertEquals(listOf("c", "b"), dropped(before.drop(1), View.FOCUS.key, listOf(a, c, b), 1, today).focus().keys())
        assertEquals(before.take(2), dropped(before.take(2), View.FOCUS.key, listOf(a, c, b), 1, today))
    }
}
