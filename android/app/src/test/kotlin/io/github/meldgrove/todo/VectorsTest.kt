package io.github.meldgrove.todo

import java.io.File
import java.time.LocalDate
import java.time.ZoneId
import java.util.Base64
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonArray
import kotlinx.serialization.json.JsonElement
import kotlinx.serialization.json.JsonNull
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive
import kotlinx.serialization.json.jsonArray
import kotlinx.serialization.json.jsonObject
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Test

/** The app follows the same rules as sync.js: same inputs, same results. */
class VectorsTest {
    private val vectors = Json.parseToJsonElement(File(System.getProperty("vectors")!!).readText()).jsonObject
    private fun list(name: String) = vectors.getValue(name).jsonArray
    private fun JsonElement.get(name: String) = jsonObject.getValue(name)
    private fun JsonElement.text(name: String) = get(name).string()!!
    private fun JsonElement?.isTrue() = this == JsonPrimitive(true)

    private fun changes(json: JsonElement) = json.jsonArray.map { Change(it.get("seq").long()!!, it.get("record").takeIf { r -> r !is JsonNull }) }
    private fun tasks(json: JsonElement) = json.jsonArray.map { readTask(it)!! }

    @Test fun titles() = list("titles").forEach { assertEquals(it.jsonArray[1].string(), cleanTitle(it.jsonArray[0].string()!!)) }

    @Test fun descriptions() = list("descriptions").forEach { assertEquals(it.jsonArray[1].string(), cleanDescription(it.jsonArray[0].string()!!)) }

    @Test fun days() = list("dates").forEach { assertEquals(it.toString(), it.jsonArray[1].isTrue(), isDay(it.jsonArray[0].string()!!)) }

    @Test fun typedDates() = list("typedDates").forEach { on ->
        val today = LocalDate.parse(on.text("today"))
        on.get("days").jsonArray.forEach { assertEquals("$it on $today", it.jsonArray[1].string(), parseDate(it.jsonArray[0].string()!!, today)?.toString()) }
    }

    @Test fun someday() = list("someday").forEach { assertEquals("$it", it.jsonArray[1].isTrue(), isSomeday(it.jsonArray[0].string()!!)) }

    @Test fun stamps() = list("stamps").forEach { assertEquals(it.text("next"), nextStamp(it.text("clock"), it.get("now").long()!!, it.text("device"))) }

    @Test fun records() = list("records").forEach { assertEquals(it.toString(), it.get("valid").isTrue(), readRecord(it.get("record")) != null) }

    @Test fun views() {
        val views = vectors.getValue("views")
        val tasks = tasks(views.get("tasks"))
        val today = LocalDate.parse(views.text("today"))
        fun expected(name: String) = views.get(name).jsonArray.map { s -> s.text("key") to s.get("tasks").jsonArray.map { it.string() } }
        fun ids(groups: Map<Group, List<Task>>) = groups.map { (group, tasks) -> group.key to tasks.map { it.id } }
        assertEquals(expected("open"), ids(tasks.openGroups(today)))
    }

    @Test fun searches() {
        val searches = vectors.getValue("searches")
        val tasks = tasks(searches.get("tasks"))
        searches.get("queries").jsonArray.forEach {
            val query = it.text("query")
            val found = tasks.search(query, LocalDate.parse(searches.text("today")))
            assertEquals(query, it.get("places").jsonArray.map { id -> id.string() }, found.places.map { task -> task.id })
            assertEquals(query, it.get("open").jsonArray.map { id -> id.string() }, found.open.map { task -> task.id })
            assertEquals(query, it.get("done").jsonArray.map { id -> id.string() }, found.done.map { task -> task.id })
            assertEquals(query, it.get("excerpts").jsonArray.map { text -> text.string() }, tasks.map { task -> task.searchExcerpt(query) })
        }
    }

    @Test fun changes() = list("changes").forEach {
        val list = listOf(readTask(it.get("task"))!!)
        it.get("start").jsonArray.forEach { to -> assertEquals("$to", readTask(to.get("task")), list.setStart("t1", to.get("to").string()).single()) }
        it.get("due").jsonArray.forEach { to -> assertEquals("$to", readTask(to.get("task")), list.setDue("t1", to.get("to").string()?.let(LocalDate::parse)).single()) }
        it.get("plan").jsonArray.forEach { to -> assertEquals("$to", readTask(to.get("task")), list.plan("t1", to.get("to").string(), LocalDate.parse("2027-01-15")).single()) }
        assertEquals("$it", readTask(it.get("star")), list.toggleStar("t1").single())
        assertEquals("$it", readTask(it.get("add"))!!.copy(id = ""), emptyList<Task>().add(list.single(), list.single().createdAt, 0).single().copy(id = ""))
    }

