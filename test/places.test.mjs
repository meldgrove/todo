// Unit tests for places.js. Run: node --test test/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { Places as P, Tasks as T } from "../sync/engine.mjs"

const plain = (value) => JSON.parse(JSON.stringify(value))
const NOW = 1_800_000_000_000
const TODAY = "2027-01-15"

let made = 0
function task(id, over = {}) {
  return { id, text: id, description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: NOW + made++, doneAt: null, kind: null, parent: null, order: null, focusOrder: null, ...over }
}
const area = (id, over) => task(id, { kind: "area", ...over })
const project = (id, over) => task(id, { kind: "project", ...over })
const heading = (id, parent) => task(id, { kind: "heading", parent })
const show = (tasks, view) => plain(P.sections(tasks, view, TODAY)).map((s) => `${s.title}: ${s.tasks.map((t) => t.id)}`)
const ids = (tasks, view) => plain(P.sections(tasks, view, TODAY)).flatMap((s) => s.tasks.map((t) => t.id))
const get = (tasks, id) => plain(T.findTask(tasks, id))

const list = () => [
  area("work"), project("site", { parent: "work" }), project("trip"), area("home"), heading("pack", "trip"), heading("empty", "trip"),
  task("thought"), task("lost", { parent: "gone" }), task("call", { due: TODAY }), task("star", { starred: true, parent: "trip" }),
  task("ferry", { start: "2027-01-18", parent: "trip" }), task("tax", { due: "2027-05-31" }), task("cabin", { parent: "trip" }), task("socks", { parent: "pack" }),
  task("logo", { parent: "site" }), task("shelf", { parent: "home" }), task("bread", { start: "someday" }), task("paint", { start: "someday", parent: "home" }),
  task("old", { doneAt: NOW, parent: "trip" })
]

test("every open task is in one list, and a parent that is gone counts as none", () => {
  const tasks = list()
  assert.deepEqual(ids(tasks, "inbox"), ["thought", "lost"])
  assert.deepEqual(ids(tasks, "focus"), ["star", "call"])
  assert.deepEqual(ids(tasks, "upcoming"), ["ferry", "tax"])
  assert.deepEqual(show(tasks, "anytime"), ["trip: cabin,socks", "site: logo", "home: shelf"])
  assert.deepEqual(ids(tasks, "someday"), ["bread", "paint"])
  assert.deepEqual(ids(tasks, "done"), ["old"])
  const open = ["inbox", "focus", "upcoming", "anytime", "someday"].flatMap((v) => ids(tasks, v))
  assert.deepEqual(open.sort(), tasks.filter((t) => t.kind === null && t.doneAt === null).map((t) => t.id).sort())
  assert.deepEqual(plain(P.counts(tasks, TODAY)), { inbox: 2, focus: 2, upcoming: 2, anytime: 4, someday: 2, done: 1, trip: 4, site: 1, home: 2 })
})

test("areas show projects and tasks, projects their headings, the sidebar all of them", () => {
  const tasks = list()
  assert.deepEqual(show(tasks, "work"), ["Projects: site"])
  assert.deepEqual(show(tasks, "home"), [": shelf,paint"])
  assert.deepEqual(show(tasks, "trip"), [": star,ferry,cabin", "pack: socks", "empty: "])
  assert.deepEqual(show(tasks, "gone"), [])
  assert.deepEqual(plain(P.places(tasks)).map((p) => (p.inArea ? "- " : "") + p.task.id), ["trip", "work", "- site", "home"])
  assert.deepEqual(plain(P.progressOf(tasks, "trip")), { done: 1, total: 5 })
})

test("Upcoming has the next seven days and then the months", () => {
  const tasks = [task("a", { start: "2027-01-16" }), task("b", { due: "2027-01-22" }), task("c", { due: "2027-01-30" }), task("d", { due: "2028-01-01" })]
  assert.deepEqual(show(tasks, "upcoming"), ["Tomorrow: a", "Sunday: ", "Monday: ", "Tuesday: ", "Wednesday: ", "Thursday: ", "Friday: b", "January: c", "January 2028: d"])
})

