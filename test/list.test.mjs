// Unit tests for list.js, the task list's keyboard and selection rules.
// Run: node --test test/
process.env.TZ = "Europe/Berlin"

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import vm from "node:vm"

// QML JavaScript libraries: drop their pragma and imports and run them as
// scripts, with what they import as globals.
const load = (name, imports) => {
  const context = vm.createContext(imports)
  vm.runInContext(readFileSync(new URL(`../${name}`, import.meta.url), "utf8").replace(/^\.pragma library\s*$/m, "").replace(/^\.import .*$/gm, ""), context)
  return context
}
const T = load("tasks.js", {})
const P = load("places.js", { Tasks: T })
const F = load("tasksfile.js", { Tasks: T, Places: P, Sync: load("sync.js", { Tasks: T }) })
const L = load("list.js", { Tasks: T, Places: P })

// Values from the script contexts have their prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value))

const NOW = new Date(2026, 10, 14, 9, 30).getTime() // Sat 14 Nov 2026, 09:30
const TODAY = "2026-11-14"

function task(over) {
  return { id: "a", text: "Task", description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: 1, doneAt: null, kind: null, parent: null, order: null, focusOrder: null, ...over }
}

// Focus shows a, b, c; Upcoming u; Done d.
const TASKS = [
  task({ id: "a", text: "Renew passport", starred: true, createdAt: 1 }),
  task({ id: "b", text: "Call the dentist", due: TODAY, createdAt: 2 }),
  task({ id: "c", text: "Review the notes", start: TODAY, createdAt: 3 }),
  task({ id: "u", text: "Pay the rent", due: "2026-12-01", createdAt: 3 }),
  task({ id: "d", text: "Water the plants", due: TODAY, starred: true, createdAt: 4, doneAt: NOW - 1000 })
]

// TaskStore without the file: the same changes.
function fakeStore(tasks) {
  const store = { tasks, sync: null, today: TODAY }
  for (const name of Object.keys(F.CHANGES)) {
    store[name] = (...args) => {
      const next = F.change(store, name, args, { now: NOW, today: TODAY, random: 0.5 })
      if (next === store) return name === "add" ? "" : false
      Object.assign(store, next)
      return name === "add" ? store.tasks[0].id : true
    }
  }
  return store
}

// TaskView, as far as the rules see it: the rows shown, the typed task's
// text, whether a task is open.
function view(surface, tasks = TASKS, list = "focus") {
  const v = { surface, narrow: false, store: fakeStore(tasks), state: { ...L.initial(), list }, typed: "", query: "", description: "", taskOpen: false }
  v.rows = () => L.shownRows({ surface: v.surface, list: v.state.list, searching: v.state.searching, query: v.query }, v.store.tasks, TODAY)
  v.shows = () => plain(v.rows()).map((r) => r.kind === "task" ? r.key : r.kind === "heading" ? `# ${r.task.text}` : `${r.title}:`)
  v.typedTask = () => plain(L.typedTask(v.state, v.surface, v.store.tasks, TODAY))
  v.send = (event) => {
    const result = L.step(v.state, event, {
      surface: v.surface, narrow: v.narrow, rows: v.rows(), query: v.query, typed: v.typed,
      description: v.description, taskOpen: v.taskOpen, store: v.store
    })
    if (!result) return null
    v.state = result.state
    const effects = plain(result.effects)
    if (effects.openTask) v.taskOpen = true
    if (effects.hideTask) v.taskOpen = false
    if (effects.clearTyped) v.typed = v.description = ""
    if (effects.clearSearch) v.query = ""
    return effects
  }
  // Drags a row to this place among the others, and lets go.
  v.drop = (id, to, list = v.state.list) => {
    const rows = list === "sidebar" ? L.sidebarPlaces(v.store.tasks, v.state.folded, v.state.list).map((p) => p.task.id) : v.rows().map((r) => r.key)
    const shown = rows.filter((k) => k !== id)
    shown.splice(to, 0, id)
    return v.send({ type: "drop", list, shown, id })
  }
  v.key = (name, from = "title") => v.send({ type: "key", name, from })
  v.choices = (query = "") => plain(L.choices(v.state.chooser, v.state, v.store.tasks, query)).map((c) => "  ".repeat(c.depth) + c.text)
  v.choose = (key) => v.send({ type: "chosen", key, text: "" })
  v.name = (text) => v.send({ type: "chosen", key: "", text })
  v.add = (text) => {
    v.typed = text
    return v.send({ type: "submit" })
  }
  v.find = (id) => plain(T.findTask(v.store.tasks, id))
  return v
}

test("every surface opens on Focus, one flat list", () => {
  assert.deepEqual(view("window").shows(), ["a", "b", "c"])
  assert.deepEqual(view("dropdown").shows(), ["a", "b", "c"])
})

test("Up and Down select tasks in list order; Up from the first goes back to the typed task", () => {
  const v = view("window")
  assert.deepEqual(v.key("Down"), { reveal: "a" })
  v.key("Down")
  v.key("Down")
  assert.equal(v.state.selectedId, "c")
  v.key("Down")
  assert.equal(v.state.selectedId, "c")
  v.key("Up")
  v.key("Up")
  assert.equal(v.state.selectedId, "a")
  v.key("Up")
  assert.equal(v.state.selectedId, "")
})

test("in the typed task's description, Up and Down stay with the text", () => {
  const v = view("window")
  assert.equal(v.key("Down", "description"), null)
  assert.equal(v.state.selectedId, "")
})