    @Test fun repeats() = list("repeats").forEach {
        val doneAt = LocalDate.parse(it.text("done")).atTime(12, 0).atZone(ZoneId.systemDefault()).toInstant().toEpochMilli()
        val next = nextTask(Task("t1", "Task", "Note", emptyMap(), it.get("start").string(), it.get("due").string(), it.text("repeat"), true, 1, doneAt, null, "p1", "abc", "x"), "t1-r2")
        val expected = it.get("next").takeUnless { next -> next is JsonNull }
        assertEquals("$it", expected?.let { to -> Task("t1-r2", "Task", "Note", emptyMap(), to.get("start").string(), to.get("due").string(), to.text("repeat"), false, doneAt, null, null, to.text("parent"), to.text("order")) }, next)
    }

    @Test fun lists() {
        val lists = vectors.getValue("lists")
        val today = LocalDate.parse(lists.text("today"))
        var tasks = emptyList<Task>()
        lists.get("steps").jsonArray.forEachIndexed { i, step ->
            val at = "step $i: ${JsonObject(step.jsonObject.filterKeys { it in setOf("op", "id", "before", "after", "parent", "index") })}"
            val before = tasks
            fun id() = step.text("id")
            fun now() = step.get("now").long()!!
            tasks = when (step.text("op")) {
                "start" -> tasks(step.get("changed"))
                "move" -> tasks.move(id(), step.get("before").string(), step.get("after").string(), now()).let {
                    if ("parent" in step.jsonObject) tasks.move(id(), step.get("before").string(), step.get("after").string(), now(), To(step.get("parent").string())) else it
                }
                "parent" -> tasks.setParent(id(), step.get("parent").string(), now())
                "focus" -> tasks.moveInFocus(id(), step.get("index").long()!!.toInt(), today)
                "finish" -> tasks.finishProject(id(), now())
                "remove" -> tasks.remove(id())
                else -> tasks.clearDone()
            }
            if (i > 0) {
                val changed = tasks(step.get("changed")).associateBy { it.id }
                val gone = step.get("gone").jsonArray.map { it.string() }
                assertEquals(at, before.filter { it.id !in gone }.map { changed[it.id] ?: it }, tasks)
                assertEquals(at, step.get("undone").long()!!.toInt(), tasks.undo(before, tasks).size)
            }
            val places = Places(tasks)
            assertEquals(at, step.get("places").toString(), places.sidebar.joinToString(",", "[", "]") { """["${it.task.id}",${it.inArea}]""" })
            assertEquals(at, step.get("counts").jsonObject.mapValues { it.value.long()!!.toInt() }.filterValues { it > 0 }, places.counts(today))
            assertEquals(at, step.get("progress").jsonArray.map { it.get("done").long()!!.toInt() to it.get("total").long()!!.toInt() }, places.sidebar.map { places.progress(it.task.id).let { p -> p.done to p.total } })
            step.get("sections").jsonArray.forEach { of ->
                val view = of.text("view")
                fun shown(key: String, day: String?, place: String?, tasks: List<String?>) = "$key $day $place $tasks"
                assertEquals("$at, $view",
                    of.get("sections").jsonArray.map { shown(it.text("key"), it.get("day").string(), it.get("place").string(), it.get("tasks").jsonArray.map { id -> id.string() }) },
                    places.sections(view, today).map { shown(it.key, it.day?.takeIf { view == View.UPCOMING.key }?.toString(), it.place, it.tasks.map { task -> task.id }) })
            }
        }
        lists.get("keys").jsonArray.forEach { assertEquals("$it", it.jsonArray[2].string(), between(it.jsonArray[0].string()!!, it.jsonArray[1].string())) }
        lists.get("ends").jsonArray.forEach {
            val end = it.jsonArray[1].takeIf { end -> end !is JsonNull }?.let { end -> DayAtEnd(end.text("text"), end.text("day")) }
            assertEquals("$it", end, dayAtEnd(it.jsonArray[0].string()!!, today))
        }
    }