test("a key fits between any two others, again and again", () => {
  let [low, high] = [P.timeKey(NOW), P.timeKey(NOW + 1)]
  for (let i = 0; i < 300; i++) {
    const key = P.between(low, high)
    assert.ok(low < key && key < high && T.isOrder(key), `${low} ${key} ${high}`)
    if (i % 3) low = key
    else high = key
  }
  for (let i = 0, first = P.timeKey(0); i < 300; i++) {
    const key = P.between("", first)
    assert.ok(key < first && T.isOrder(key), `${key} ${first}`)
    first = key
  }
})

test("a task fits between two that were made in the same moment", () => {
  const tasks = P.move([task("a"), task("b", { createdAt: NOW + 5000 }), task("c", { createdAt: NOW + 5000 }), task("d", { createdAt: NOW + 5000 }), task("e", { createdAt: NOW + 5001 })], "a", "b", "c", NOW + 9000)
  assert.deepEqual(ids(tasks, "inbox"), ["b", "a", "c", "d", "e"])
})

test("a finished project comes before the tasks finished with it", () => {
  assert.deepEqual(ids(P.finishProject([task("x", { parent: "p" }), project("p"), task("y", { parent: "p" })], "p", NOW), "done"), ["p", "x", "y"])
})

test("a moved task stays between its neighbours, and new ones come last", () => {
  let tasks = [task("a"), task("b"), task("c")]
  tasks = P.move(tasks, "c", "a", "b", NOW + 100)
  assert.deepEqual(ids(tasks, "inbox"), ["a", "c", "b"])
  tasks = P.move(tasks, "b", null, "a", NOW + 100)
  tasks = P.move(tasks, "a", "c", null, NOW + 100)
  assert.deepEqual(ids(tasks, "inbox"), ["b", "c", "a"])
  tasks = T.addTask(tasks, { text: "New" }, NOW + 200, 0.5)
  assert.equal(ids(tasks, "inbox")[3], tasks[0].id)
  assert.equal(P.move(tasks, "a", "a", null, NOW), tasks)
  const headed = P.move(list(), "cabin", null, "socks", NOW, "pack")
  assert.deepEqual(show(headed, "trip"), [": star,ferry", "pack: cabin,socks", "empty: "])
})

test("Focus keeps the order made by hand, with what is new on top", () => {
  let tasks = [task("a", { start: TODAY }), task("b", { start: TODAY }), task("c", { start: TODAY }), task("d", { start: TODAY })]
  tasks = P.moveInFocus(tasks, "d", 1, TODAY)
  assert.deepEqual(ids(tasks, "focus"), ["a", "d", "b", "c"])
  tasks = P.moveInFocus(tasks, "a", 3, TODAY)
  assert.deepEqual(ids(tasks, "focus"), ["d", "b", "c", "a"])
  tasks = [...tasks, task("late", { due: "2027-01-14" })]
  assert.deepEqual(ids(tasks, "focus"), ["late", "d", "b", "c", "a"])
  tasks = P.moveInFocus(tasks, "late", 2, TODAY)
  assert.deepEqual(ids(tasks, "focus"), ["d", "b", "late", "c", "a"])
  // Planned for later, a task gives up its place.
  assert.equal(get(P.plan(tasks, "d", "2027-01-16", TODAY), "d").focusOrder, null)
  assert.equal(P.moveInFocus(tasks, "late", 2, TODAY), tasks)
})

test("a planned task is in the list of that day", () => {
  const plan = (over, day) => {
    const { start, due, starred, repeat } = get(P.plan([task("a", over)], "a", day, TODAY), "a")
    return [start, due, starred, repeat]
  }
  assert.deepEqual(plan({}, TODAY), [TODAY, null, false, null])
  assert.deepEqual(plan({ due: TODAY, starred: true, repeat: "1m@31" }, "2027-01-16"), [null, "2027-01-16", false, "1m"])
  assert.deepEqual(plan({ start: "2027-01-10", due: "2027-01-12" }, "2027-01-16"), ["2027-01-16", "2027-01-16", false, null])
  assert.deepEqual(plan({ due: "2027-01-20", repeat: "1m@31" }, "2027-01-16"), ["2027-01-16", "2027-01-20", false, "1m@31"])
  assert.deepEqual(plan({ start: "someday", starred: false }, TODAY), [TODAY, null, false, null])
  assert.deepEqual(plan({ due: TODAY, starred: true }, null), [null, null, false, null])
  assert.deepEqual(plan({ due: TODAY, starred: true }, "someday"), ["someday", null, false, null])
  assert.deepEqual(plan({ due: "2027-01-14", starred: true }, TODAY), [null, TODAY, true, null])
})