test("Enter with nothing typed opens the selected task, only from the title field", () => {
  const v = view("window")
  v.key("Down")
  // After adding a typed task, the field passes Enter on: no task opens.
  assert.equal(v.key("Enter", "other"), null)
  v.typed = "Buy milk"
  assert.equal(v.key("Enter"), null)
  v.typed = " "
  assert.deepEqual(v.key("Enter"), { openTask: "a" })
})

test("Ctrl+K searches all tasks, and Esc goes back step by step", () => {
  for (const surface of ["window", "dropdown"]) {
    const v = view(surface)
    v.typed = "Half a task"
    v.key("Down")
    assert.deepEqual(v.key("Ctrl+K"), { hideTask: true, focus: "search", scrollTop: true })
    assert.equal(v.state.selectedId, "")
    v.query = "the"
    // Enter opens the first one found, the arrow keys select.
    assert.deepEqual(v.key("Enter", "search"), { openTask: "b" })
    assert.deepEqual(v.key("Escape", "other"), { hideTask: true, focus: "search" })
    for (let i = 0; i < 4; i++) v.key("Down", "search")
    assert.equal(v.state.selectedId, "d")
    assert.deepEqual(v.key("Enter", "search"), { openTask: "d" })
    // Again from an opened task: back to the search.
    assert.deepEqual(v.key("Ctrl+K", "other"), { hideTask: true, focus: "search" })
    v.key("Escape", "search")
    assert.deepEqual([v.state.selectedId, v.state.searching], ["", true])
    assert.deepEqual(v.key("Escape", "search"), { hideTask: true, focus: "new", scrollTop: true, clearSearch: true })
    assert.deepEqual([v.state.searching, v.query, v.typed], [false, "", "Half a task"])
  }
  assert.equal(view("add").key("Ctrl+K"), null)
})

test("in a search, keys act on the selected task and never on the typed one", () => {
  const v = view("window")
  v.key("Ctrl+K")
  v.query = "dentist"
  assert.deepEqual(v.key("Ctrl+F", "search"), {})
  assert.deepEqual(v.key("Ctrl+D", "search"), {})
  assert.equal(v.state.newStarred, false)
  assert.deepEqual(v.key("Enter", "search"), { openTask: "b" })
  v.key("Escape", "other")
  v.key("Ctrl+F", "search")
  assert.equal(v.find("b").starred, true)
  assert.equal(v.key("Ctrl+D", "search").picker.target, "b")
  v.key("Ctrl+Enter", "search")
  assert.equal(v.find("b").doneAt, NOW)
})

test("when the opened task is deleted elsewhere, typing goes on where it was", () => {
  const v = view("window")
  assert.equal(v.send({ type: "taskClosed" }).focus, "new")
  v.key("Ctrl+K")
  assert.equal(v.send({ type: "taskClosed" }).focus, "search")
})

test("another list or opening the drop-down again ends the search", () => {
  const v = view("window")
  v.key("Ctrl+K")
  v.query = "x"
  assert.deepEqual(v.send({ type: "list", list: "inbox" }), { clearSearch: true, scrollTop: true, hideTask: true, focus: "new" })
  v.key("Ctrl+K")
  v.key("Alt+6", "search")
  assert.deepEqual([v.state.searching, v.state.list], [false, "done"])
  v.key("Ctrl+K")
  assert.equal(v.send({ type: "reset" }).focus, "new")
  assert.equal(v.state.searching, false)
})

test("typing in the typed task's title or description unselects the task", () => {
  const v = view("window")
  v.key("Down")
  v.send({ type: "typed" })
  assert.equal(v.state.selectedId, "")
})

test("Ctrl+D picks the selected task's due date, else the typed task's", () => {
  const v = view("window")
  v.key("Down")
  v.key("Down")
  assert.deepEqual(v.key("Ctrl+D"), { hideTask: true, focus: "new", picker: { target: "b", field: "due", current: TODAY } })
  // It leaves Focus: the next one is selected, and a notice says where it is.
  assert.deepEqual(v.send({ type: "picked", date: "2026-11-20" }), { notice: { text: "Moved to Upcoming", list: "upcoming", id: "b" }, reveal: "c" })
  assert.equal(v.find("b").due, "2026-11-20")
  assert.equal(v.state.selectedId, "c")
  // In a list that still has it, it stays selected.
  v.send({ type: "list", list: "upcoming" })
  v.key("Down")
  v.key("Ctrl+D")
  assert.deepEqual(v.send({ type: "picked", date: "2026-12-20" }), { reveal: "b" })

  v.send({ type: "typed" })
  assert.deepEqual(v.key("Ctrl+D").picker, { target: "", field: "due", current: "" })
  assert.deepEqual(v.send({ type: "picked", date: "2026-11-30" }), {})
  assert.equal(v.state.newDue, "2026-11-30")
  assert.deepEqual(v.key("Ctrl+D").picker, { target: "", field: "due", current: "2026-11-30" })
})

test("a done task keeps its due date and star", () => {
  const v = view("window")
  v.key("Alt+6")
  v.key("Down")
  assert.equal(v.state.selectedId, "d")
  assert.deepEqual(v.key("Ctrl+D"), { hideTask: true, focus: "new" })
  assert.deepEqual(v.send({ type: "pickDate", field: "due", id: "d" }), {})
  assert.deepEqual(v.key("Ctrl+F"), { hideTask: true, focus: "new" })
  assert.equal(v.find("d").starred, true)
})

test("Ctrl+F stars or unstars the selected task, else the typed task", () => {
  const v = view("window")
  v.key("Down")
  v.key("Down")
  assert.equal(v.key("Ctrl+F").reveal, "b")
  assert.equal(v.find("b").starred, true)
  v.key("Ctrl+F")
  assert.equal(v.find("b").starred, false)

  v.send({ type: "typed" })
  v.key("Ctrl+F")
  assert.equal(v.state.newStarred, true)
  v.send({ type: "starNew" })
  assert.equal(v.state.newStarred, false)
})