    @Test fun drops() {
        val drops = vectors.getValue("drops")
        val today = LocalDate.parse(drops.text("today"))
        var tasks = tasks(drops.get("tasks"))
        drops.get("steps").jsonArray.forEachIndexed { i, step ->
            fun ids(name: String) = step.get(name).takeUnless { it is JsonNull }?.jsonArray?.map { it.string()!! }
            val list = step.text("list")
            val id = step.text("id")
            val at = "step $i: $id in $list, ${ids("shown")}"
            val places = Places(tasks)
            assertEquals(at, ids("up"), places.stepped(list, id, -1, today))
            assertEquals(at, ids("down"), places.stepped(list, id, 1, today))
            val changed = tasks(step.get("changed")).associateBy { it.id }
            val next = tasks.drop(list, ids("shown")!!, id, today, step.get("now").long()!!, ids("folded")!!.toSet())
            assertEquals(at, tasks.map { changed[it.id] ?: it }, next)
            tasks = step.get("removed").string()?.let(next::remove) ?: next
        }
    }

    @Test fun `undo takes back only what was changed`() {
        val before = listOf(Task("t1", "Task", repeat = "1w", due = "2027-01-15", createdAt = 1), Task("t2", "Other", createdAt = 1))
        val after = before.setDone("t1", true, 5).setStart("t2", SOMEDAY)
        assertEquals(before, after.undo(before, after))
        val since = after.edit("t2", "Changed").edit("t1-r2", "Changed")
        assertEquals(listOf("Changed", "Task", "Changed"), since.undo(before, after).map { it.text })
        assertNull(since.undo(before, after).last().start)
    }

    @Test fun aRecordTooLongForTheHubWaits() {
        fun list(items: Int) = listOf(Task("t1", "Task", checklist = (1..items).associate { "i$it" to "-$it " + "\u6f22".repeat(MAX_ITEM) }, createdAt = 1), Task("t2", "Other", createdAt = 1))
            .let { TaskList(it, startSync(it, "aaaaaaaa")) }
        assertEquals(listOf("t1", "t2"), list(200).outgoing(10).map { it.id })
        assertEquals(listOf("t2"), list(230).outgoing(10).map { it.id })
    }

    @Test fun checklists() {
        var tasks = listOf(Task("t1", "Task", createdAt = 1))
        list("checklists").forEach {
            fun item() = it.text("item")
            tasks = when (it.text("op")) {
                "add" -> tasks.addItems("t1", it.text("text"), it.get("now").long()!!, it.get("random").toString().toDouble(), it.get("removed").jsonArray.map { id -> id.string()!! })
                "tick" -> tasks.tickItem("t1", item(), it.get("done").isTrue())
                "edit" -> tasks.editItem("t1", item(), it.text("text"))
                "move" -> tasks.moveItem("t1", item(), it.get("to").long()!!.toInt())
                else -> listOf(tasks.single().copy(checklist = emptyMap()))
            }
            assertEquals("$it", it.get("checklist").jsonObject.mapValues { item -> item.value.string() }, tasks.single().checklist)
            assertEquals("$it", it.get("items").jsonArray.map { id -> id.string() }, tasks.single().items.map { item -> item.id })
        }
    }

    @Test fun markdown() {
        list("markdown").forEach { case ->
            val (text, lines) = case.jsonArray
            val expected = lines.jsonArray.map { line ->
                Line(
                    LineKind.valueOf(line.text("kind").uppercase()), line.get("line").long()!!.toInt(),
                    line.get("spans").jsonArray.map {
                        fun on(name: String) = it.jsonObject[name] != null
                        Span(it.text("text"), Style(on("bold"), on("italic"), on("strike"), on("code"), it.jsonObject["link"].string()))
                    },
                    line.jsonObject["level"].long()?.toInt(), line.jsonObject["marker"].string(),
                )
            }
            assertEquals(text.string(), expected, parseMarkdown(text.string()!!))
        }
    }

    @Test fun turns() {
        val turns = vectors.getValue("turns")
        val task = readTask(turns.get("task"))!!
        val now = turns.get("now").long()!!
        fun check(name: String, list: List<Task>) = assertEquals(name, turns.get(name).toString(), list.joinToString(",", "[", "]") { """["${it.id}",${!it.open}]""" })
        val done = listOf(task).setDone("t1", true, now)
        val edited = done.edit("t1-r2", "Changed", "")
        check("done", done)
        check("undone", done.setDone("t1", false, 0))
        check("undoneEdited", edited.setDone("t1", false, 0))
        check("undoneLater", done.map { if (it.id == "t1") it.copy(doneAt = now + 9) else it }.setDone("t1", false, 0))
        check("deleted", listOf(task).setDone("t1", true, now, setOf("t1-r2", "t1-r3")))
        check("twice", done.setDone("t1-r2", true, now + 5))
        check("there", edited.setDone("t1", false, 0).setDone("t1", true, now))
    }