test("a finished project takes its open tasks along, and undo brings all back", () => {
  const before = [...list(), task("weekly", { parent: "pack", repeat: "1w" })]
  const after = P.finishProject(before, "trip", NOW + 9)
  assert.deepEqual(ids(after, "done").sort(), ["cabin", "ferry", "old", "socks", "star", "trip", "weekly"])
  assert.equal(get(after, "old").doneAt, NOW)
  assert.equal(get(after, "weekly").repeat, null)
  assert.deepEqual(plain(P.places(after)).map((p) => p.task.id), ["work", "site", "home"])
  assert.deepEqual(plain(P.undo(after, before, after)), plain(before))
  assert.equal(P.finishProject(before, "work", NOW), before)
})

test("undo keeps what changed since and takes a next task away", () => {
  const before = [task("a", { due: TODAY, repeat: "1w" }), task("b")]
  const after = T.setDone(before, "a", true, NOW, {})
  assert.equal(after.length, 3)
  const edited = T.editTask(after, "a", "Renamed", "")
  const back = P.undo(edited, before, after)
  assert.deepEqual([back.length, get(back, "a").text, get(back, "a").doneAt], [2, "Renamed", null])
  const planned = P.plan(before, "b", TODAY, TODAY)
  assert.equal(get(P.undo(P.plan(planned, "b", "2027-02-01", TODAY), before, planned), "b").start, "2027-02-01")
})

test("deleting a project takes its tasks, a heading or an area only itself", () => {
  const left = (id) => plain(P.remove(list(), id)).map((t) => t.id)
  const all = list().map((t) => t.id)
  assert.deepEqual(all.filter((id) => !left("trip").includes(id)), ["trip", "pack", "empty", "star", "ferry", "cabin", "socks", "old"])
  assert.deepEqual(all.filter((id) => !left("work").includes(id)), ["work"])
  assert.equal(get(P.remove(list(), "work"), "site").parent, null)
  assert.deepEqual(show(P.remove(list(), "pack"), "trip"), [": star,ferry,cabin,socks", "empty: "])
  const done = P.clearDone(P.finishProject(list(), "trip", NOW))
  assert.deepEqual(plain(done).map((t) => t.id), ["work", "site", "home", "thought", "lost", "call", "tax", "logo", "shelf", "bread", "paint"])
})

test("a day at the end of a title is offered", () => {
  const at = (text) => { const found = P.dayAtEnd(text, TODAY); return found && plain(found) }
  assert.deepEqual(at("Buy milk friday"), { text: "Buy milk", day: "2027-01-22" })
  assert.deepEqual(at("Buy milk on 3 feb"), { text: "Buy milk", day: "2027-02-03" })
  assert.deepEqual(at("Steuer bis 31.5."), { text: "Steuer", day: "2027-05-31" })
  assert.deepEqual(at("Call in 3 days"), { text: "Call", day: "2027-01-18" })
  assert.deepEqual(at("Learn to bake someday"), { text: "Learn to bake", day: "someday" })
  for (const text of ["friday", "Buy 2 l milk", "Was sagt er so", "Chapter 12", "", "Buy milk"]) assert.equal(at(text), null, text)
})

const sidebar = (tasks) => plain(P.places(tasks)).map((p) => (p.inArea ? "- " : "") + p.task.id)
const drop = (tasks, list, shown, id, folded = []) => P.drop(tasks, list, shown, id, TODAY, NOW + 1000, folded)

test("a dragged row goes below the same row when the list changed meanwhile", () => {
  const three = [task("a"), task("b"), task("c")]
  const shown = ["a", "c", "b"]
  assert.deepEqual(ids(drop(three, "inbox", shown, "c"), "inbox"), ["a", "c", "b"])
  // Another device added one, deleted the one above, or deleted the dragged one.
  const added = [task("x", { createdAt: 1 }), ...three]
  assert.deepEqual(ids(drop(added, "inbox", shown, "c"), "inbox"), ["x", "a", "c", "b"])
  assert.deepEqual(ids(drop(three.slice(1), "inbox", shown, "c"), "inbox"), ["c", "b"])
  assert.equal(drop(three, "inbox", ["a", "b", "c"], "c"), three)
  assert.equal(drop(three, "inbox", shown, "gone"), three)

  const starred = three.map((t) => ({ ...t, starred: true }))
  assert.deepEqual(ids(drop([...starred, task("x", { starred: true, createdAt: 1 })], "focus", shown, "c"), "focus"), ["x", "a", "c", "b"])
})