test("Ctrl+D and Ctrl+F while writing the description return to it", () => {
  const v = view("window")
  v.typed = "Buy milk"
  assert.deepEqual(v.send({ type: "describe" }), { focus: "description" })
  v.description = "2 litres"
  assert.equal(v.key("Ctrl+F", "description").focus, "new")
  // TaskView focuses the description for "new" while it is open.
  assert.equal(v.state.describing, true)
  // Leaving it closes it only when it is empty.
  assert.equal(v.send({ type: "descriptionLeft", empty: false }), null)
  v.send({ type: "descriptionLeft", empty: true })
  assert.equal(v.state.describing, false)
})

test("Esc goes back from an opened task or the shortcuts, else unselects, else asks to close", () => {
  const v = view("window")
  v.key("Down")
  v.key("Enter")
  assert.equal(v.taskOpen, true)
  assert.deepEqual(v.key("Escape", "other"), { hideTask: true, focus: "new" })
  // Back from the task, it stays selected.
  assert.equal(v.state.selectedId, "a")
  assert.deepEqual(v.key("Escape"), {})
  assert.equal(v.state.selectedId, "")
  assert.deepEqual(v.key("Escape"), { close: true })

  assert.deepEqual(v.key("Ctrl+?"), { focus: "shortcuts" })
  assert.equal(v.state.shortcutsShown, true)
  // The arrow keys belong to the box while it is open.
  assert.equal(v.key("Down", "other"), null)
  v.key("Escape", "other")
  assert.equal(v.state.shortcutsShown, false)
  v.send({ type: "shortcuts" })
  assert.deepEqual(v.send({ type: "shortcuts" }), { hideTask: true, focus: "new" })
})

test("Alt+1 to Alt+6 go to the lists of the sidebar; the drop-down has only Focus", () => {
  const v = view("window")
  v.key("Down")
  assert.deepEqual(v.key("Alt+6"), { hideTask: true, focus: "new", scrollTop: true })
  assert.equal(v.state.list, "done")
  assert.deepEqual([1, 2, 3, 4, 5].map((n) => { v.key(`Alt+${n}`); return v.state.list }), ["inbox", "focus", "upcoming", "anytime", "someday"])
  assert.equal(v.key("Alt+5").scrollTop, undefined)

  const d = view("dropdown")
  for (const name of ["Alt+1", "Alt+3", "Alt+6", "Alt+Shift+Down", "Ctrl+N", "Ctrl+M"]) assert.equal(d.key(name), null, name)
  assert.equal(d.key("Alt+2").focus, "new")
  assert.equal(d.state.list, "focus")
})

test("a click on a task opens and selects it; another list unselects", () => {
  const v = view("window")
  assert.deepEqual(v.send({ type: "open", id: "c" }), { openTask: "c" })
  assert.equal(v.state.selectedId, "c")
  v.send({ type: "back" })
  assert.equal(v.send({ type: "list", list: "done" }).scrollTop, true)
  assert.equal(v.state.selectedId, "")
  assert.equal(v.send({ type: "list", list: "done" }).scrollTop, undefined)
})

test("Ctrl+Enter finishes the selected task and selects the next one", () => {
  const v = view("window")
  v.key("Down")
  v.key("Down")
  assert.deepEqual(v.key("Ctrl+Enter"), { hideTask: true, focus: "new", reveal: "c" })
  assert.equal(v.find("b").doneAt, NOW)
  assert.equal(v.state.selectedId, "c")
  // The last one: the one above it. Then the only one.
  v.key("Ctrl+Enter")
  assert.equal(v.state.selectedId, "a")
  v.key("Ctrl+Enter")
  assert.equal(v.state.selectedId, "")
  assert.deepEqual(v.shows(), [])
  assert.equal(v.key("Ctrl+Enter"), null)

  v.key("Alt+6")
  v.key("Down")
  const id = v.state.selectedId
  v.key("Ctrl+Enter")
  assert.equal(v.find(id).doneAt, null)
})

test("a row's star, tick, and bin do what the keys do, on their own row", () => {
  const click = (v, action, id) => v.send({ type: "act", action, id })
  const v = view("window")
  v.key("Down")
  v.key("Down")
  // The row leaves Focus: it says where to. The selected one stays selected.
  assert.deepEqual(click(v, "star", "a"), { notice: { text: "Moved to Inbox", list: "inbox", id: "a" } })
  assert.equal(v.state.selectedId, "b")
  // It stays in the list, or nothing changes.
  assert.deepEqual(click(v, "star", "c"), {})
  assert.equal(v.find("c").starred, true)
  assert.equal(click(v, "star", "d"), null)

  assert.deepEqual(click(v, "finish", "c"), {})
  assert.deepEqual([v.find("c").doneAt, v.state.selectedId], [NOW, "b"])
  click(v, "reopen", "c")
  assert.equal(v.find("c").doneAt, null)
  // The selected one: the next is selected.
  assert.deepEqual(click(v, "finish", "b"), { reveal: "c" })
  assert.equal(v.state.selectedId, "c")
  click(v, "star", "a")
  assert.deepEqual(click(v, "delete", "c"), { reveal: "a" })
  assert.deepEqual([v.find("c"), v.state.selectedId], [null, "a"])

  // Unstarred while selected. The drop-down can't show other lists.
  const d = view("dropdown")
  d.key("Down")
  assert.deepEqual(click(d, "star", "a"), { notice: { text: "Moved to Inbox", list: "", id: "a" }, reveal: "b" })
})