    @Test fun files() = list("files").forEach {
        val expected = it.get("read")
        val read = runCatching { readTasks(it.get("file").toString()) }
        if (expected is JsonNull) assertTrue("$it", read.exceptionOrNull() is UnreadableFile)
        else {
            assertEquals("$it", tasks(expected.get("tasks")), read.getOrThrow().tasks)
            assertEquals("$it", expected.get("sync"), read.getOrThrow().sync?.let(::syncJson) ?: JsonNull)
        }
    }

    @Test fun encryption() {
        val crypto = vectors.getValue("crypto")
        val box = Box(crypto.text("key"))
        assertEquals(crypto.text("check"), box.check)
        crypto.get("ids").jsonArray.forEach { assertEquals(it.jsonArray[1].string(), box.hubId(it.jsonArray[0].string()!!)) }
        crypto.get("blobs").jsonArray.forEach {
            val record = it.get("record").jsonObject
            assertEquals(record, box.open(it.text("id"), it.text("blob")))
            assertEquals(record, box.open(it.text("id"), box.seal(record)))
            assertNull(box.open("A" + it.text("id").drop(1), it.text("blob")))
            assertNull(Box(newListKey()).open(it.text("id"), it.text("blob")))
        }
        val (id, blob) = crypto.get("blobs").jsonArray[0].let { it.text("id") to it.text("blob") }
        val other = Base64.getDecoder().decode(blob).also { it[0] = 1 }
        assertNull(box.open(id, Base64.getEncoder().encodeToString(other)))
        assertNull(box.open("x", "AAAA"))
        assertNull(box.open("x", "?"))
    }

    @Test fun stories() = list("stories").forEachIndexed { s, story ->
        val devices = mutableMapOf<Long, TaskList>()
        story.jsonArray.forEachIndexed { i, step ->
            val op = step.text("op")
            val at = "story $s, step $i ($op)"
            val device = step.get("device").long()!!
            val now = devices[device]
            val sync = now?.sync
            if (op == "outgoing") {
                val expected = step.get("records").jsonArray
                val records = now!!.outgoing(100).sortedBy { it.id }
                assertEquals(at, expected.map { it.get("record") }, records.map { it.record })
                assertEquals(at, expected.map { it.get("base").long() to it.text("revision") }, records.map { it.base to it.revision })
                return@forEachIndexed
            }
            val next = when (op) {
                "start" -> tasks(step.get("tasks")).let { TaskList(it, startSync(it, step.text("name"))) }
                "change" -> tasks(step.get("tasks")).let { TaskList(it, sync!!.changed(now.tasks, it, step.get("now").long()!!)) }
                "connect" -> now!!.copy(sync = sync!!.connected(step.text("epoch")))
                "merge" -> now!!.merge(changes(step.get("changes")))
                "sent" -> now!!.copy(sync = sync!!.sent(step.get("acks").jsonArray.map { Ack(it.text("id"), it.get("seq").long()!!, it.text("revision")) }))
                else -> error(op)
            }
            val after = step.get("after")
            assertEquals(at, tasks(after.get("tasks")), next.tasks)
            assertEquals(at, after.get("sync"), syncJson(next.sync!!))
            assertEquals(at, next, readTasks(writeTasks(next)))
            devices[device] = next
        }
        assertTrue(devices.isNotEmpty())
    }

    @Test fun `a file it can't read completely is refused`() {
        val good = JsonObject(mapOf("version" to JsonPrimitive(2), "tasks" to JsonArray(listOf(taskJson(Task("t1", "Task", createdAt = 1))))))
        assertEquals("Task", readTasks(good.toString()).tasks.single().text)
        for (bad in listOf("{", "[]", """{"version":6,"tasks":[]}""", """{"version":2}""", """{"version":3,"tasks":[]}""", good.toString().replace("\"Task\"", "\" Task\""))) {
            assertTrue(bad, runCatching { readTasks(bad) }.exceptionOrNull() is UnreadableFile)
        }
        assertTrue(readTasks("").tasks.isEmpty())
    }

    @Test fun `changing nothing keeps the same list`() {
        val tasks = emptyList<Task>().add(Task("", "Task", createdAt = 0), 1_800_000_000_000, 5)
        assertTrue(tasks === tasks.edit("${tasks[0].id}x", "New"))
        assertTrue(tasks === tasks.edit(tasks[0].id, " ", ""))
        assertTrue(tasks === tasks.clearDone())
        assertTrue(taskId.matches(tasks[0].id))
    }
}