test("a project dragged in the sidebar stays below the same row when another device changed them", () => {
  const places = [project("a"), project("b"), project("c"), area("home"), project("attic", { parent: "home" })]
  const shown = ["a", "c", "b", "home", "attic"]
  assert.deepEqual(sidebar(drop(places, "sidebar", shown, "c")), ["a", "c", "b", "home", "- attic"])
  assert.deepEqual(sidebar(drop([project("x", { createdAt: 1 }), ...places], "sidebar", shown, "c")), ["x", "a", "c", "b", "home", "- attic"])
  assert.deepEqual(sidebar(drop(T.update(places, "a", { doneAt: NOW }), "sidebar", shown, "c")), ["c", "b", "home", "- attic"])
})

test("a project dropped below a folded area goes after the projects it hides", () => {
  const places = [project("trip"), area("home"), project("attic", { parent: "home" }), project("shed", { parent: "home" }), area("work")]
  assert.deepEqual(sidebar(drop(places, "sidebar", ["home", "trip", "work"], "trip", ["home"])), ["home", "- attic", "- shed", "- trip", "work"])
  assert.deepEqual(sidebar(drop(places, "sidebar", ["home", "trip", "attic", "shed", "work"], "trip")), ["home", "- trip", "- attic", "- shed", "work"])
  // The project shown stays visible in a folded area. Let go where it was, it stays there.
  const inside = drop(places, "sidebar", ["home", "trip", "attic", "shed", "work"], "trip")
  assert.equal(drop(inside, "sidebar", ["home", "trip", "work"], "trip", ["home"]), inside)
})

test("a project dropped below an open area is the first there, also when another device just added one", () => {
  const places = [project("trip"), area("home"), project("new", { parent: "home" })]
  assert.deepEqual(sidebar(drop(places, "sidebar", ["home", "trip"], "trip")), ["home", "- trip", "- new"])
})

test("one step up or down passes only what the row may change places with", () => {
  const tasks = [project("trip"), task("a", { parent: "trip" }), heading("pack", "trip"), task("b", { parent: "pack" }), heading("later", "trip"),
    area("home"), project("attic", { parent: "home" }), task("lamp", { parent: "home" })]
  const step = (list, id, delta) => plain(P.stepped(tasks, list, id, delta, TODAY))
  assert.deepEqual(step("trip", "a", 1), ["pack", "a", "b", "later"])
  assert.equal(get(drop(tasks, "trip", step("trip", "a", 1), "a"), "a").parent, "pack")
  assert.deepEqual(step("trip", "pack", 1), ["later", "pack"])
  assert.equal(step("trip", "pack", -1), null)
  assert.deepEqual([step("home", "lamp", -1), step("home", "attic", 1), step("upcoming", "a", 1), step("gone", "a", 1)], [null, null, null, null])
  assert.deepEqual(step("sidebar", "trip", 1), ["home", "trip", "attic"])
})

test("a project that is done keeps its order", () => {
  const tasks = [project("trip", { doneAt: NOW }), task("a", { parent: "trip" }), task("b", { parent: "trip" })]
  assert.equal(P.ordered(tasks, "trip"), false)
  assert.equal(drop(tasks, "trip", ["b", "a"], "b"), tasks)
})

test("counts and progress follow every change of the list", () => {
  const tasks = list()
  assert.deepEqual(plain(P.progressOf(tasks, "trip")), { done: 1, total: 5 })
  const finished = T.update(tasks, "socks", { doneAt: NOW })
  assert.deepEqual(plain(P.progressOf(finished, "trip")), { done: 2, total: 5 })
  assert.equal(P.counts(finished, TODAY).trip, 3)
  assert.equal(P.counts(finished, TODAY).done, 2)
  // Another day, and the list from before.
  assert.equal(P.counts(tasks, "2027-01-18").upcoming, 1)
  assert.deepEqual(plain(P.progressOf(tasks, "trip")), { done: 1, total: 5 })
  assert.equal(P.counts(tasks, TODAY).upcoming, 2)
  // Whoever sorts what a list shows does not change the next answer.
  P.sections(tasks, "inbox", TODAY)[0].tasks.reverse()
  assert.deepEqual(ids(tasks, "inbox"), ["thought", "lost"])
})