test("Ctrl+Enter finishes an opened task, but in the typed task's description it adds that one", () => {
  const v = view("window")
  v.send({ type: "open", id: "a" })
  assert.equal(v.key("Ctrl+Enter", "description"), null)
  v.key("Ctrl+Enter", "other")
  assert.equal(v.taskOpen, false)
  assert.equal(v.find("a").doneAt, NOW)
})

test("Ctrl+S picks the start date, as Ctrl+D the due date", () => {
  const v = view("window", TASKS, "inbox")
  assert.deepEqual(v.key("Ctrl+S").picker, { target: "", field: "start", current: "" })
  v.send({ type: "picked", date: "2026-12-01" })
  assert.deepEqual(v.key("Ctrl+D").picker, { target: "", field: "due", current: "" })
  v.add("Tax return")
  const id = v.store.tasks[0].id
  assert.deepEqual([v.find(id).start, v.find(id).due, v.state.newStart], ["2026-12-01", null, null])

  v.send({ type: "pickDate", field: "start", id })
  v.send({ type: "picked", date: "" })
  assert.equal(v.find(id).start, null)
})

test("Ctrl+R sets how often a task repeats, and finishing it adds the next one", () => {
  const v = view("window")
  v.key("Ctrl+D")
  v.send({ type: "picked", date: TODAY })
  assert.deepEqual(v.key("Ctrl+R").picker, { target: "", field: "repeat", current: "" })
  v.send({ type: "picked", date: "1w" })
  v.typed = "Water the plants"
  v.send({ type: "submit" })
  const id = v.store.tasks[0].id
  assert.deepEqual([v.find(id).repeat, v.state.newRepeat], ["1w", ""])

  v.state.selectedId = id
  assert.equal(v.key("Ctrl+R").picker.current, "1w")
  v.key("Ctrl+Enter")
  assert.equal(v.find(id + "-r2").due, T.addDays(TODAY, 7))
})

test("the typed task leaves Someday with a star or a due date", () => {
  const pick = (v, key, date) => { v.key(key); v.send({ type: "picked", date }) }
  const typed = (v) => { const t = v.typedTask(); return [t.start, t.due, t.starred] }
  const v = view("window", TASKS, "inbox")
  pick(v, "Ctrl+D", "2026-12-01")
  v.key("Ctrl+F")
  pick(v, "Ctrl+S", "someday")
  assert.deepEqual(typed(v), ["someday", "", false])
  v.key("Ctrl+F")
  assert.deepEqual(typed(v), ["", "", true])
  pick(v, "Ctrl+S", "someday")
  pick(v, "Ctrl+D", "2026-12-01")
  assert.deepEqual(typed(v), ["", "2026-12-01", false])

  // Also when the list set it.
  const s = view("window", TASKS, "someday")
  assert.deepEqual(typed(s), ["someday", "", false])
  s.key("Ctrl+F")
  assert.deepEqual(typed(s), ["", "", true])
  s.key("Ctrl+F")
  assert.deepEqual(typed(s), ["someday", "", false])
})

test("quick add is only the field: Ctrl+D, Ctrl+F, and Esc act on the typed task", () => {
  // The drop-down and quick add are one view; a task selected in the
  // drop-down is not selected in quick add.
  const v = view("dropdown")
  v.key("Down")
  assert.equal(v.state.selectedId, "a")
  v.surface = "add"
  v.key("Ctrl+F")
  assert.equal(v.state.newStarred, true)
  assert.equal(v.find("a").starred, true)
  assert.equal(v.key("Ctrl+D").picker.target, "")
  for (const name of ["Alt+1", "Alt+2", "Alt+Up", "Ctrl+?", "Ctrl+N", "Up", "Down", "Enter"]) assert.equal(v.key(name), null, name)
  assert.deepEqual(v.key("Escape"), { close: true })
})

test("adding the typed task saves its description, due date, and star, then empties it", () => {
  const v = view("window")
  v.key("Ctrl+D")
  v.send({ type: "picked", date: "2026-12-24" })
  v.key("Ctrl+F")
  v.send({ type: "describe" })
  v.typed = "Buy presents"
  v.description = "For the family"
  const effects = v.send({ type: "submit" })
  const id = v.store.tasks[0].id
  // Starred, it is in Focus.
  assert.deepEqual(effects, { focus: "title", clearTyped: true, reveal: id, added: id })
  assert.deepEqual(v.find(id), { ...v.find(id), text: "Buy presents", description: "For the family", due: "2026-12-24", starred: true })
  assert.deepEqual([v.state.newDue, v.state.newStarred, v.state.describing], ["", false, false])
  assert.equal(v.typed, "")
})

test("nothing typed adds nothing", () => {
  const v = view("window")
  v.typed = "   "
  assert.equal(v.send({ type: "submit" }), null)
  assert.equal(v.store.tasks.length, TASKS.length)
})

test("a new task goes into the list shown, unless something else is chosen", () => {
  const added = (list, choose = () => {}) => {
    const v = view("window", PLACES, list)
    choose(v)
    const effects = v.add("New")
    const { id, start, parent } = v.store.tasks[0]
    assert.equal(v.state.list, list)
    assert.equal(effects.reveal === id, v.shows().includes(id))
    return [start, parent, effects.notice?.text ?? ""]
  }
  assert.deepEqual(added("inbox"), [null, null, ""])
  assert.deepEqual(added("focus"), [TODAY, null, ""])
  assert.deepEqual(added("upcoming"), ["2026-11-15", null, ""])
  assert.deepEqual(added("anytime"), [null, null, "Added to Inbox"])
  assert.deepEqual(added("someday"), ["someday", null, ""])
  assert.deepEqual(added("done"), [null, null, "Added to Inbox"])
  assert.deepEqual(added("trip"), [null, "trip", ""])
  assert.deepEqual(added("home"), [null, "home", ""])

  const pick = (key, date) => (v) => { v.key(key); v.send({ type: "picked", date }) }
  const place = (id) => (v) => { v.key("Ctrl+L"); v.choose(id) }
  assert.deepEqual(added("focus", pick("Ctrl+S", "")), [null, null, "Added to Inbox"])
  assert.deepEqual(added("focus", place("trip")), [TODAY, "trip", ""])
  assert.deepEqual(added("inbox", place("pack")), [null, "pack", "Added to Trip"])
  assert.deepEqual(added("trip", place("")), [null, null, "Added to Inbox"])
})

test("what the list sets follows to another list, what was chosen stays", () => {
  const v = view("window", PLACES)
  v.key("Alt+3")
  assert.equal(v.typedTask().start, "2026-11-15")
  v.key("Ctrl+S")
  v.send({ type: "picked", date: "2026-12-01" })
  v.key("Alt+2")
  assert.equal(v.typedTask().start, "2026-12-01")
  // Added, the next task goes by the list again.
  v.add("One")
  assert.equal(v.typedTask().start, TODAY)
})

test("the drop-down adds to Focus and says where a task without a day went; quick add sets nothing", () => {
  const d = view("dropdown")
  assert.equal(d.typedTask().start, TODAY)
  assert.equal(d.add("Today").reveal, d.store.tasks[0].id)
  d.key("Ctrl+S")
  d.send({ type: "picked", date: "" })
  assert.deepEqual(d.add("Thought").notice, { text: "Added to Inbox", list: "", id: d.store.tasks[0].id })

  const v = view("add")
  const id = "t" + Math.floor(NOW).toString(36) + Math.floor(0.5 * 1679616).toString(36)
  assert.deepEqual(v.add("Quick task"), { focus: "title", clearTyped: true, added: id })
  assert.deepEqual([v.find(id).start, v.find(id).parent], [null, null])
})

// ---- areas, projects, and headings ----

// Trip has a heading Pack; the area Home has the project Attic, Work nothing.
const PLACES = [
  task({ id: "trip", text: "Trip", kind: "project", createdAt: 1 }),
  task({ id: "home", text: "Home", kind: "area", createdAt: 2 }),
  task({ id: "attic", text: "Attic", kind: "project", parent: "home", createdAt: 3 }),
  task({ id: "work", text: "Work", kind: "area", createdAt: 4 }),
  task({ id: "pack", text: "Pack", kind: "heading", parent: "trip", createdAt: 5 }),
  task({ id: "later", text: "Later", kind: "heading", parent: "trip", createdAt: 6 }),
  task({ id: "ferry", text: "Book the ferry", parent: "trip", createdAt: 7 }),
  task({ id: "cabin", text: "Find a cabin", parent: "trip", createdAt: 8 }),
  task({ id: "socks", text: "Warm socks", parent: "pack", createdAt: 9 }),
  task({ id: "shelf", text: "Fix the shelf", parent: "home", createdAt: 10 }),
  task({ id: "lamp", text: "Buy a lamp", parent: "home", createdAt: 11 }),
  task({ id: "idea", text: "Photo book", createdAt: 12 })
]

test("an area shows its projects, then its tasks; a project its headings, also empty ones", () => {
  assert.deepEqual(view("window", PLACES, "home").shows(), ["Projects:", "attic", "Tasks:", "shelf", "lamp"])
  assert.deepEqual(view("window", PLACES, "trip").shows(), ["ferry", "cabin", "# Pack", "socks", "# Later"])
  assert.deepEqual(view("window", PLACES, "anytime").shows(), ["Trip:", "ferry", "cabin", "socks", "Home:", "shelf", "lamp"])
  // A list that is gone, such as one deleted on another device.
  assert.equal(L.shownList("gone", PLACES), "focus")
})

test("every row has its own key, also in an area named like a section", () => {
  const tasks = [task({ id: "projects", text: "Work", kind: "area" }), task({ id: "site", text: "Site", kind: "project", parent: "projects" }), task({ id: "header", text: "Call", parent: "projects" })]
  const v = view("window", tasks, "projects")
  assert.deepEqual(v.shows(), ["Projects:", "site", "Tasks:", "header"])
  const keys = v.rows().map((r) => r.key)
  assert.equal(new Set(keys).size, keys.length)
})

test("the sidebar's lists are reached one after the other, folded projects are not", () => {
  const v = view("window", PLACES, "someday")
  const down = () => { v.key("Alt+Shift+Down"); return v.state.list }
  assert.deepEqual([down(), down(), down(), down(), down(), down()], ["trip", "home", "attic", "work", "done", "done"])
  v.send({ type: "fold", id: "home" })
  v.send({ type: "list", list: "home" })
  assert.equal(down(), "work")
  v.key("Alt+Shift+Up")
  assert.equal(v.state.list, "home")
  // The project shown stays in the sidebar.
  assert.deepEqual(plain(L.sidebarPlaces(PLACES, ["home"], "attic")).map((p) => p.task.id), ["trip", "home", "attic", "work"])
})

test("in a narrow window, Ctrl+B opens the sidebar, and the arrow keys go through it", () => {
  const v = view("window", PLACES)
  v.narrow = true
  v.key("Ctrl+B")
  v.key("Down")
  assert.deepEqual([v.state.sidebarShown, v.state.list], [true, "upcoming"])
  v.key("Enter")
  assert.equal(v.state.sidebarShown, false)
  v.key("Ctrl+B")
  v.send({ type: "list", list: "trip" })
  assert.equal(v.state.sidebarShown, false)
  v.key("Ctrl+B")
  v.key("Escape")
  assert.equal(v.state.sidebarShown, false)
})

test("in a wide window, Ctrl+B hides the sidebar and changes nothing else", () => {
  const v = view("window", PLACES, "trip")
  v.state.selectedId = "ferry"
  v.taskOpen = true
  const before = plain(v.state)
  assert.deepEqual(plain(v.key("Ctrl+B")), {})
  assert.deepEqual(plain(v.state), { ...before, sidebarHidden: true })
  v.taskOpen = false
  v.key("Alt+1")
  assert.deepEqual([v.state.list, v.state.sidebarHidden], ["inbox", true])
  // Narrow, it opens over the list, and hidden stays as it was.
  v.narrow = true
  v.key("Ctrl+B")
  assert.deepEqual([v.state.sidebarShown, v.state.sidebarHidden], [true, true])
  v.narrow = false
  v.send({ type: "sidebar" })
  assert.deepEqual([v.state.sidebarShown, v.state.sidebarHidden], [false, false])
})

test("Alt+Up and Alt+Down move the selected task, in a project also between headings", () => {
  const v = view("window", PLACES, "trip")
  v.state.selectedId = "ferry"
  assert.equal(v.key("Alt+Down").reveal, "ferry")
  assert.deepEqual(v.shows(), ["cabin", "ferry", "# Pack", "socks", "# Later"])
  v.key("Alt+Down")
  assert.deepEqual([v.shows(), v.find("ferry").parent], [["cabin", "# Pack", "ferry", "socks", "# Later"], "pack"])
  v.key("Alt+Down")
  v.key("Alt+Down")
  assert.deepEqual([v.shows(), v.find("ferry").parent], [["cabin", "# Pack", "socks", "# Later", "ferry"], "later"])
  assert.deepEqual(v.key("Alt+Down"), {})
  for (let i = 0; i < 4; i++) v.key("Alt+Up")
  assert.deepEqual([v.shows(), v.find("ferry").parent], [["ferry", "cabin", "# Pack", "socks", "# Later"], "trip"])
  // Not from a description, not in an opened task, whose items it moves.
  assert.equal(v.key("Alt+Down", "notes"), null)
  v.key("Enter")
  assert.equal(v.key("Alt+Down", "other"), null)
})

test("a heading moves with its tasks, and Enter asks for its name", () => {
  const v = view("window", PLACES, "trip")
  v.state.selectedId = "pack"
  v.key("Alt+Down")
  assert.deepEqual(v.shows(), ["ferry", "cabin", "# Later", "# Pack", "socks"])
  v.key("Alt+Down")
  assert.deepEqual(v.shows(), ["ferry", "cabin", "# Later", "# Pack", "socks"])
  v.key("Alt+Up")
  assert.deepEqual(v.shows(), ["ferry", "cabin", "# Pack", "socks", "# Later"])
  assert.equal(v.key("Enter").chooser, true)
  v.name("Luggage")
  assert.equal(v.find("pack").text, "Luggage")
})

test("Focus, the inbox, and an area have an order made by hand, the other lists do not", () => {
  const v = view("window")
  assert.deepEqual(v.drop("c", 0), { reveal: "c" })
  assert.deepEqual(v.shows(), ["c", "a", "b"])
  v.state.selectedId = "c"
  v.key("Alt+Down")
  assert.deepEqual(v.shows(), ["a", "c", "b"])
  assert.equal(v.drop("c", 1), null)

  // Tasks stay below the projects of an area.
  const h = view("window", PLACES, "home")
  h.drop("lamp", 0)
  assert.deepEqual(h.shows(), ["Projects:", "attic", "Tasks:", "lamp", "shelf"])
  h.state.selectedId = "attic"
  h.key("Alt+Down")
  assert.deepEqual(h.shows(), ["Projects:", "attic", "Tasks:", "lamp", "shelf"])

  const movable = (list, searching = false) => L.movable({ surface: "window", list, searching, query: "" }, PLACES)
  assert.deepEqual(["inbox", "focus", "upcoming", "anytime", "someday", "done", "trip", "home"].filter((l) => movable(l)),
    ["inbox", "focus", "someday", "trip", "home"])
  assert.equal(movable("inbox", true), false)
})

test("a project dragged in the sidebar goes into the area above it", () => {
  const v = view("window", PLACES)
  const sidebar = () => plain(L.sidebarPlaces(v.store.tasks, v.state.folded, v.state.list)).map((p) => (p.inArea ? "- " : "") + p.task.id)
  v.drop("trip", 2, "sidebar")
  assert.deepEqual(sidebar(), ["home", "- attic", "- trip", "work"])
  v.drop("attic", 3, "sidebar")
  assert.deepEqual(sidebar(), ["home", "- trip", "work", "- attic"])
  v.drop("trip", 0, "sidebar")
  assert.deepEqual([sidebar(), v.find("trip").parent], [["trip", "home", "work", "- attic"], null])
})

test("Ctrl+L moves the selected task to an area, a project, or a heading", () => {
  const v = view("window", PLACES, "inbox")
  v.key("Down")
  assert.deepEqual(v.key("Ctrl+L"), { hideTask: true, focus: "new", chooser: true })
  assert.deepEqual(v.choices(), ["Inbox", "Trip", "  Pack", "  Later", "Home", "  Attic", "Work"])
  // Also found by what it is in, but the name itself comes first.
  assert.deepEqual(v.choices("home"), ["Home", "  Attic"])
  assert.deepEqual(v.choices("trip pa"), ["  Pack"])
  assert.equal(L.firstChoice(L.choices(v.state.chooser, v.state, v.store.tasks, "att"), "att"), 0)
  assert.deepEqual(v.choose("pack").notice, { text: "Moved to Trip", list: "trip", id: "idea" })
  assert.equal(v.find("idea").parent, "pack")
  // The notice leads there.
  v.send({ type: "show", list: "trip", id: "idea" })
  assert.deepEqual([v.state.list, v.state.selectedId], ["trip", "idea"])
  v.key("Ctrl+L")
  v.choose("")
  assert.deepEqual(plain(P.sections(v.store.tasks, "inbox", TODAY))[0].tasks.map((t) => t.id), ["idea"])
})

test("rows name their area or project where the list does not", () => {
  const note = (list, id, searching = false) => L.placeNote({ task: T.findTask(PLACES, id) }, { surface: "window", list, searching, query: "" }, PLACES)
  assert.equal(note("focus", "socks"), "Trip")
  assert.equal(note("done", "attic"), "Home")
  assert.equal(note("focus", "idea"), "")
  assert.deepEqual([note("anytime", "socks"), note("trip", "socks"), note("trip", "socks", true)], ["", "", "Trip"])
})

test("Ctrl+N adds projects, areas, and headings, and goes there", () => {
  const v = view("window", PLACES, "home")
  v.key("Ctrl+N")
  assert.deepEqual(v.choices(), ["New project", "New area"])
  v.choose("project")
  assert.equal(L.chooserTitle(v.state.chooser, v.store.tasks), "New project in Home")
  assert.equal(v.name("  "), null)
  v.key("Ctrl+N")
  v.choose("project")
  v.name("Garden")
  const garden = v.store.tasks[0]
  assert.deepEqual([garden.kind, garden.parent, v.state.list], ["project", "home", garden.id])
  v.key("Ctrl+N")
  assert.deepEqual(v.choices(), ["New project", "New area", "New heading"])
  v.choose("heading")
  v.name("Spring")
  assert.deepEqual([v.store.tasks[0].parent, v.state.selectedId, v.shows()], [garden.id, v.store.tasks[0].id, ["# Spring"]])
  v.key("Ctrl+N")
  v.choose("area")
  v.name("Club")
  assert.deepEqual([v.store.tasks[0].kind, v.store.tasks[0].parent, v.state.list], ["area", null, v.store.tasks[0].id])
})

test("Ctrl+M opens the menu of what is selected or shown", () => {
  const v = view("window", PLACES, "trip")
  v.key("Ctrl+M")
  assert.deepEqual(v.choices(), ["Rename", "New heading", "Description", "Due date", "Move to an area", "Move down", "Finish", "Delete"])
  assert.equal(v.choose("notes").focus, "notes")
  v.key("Ctrl+M")
  assert.deepEqual(v.choose("due").picker, { target: "trip", field: "due", current: "" })
  v.send({ type: "picked", date: TODAY })
  assert.equal(v.find("trip").due, TODAY)
  v.key("Ctrl+M")
  v.choose("move")
  assert.deepEqual(v.choices(), ["No area", "Home", "Work"])
  v.choose("work")
  assert.equal(v.find("trip").parent, "work")

  v.state.selectedId = "pack"
  v.key("Ctrl+M")
  assert.deepEqual(v.choices(), ["Rename", "Move down", "Delete"])
  v.send({ type: "list", list: "home" })
  v.key("Ctrl+M")
  assert.deepEqual(v.choices(), ["Rename", "New project", "Fold up", "Move down", "Delete"])
  v.key("Alt+2")
  v.key("Ctrl+M")
  assert.deepEqual(v.choices(), ["New project", "New area"])
})

test("Move up and Move down take a project from one area to the next", () => {
  const v = view("window", PLACES)
  const act = (action, id) => v.send({ type: "act", action, id })
  act("down", "trip")
  assert.equal(v.find("trip").parent, "home")
  assert.deepEqual(view("window", v.store.tasks, "home").shows().slice(0, 3), ["Projects:", "trip", "attic"])
  act("down", "trip")
  act("down", "trip")
  assert.equal(v.find("trip").parent, "work")
  assert.equal(act("down", "trip"), null)
  act("up", "work")
  assert.deepEqual(plain(P.places(v.store.tasks)).map((p) => p.task.id), ["work", "trip", "home", "attic"])
})

test("finishing a project asks when tasks are open", () => {
  const v = view("window", PLACES, "trip")
  v.key("Ctrl+M")
  assert.equal(v.choose("finish").focus, "question")
  assert.equal(v.state.asking.text, "Finish “Trip” with its 3 open tasks?")
  // Nothing else happens before the answer.
  assert.deepEqual(v.key("Alt+1"), {})
  v.key("Escape", "other")
  assert.deepEqual([v.state.asking, v.find("trip").doneAt], [null, null])
  v.send({ type: "act", action: "finish", id: "trip" })
  v.send({ type: "answer", yes: true })
  assert.deepEqual([v.find("trip").doneAt, v.find("socks").doneAt, v.state.list], [NOW, NOW, "trip"])
  // It is in Done now; a new task does not go into it.
  assert.deepEqual([L.markedList("trip", v.store.tasks), v.shows(), v.typedTask().parent], ["done", [], ""])
  v.send({ type: "act", action: "reopen", id: "trip" })
  assert.deepEqual([v.find("trip").doneAt, v.find("socks").doneAt], [null, NOW])

  // Without open tasks, at once; also with Ctrl+Enter in its area.
  const h = view("window", PLACES, "home")
  h.key("Down")
  h.key("Ctrl+Enter")
  assert.deepEqual([h.find("attic").doneAt, h.state.selectedId], [NOW, "shelf"])
})

test("deleting asks when something is in it, and says what stays", () => {
  const v = view("window", PLACES, "home")
  const remove = (id) => { v.send({ type: "act", action: "delete", id }); return v.state.asking?.text }
  assert.equal(remove("home"), "Delete the area “Home”? Its projects and tasks stay, without an area.")
  v.send({ type: "answer", yes: true })
  assert.deepEqual([v.find("home"), v.find("attic").parent, v.state.list], [null, null, "focus"])
  assert.equal(remove("pack"), "Delete the heading “Pack”? Its task stays in the project.")
  v.send({ type: "answer", yes: true })
  assert.equal(v.find("socks").parent, "trip")
  assert.equal(remove("trip"), "Delete “Trip”? This also deletes its 3 tasks.")
  v.send({ type: "answer", yes: true })
  assert.equal(v.find("ferry"), null)
  // Empty, it is gone at once.
  assert.equal(remove("work"), undefined)
  assert.equal(v.find("work"), null)
})

test("a search finds areas and projects and goes to them; the drop-down finds only tasks", () => {
  const v = view("window", PLACES)
  v.key("Ctrl+K")
  v.query = "home"
  assert.deepEqual(v.shows(), ["Areas and projects:", "home"])
  v.key("Enter", "search")
  assert.deepEqual([v.state.list, v.state.searching, v.taskOpen], ["home", false, false])

  const d = view("dropdown", PLACES)
  d.key("Ctrl+K")
  d.query = "home"
  assert.deepEqual(d.shows(), [])
})

test("keys for tasks leave areas, projects, and headings alone", () => {
  const v = view("window", PLACES, "trip")
  v.state.selectedId = "pack"
  for (const name of ["Ctrl+S", "Ctrl+D", "Ctrl+R", "Ctrl+F", "Ctrl+L"]) assert.deepEqual(v.key(name), {}, name)
  assert.equal(v.key("Ctrl+Enter"), null)
  assert.equal(v.state.newStarred, false)
  const h = view("window", PLACES, "home")
  h.key("Down")
  assert.equal(h.key("Ctrl+D").picker.target, "attic")
  assert.deepEqual(h.key("Ctrl+S"), {})
})

test("keys act on an opened task also when a change took it out of the list", () => {
  const v = view("window")
  v.send({ type: "open", id: "b" })
  v.send({ type: "pickDate", field: "due", id: "b" })
  assert.equal(v.send({ type: "picked", date: "2026-12-01" }).notice.text, "Moved to Upcoming")
  assert.equal(v.state.selectedId, "b")
  v.key("Ctrl+Enter", "other")
  assert.equal(v.find("b").doneAt, NOW)
})

test("the keys for the dates and the list leave an opened task open", () => {
  const v = view("window", [...PLACES, task({ id: "x", text: "Loose", starred: true })])
  v.send({ type: "open", id: "x" })
  for (const name of ["Ctrl+S", "Ctrl+D", "Ctrl+R"]) {
    assert.equal(v.key(name, "other").picker.target, "x")
    assert.equal(v.taskOpen, true)
  }
  v.key("Ctrl+L", "other")
  v.choose("home")
  assert.deepEqual([v.find("x").parent, v.taskOpen], ["home", true])
})

test("a done task has no list to choose", () => {
  const v = view("window", TASKS, "done")
  v.key("Down")
  v.key("Ctrl+L")
  assert.equal(v.state.chooser, null)
})

test("a button names a place without its area and cuts long names", () => {
  const tasks = [...PLACES,
    task({ id: "long", text: "A website for the neighbourhood garden club", kind: "project", parent: "work" }),
    task({ id: "texts", text: "Texts", kind: "heading", parent: "long" })]
  const labels = ["home", "attic", "pack", "texts"].map((id) => [L.placeLabel(tasks, id), L.pathOf(tasks, id)])
  assert.deepEqual(labels, [
    ["Home", "Home"], ["Attic", "Home › Attic"], ["Trip › Pack", "Trip › Pack"],
    ["A website for the neighbour… › Texts", "Work › A website for the neighbourhood garden club › Texts"]
  ])
})

test("without a place, a typed task goes to the Inbox only without a day and a star", () => {
  const v = view("window", PLACES, "inbox")
  v.key("Ctrl+L")
  assert.equal(v.choices()[0], "Inbox")
  v.send({ type: "chooserClosed" })
  v.key("Alt+2")
  v.key("Ctrl+L")
  assert.equal(v.choices()[0], "No list")
  assert.equal(L.chooserTitle(v.state.chooser, v.store.tasks), "Add to")
})

test("the list and the choices for the typed task come back after the shell loads To Do anew", () => {
  const state = { ...plain(L.initial()), list: "upcoming", folded: ["x"], sidebarHidden: true, describing: true, newStart: "someday", newDue: TODAY, newStarred: true,
    selectedId: "u", searching: true, asking: { action: "delete", target: "u" }, chooser: { mode: "new" } }
  const back = plain(L.restored(JSON.parse(JSON.stringify(L.kept(state)))))
  assert.deepEqual(back, { ...plain(L.initial()), list: "upcoming", folded: ["x"], sidebarHidden: true, describing: true, newStart: "someday", newDue: TODAY, newStarred: true })
})

test("what another version kept and this one does not know is left out", () => {
  assert.deepEqual(plain(L.restored(undefined)), plain(L.initial()))
  const back = plain(L.restored({ list: 3, folded: "x", describing: "yes", newStart: 5, newParent: "p", newDue: null, later: 1 }))
  assert.deepEqual(back, { ...plain(L.initial()), newParent: "p" })
})
