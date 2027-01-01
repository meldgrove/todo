// Unit tests for tasks.js. Run: node --test test/
process.env.TZ = "Europe/Berlin"

import { test } from "node:test"
import assert from "node:assert/strict"
import { readFileSync } from "node:fs"
import vm from "node:vm"

// tasks.js is a QML JavaScript library: drop its pragma and run it as a script.
const source = readFileSync(new URL("../tasks.js", import.meta.url), "utf8")
  .replace(/^\.pragma library\s*$/m, "")
const T = vm.createContext({})
vm.runInContext(source, T)

// Values from the script context have that context's prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value))

const NOW = new Date(2026, 10, 14, 9, 30).getTime() // Sat 14 Nov 2026, 09:30
const TODAY = "2026-11-14"

function task(over) {
  return { id: "a", text: "Task", description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: 1, doneAt: null, kind: null, parent: null, order: null, focusOrder: null, ...over }
}

test("date keys are local calendar days and reject impossible dates", () => {
  assert.equal(T.dateKey(new Date(2026, 0, 5, 23, 59)), "2026-01-05")
  assert.equal(T.isDateKey("2026-02-28"), true)
  assert.equal(T.isDateKey("2026-02-30"), false)
  assert.equal(T.isDateKey("2026-2-3"), false)
  assert.equal(T.isDateKey(null), false)
  assert.equal(T.addDays("2026-12-31", 1), "2027-01-01")
  assert.equal(T.addMonths("2026-11-14", 1), "2026-12-14")
  assert.equal(T.addMonths("2027-01-31", 1), "2027-02-28")
  assert.equal(T.addMonths("2026-12-15", 1), "2027-01-15")
})

test("search finds every word in titles, descriptions, and checklists", () => {
  const tasks = [
    task({ id: "a", text: "Zahnärztin anrufen", description: "Nummer: 030\n**Straße** 5", due: "2026-11-20" }),
    task({ id: "b", text: "Buy a present", checklist: { i1: "-1024 Cr\u00e8me br\u00fbl\u00e9e", i2: "x2048 Wrapping paper" }, starred: true }),
    task({ id: "c", text: "Send the present", doneAt: NOW }),
    task({ id: "d", text: "Paper", description: "for the present" })
  ]
  const find = (query) => plain(T.searchSections(tasks, TODAY, query)).map((s) => `${s.title}: ${s.tasks.map((t) => t.id)}`)
  assert.deepEqual(find("PRESENT"), ["To do: b,d", "Done: c"])
  assert.deepEqual(find("present paper"), ["To do: b,d"])
  assert.deepEqual(find("paper"), ["To do: d,b"])
  assert.deepEqual(find("zahnarztin"), ["To do: a"])
  assert.deepEqual(find("strasse an"), ["To do: a"])
  assert.deepEqual(find("cre\u0300me BRULEE"), ["To do: b"])
  assert.deepEqual([find(""), find("  "), find("nothing")], [[], [], []])
  const excerpt = (task, query) => T.searchExcerpt(task, query, (line) => line.replace(/\*|\]\(.*?\)|\[/g, ""))
  assert.equal(excerpt(tasks[0], "zahn strasse"), "Stra\u00dfe 5")
  assert.equal(excerpt(tasks[1], "paper"), "Wrapping paper")
  assert.equal(excerpt(tasks[1], "present"), "")
  const long = task({ text: "x", description: `${"word ".repeat(20)}and then **milk** [shop](https://milky.org)` })
  assert.equal(excerpt(long, "milk"), "\u2026word word and then milk shop")
  assert.match(excerpt(long, "milky"), /^\u2026.*https:\/\/milky\.org\)$/)
})

test("day differences ignore daylight saving changes", () => {
  // Berlin switches to summer time on 29 March 2026 and back on 25 October.
  assert.equal(T.daysBetween("2026-03-28", "2026-03-30"), 2)
  assert.equal(T.daysBetween("2026-10-24", "2026-10-26"), 2)
  assert.equal(T.daysBetween("2026-11-14", "2026-11-13"), -1)
})

test("due labels", () => {
  assert.deepEqual(plain(T.dueInfo("2026-11-14", TODAY)), { label: "Today", state: "today" })
  assert.deepEqual(plain(T.dueInfo("2026-11-15", TODAY)), { label: "Tomorrow", state: "soon" })
  assert.deepEqual(plain(T.dueInfo("2026-11-18", TODAY)), { label: "Wed", state: "soon" })
  assert.deepEqual(plain(T.dueInfo("2026-11-21", TODAY)), { label: "21 Nov", state: "later" })
  assert.deepEqual(plain(T.dueInfo("2027-01-04", TODAY)), { label: "4 Jan 2027", state: "later" })
  assert.deepEqual(plain(T.dueInfo("2026-11-13", TODAY)), { label: "Yesterday", state: "overdue" })
  assert.deepEqual(plain(T.dueInfo("2026-11-02", TODAY)), { label: "2 Nov", state: "overdue" })
  assert.deepEqual(plain(T.dueInfo(null, TODAY)), { label: "", state: "" })
})

test("next weekday is always after today", () => {
  assert.equal(T.nextWeekday(TODAY, 1), "2026-11-16") // Monday
  assert.equal(T.nextWeekday(TODAY, 6), "2026-11-21") // Saturday, a week on
  assert.equal(T.nextWeekday("", 1), null)
})

test("month grid starts on the chosen first day of the week", () => {
  const monday = plain(T.monthGrid(2026, 10, 1))
  assert.equal(monday.length, 42)
  assert.equal(monday[0].key, "2026-10-26")
  assert.equal(monday[0].inMonth, false)
  assert.equal(monday[6].key, "2026-11-01")
  assert.equal(monday[6].inMonth, true)
  const sunday = plain(T.monthGrid(2026, 10, 0))
  assert.equal(sunday[0].key, "2026-11-01")
  assert.deepEqual(plain(T.weekdayHeaders(1)), ["Mo", "Tu", "We", "Th", "Fr", "Sa", "Su"])
})

test("parseStore accepts an empty file and refuses what it cannot read", () => {
  assert.deepEqual(plain(T.parseStore("")), { ok: true, tasks: [], sync: null, error: "" })
  assert.equal(T.parseStore("{oops").ok, false)
  assert.equal(T.parseStore("[]").ok, false)
  assert.equal(T.parseStore('{"version":3,"tasks":[]}').ok, false)
  assert.equal(T.parseStore('{"version":1,"tasks":{}}').ok, false)
  assert.equal(T.parseStore('{"version":6,"tasks":[]}').error, "unsupported format version 6")
  // Errors are sent in error reports, so file content stays out of them.
  assert.equal(T.parseStore('{"version":{"text":"Private task"},"tasks":[]}').error, "unsupported format version")
})

test("parseStore refuses a file with any task it cannot read back exactly", () => {
  const good = {
    id: "a", text: "Call the bank", description: "Ask about the fee.\n\nAccount ending 4711",
    checklist: { i1: "x1024 Find the card", i2: "-2048 Dial" }, start: "2026-11-10", due: "2026-11-20", repeat: "1m@31", starred: true, createdAt: 5, doneAt: null,
    kind: null, parent: "p1", order: "abc", focusOrder: null
  }
  const file = (...tasks) => JSON.stringify({ version: 4, tasks })
  assert.deepEqual(plain(T.parseStore(file(good))).tasks, [good])
  assert.deepEqual(plain(T.parseStore(file({ id: "b", text: "Short", createdAt: 7 }))).tasks, [
    { id: "b", text: "Short", description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: 7, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }
  ])
  const bad = [
    "not an object",
    { ...good, id: "c d" },
    { ...good, text: "   " },
    { ...good, text: "  Call the bank  " },
    { ...good, description: null },
    { ...good, description: "Ask about the fee.\n" },
    { ...good, description: "Line one\r\nLine two" },
    { ...good, due: "2026-02-30" },
    { ...good, start: "2026-02-30" },
    { ...good, starred: "yes" },
    { ...good, createdAt: -1 },
    { ...good, doneAt: "x" },
    { ...good, kind: "folder" },
    { ...good, parent: "a b" },
    { ...good, order: "ab0" }
  ]
  for (const task of bad) {
    const result = plain(T.parseStore(file(good, task)))
    assert.equal(result.ok, false, JSON.stringify(task))
    assert.equal(result.error, "task 2 is not valid")
  }
  assert.equal(T.parseStore(file(good, { ...good, text: "Duplicate id" })).ok, false)
  // Saving would drop what a newer version added.
  assert.equal(T.parseStore(file(good, { ...good, id: "b", color: "red" })).error, "made by a newer version of To Do")
})

test("serialize round-trips through parseStore", () => {
  const tasks = [task({ id: "x", description: "Two\nlines", due: "2026-11-20", starred: true, doneAt: NOW })]
  const parsed = plain(T.parseStore(T.serialize(tasks)))
  assert.deepEqual(parsed.tasks, tasks)
})

test("a version 1 file reads with empty descriptions and saves as version 5", () => {
  const v1 = JSON.stringify({ version: 1, tasks: [{ id: "a", text: "Old task", due: null, starred: false, createdAt: 3, doneAt: null }] })
  const parsed = plain(T.parseStore(v1))
  assert.equal(parsed.ok, true)
  assert.equal(parsed.tasks[0].description, "")
  assert.equal(JSON.parse(T.serialize(parsed.tasks)).version, 5)
})

test("descriptions keep their lines and lose only line-ending and edge whitespace", () => {
  assert.equal(T.cleanDescription("  \nFirst line\r\n\r\n  indented\rlast \n\n"), "First line\n\n  indented\nlast")
  assert.equal(T.cleanDescription("<b>not markup</b>"), "<b>not markup</b>")
  assert.equal(T.cleanDescription(42), "")
})

test("text cut to its limit reads back exactly", () => {
  const title = T.cleanText("a".repeat(T.MAX_TEXT_LENGTH - 1) + " b")
  assert.equal(title, "a".repeat(T.MAX_TEXT_LENGTH - 1))
  assert.equal(T.cleanText(title), title)
  const description = T.cleanDescription("a".repeat(T.MAX_DESCRIPTION_LENGTH - 1) + "\nb")
  assert.equal(description, "a".repeat(T.MAX_DESCRIPTION_LENGTH - 1))
  assert.equal(T.cleanDescription(description), description)
  // An emoji across the limit is left out whole.
  const emoji = T.cleanText("a".repeat(T.MAX_TEXT_LENGTH - 1) + "\u{1F600}")
  assert.equal(emoji, "a".repeat(T.MAX_TEXT_LENGTH - 1))
  const file = T.serialize([task({ text: title, description })])
  assert.equal(T.parseStore(file).ok, true)
})

test("editTask changes title and description and returns the same list when nothing changes", () => {
  const tasks = [task({ id: "a", text: "Call bank" }), task({ id: "b" })]
  const next = T.editTask(tasks, "a", " Call the bank\n", " Bring the receipt \n")
  assert.deepEqual(plain(next).map((t) => [t.text, t.description]), [["Call the bank", "Bring the receipt"], ["Task", ""]])
  assert.equal(T.editTask(next, "a", "Call the bank", "Bring the receipt"), next)
  assert.equal(T.editTask(tasks, "missing", "x", "y"), tasks)
  // An empty title keeps the old one; an empty description removes it.
  assert.deepEqual(plain(T.editTask(next, "a", "  ", ""))[0], { ...plain(next)[0], description: "" })
  assert.equal(T.editTask(next, "a", "", "Bring the receipt"), next)
  assert.equal(T.findTask(next, "b"), next[1])
  assert.equal(T.findTask(next, "missing"), null)
})

test("addTask puts a clean new task first and ignores empty text", () => {
  const before = [task({ id: "old" })]
  const after = plain(T.addTask(before, { text: "  Buy milk ", description: " Oat, 2 l\r\n", due: "2026-11-15", starred: false }, NOW, 0.5))
  assert.equal(after.length, 2)
  assert.equal(after[0].text, "Buy milk")
  assert.equal(after[0].description, "Oat, 2 l")
  assert.equal(after[0].due, "2026-11-15")
  assert.equal(after[0].starred, false)
  assert.equal(after[0].doneAt, null)
  assert.equal(after[0].createdAt, NOW)
  assert.match(after[0].id, /^[A-Za-z0-9_-]+$/)
  assert.equal(T.addTask(before, { text: "   ", description: "A description alone is not a task", due: null, starred: false }, NOW, 0.5), before)
  assert.equal(plain(T.addTask([], { text: "No date", description: "", due: "tomorrow", starred: false }, NOW, 0.1))[0].due, null)
  assert.equal(plain(T.addTask([], { text: "No description", description: undefined, due: null, starred: false }, NOW, 0.1))[0].description, "")
})

test("addTask stars the new task only when asked to", () => {
  assert.equal(plain(T.addTask([], { text: "Starred", description: "", due: null, starred: true }, NOW, 0.5))[0].starred, true)
  assert.equal(plain(T.addTask([], { text: "Truthy", description: "", due: null, starred: "yes" }, NOW, 0.5))[0].starred, false)
  assert.equal(plain(T.addTask([], { text: "Left out", description: "", due: null, starred: undefined }, NOW, 0.5))[0].starred, false)
})

test("operations return new lists and leave the input alone", () => {
  const tasks = [task({ id: "a" }), task({ id: "b", doneAt: 9 })]
  const snapshot = plain(tasks)

  assert.equal(plain(T.setDone(tasks, "a", true, NOW))[0].doneAt, NOW)
  assert.equal(plain(T.setDone(tasks, "b", false, NOW))[1].doneAt, null)
  assert.equal(plain(T.toggleStar(tasks, "a"))[0].starred, true)
  assert.equal(plain(T.toggleStar(T.toggleStar(tasks, "a"), "a"))[0].starred, false)
  assert.equal(plain(T.setDue(tasks, "a", "2026-12-01"))[0].due, "2026-12-01")
  assert.equal(plain(T.setDue(tasks, "a", ""))[0].due, null)
  assert.deepEqual(plain(T.removeTask(tasks, "a")).map((t) => t.id), ["b"])

  assert.deepEqual(plain(tasks), snapshot)
})

test("a done task keeps its star and due date: the same list comes back", () => {
  const tasks = [task({ id: "a", doneAt: 9, starred: true, due: "2026-11-20" })]

  assert.equal(T.toggleStar(tasks, "a"), tasks)
  assert.equal(T.setDue(tasks, "a", "2026-12-01"), tasks)
  assert.equal(T.setDue(tasks, "a", ""), tasks)
  assert.equal(T.toggleStar(tasks, "missing"), tasks)
  assert.equal(T.setDue(tasks, "missing", "2026-12-01"), tasks)
})

test("open tasks: starred first, then by due date", () => {
  const tasks = [
    task({ id: "none", createdAt: 1 }),
    task({ id: "later", due: "2026-11-30" }),
    task({ id: "soon", due: "2026-11-17" }),
    task({ id: "tomorrow", due: "2026-11-15" }),
    task({ id: "today2", due: TODAY, createdAt: 3 }),
    task({ id: "today1", due: TODAY, createdAt: 2 }),
    task({ id: "overdue", due: "2026-11-01" }),
    task({ id: "starNoDate", starred: true, createdAt: 1 }),
    task({ id: "starLater", starred: true, due: "2026-12-24" }),
    task({ id: "starOverdue", starred: true, due: "2026-11-10" }),
    task({ id: "done", due: TODAY, doneAt: NOW })
  ]
  const sections = plain(T.openSections(tasks, TODAY))
  assert.deepEqual(
    sections.map((s) => [s.title, s.tasks.map((t) => t.id)]),
    [
      ["Starred", ["starOverdue", "starLater", "starNoDate"]],
      ["Overdue", ["overdue"]],
      ["Today", ["today1", "today2"]],
      ["Tomorrow", ["tomorrow"]],
      ["Upcoming", ["soon", "later"]],
      ["No date", ["none"]]
    ]
  )
})

test("a task comes up when it starts or is due, whichever is first", () => {
  const tasks = [
    task({ id: "started", start: "2026-11-02", due: "2026-12-31" }),
    task({ id: "startsToday", start: TODAY }),
    task({ id: "dueToday", start: "2026-11-01", due: TODAY }),
    task({ id: "late", start: "2026-11-01", due: "2026-11-13" }),
    task({ id: "tomorrow", start: "2026-11-15", due: "2026-11-30" }),
    task({ id: "july", start: "2027-07-01", due: "2027-07-31" }),
    task({ id: "due", due: "2027-06-01" }),
    task({ id: "dueBeforeStart", start: "2027-07-01", due: "2027-05-01" }),
    task({ id: "starLater", starred: true, start: "2027-07-01" })
  ]
  const sections = (list) => plain(list).map((s) => [s.key, s.tasks.map((t) => t.id)])
  assert.deepEqual(sections(T.openSections(tasks, TODAY)), [
    ["starred", ["starLater"]],
    ["overdue", ["late"]],
    ["today", ["dueToday", "started", "startsToday"]],
    ["tomorrow", ["tomorrow"]],
    ["upcoming", ["dueBeforeStart", "due", "july"]]
  ])
  assert.deepEqual(sections(T.focusSections(tasks, TODAY)).map(([key]) => key), ["starred", "overdue", "today"])
})

test("Someday is a section of its own, out of Focus, until the task gets a star or a due date", () => {
  let tasks = [task({ id: "a", due: TODAY, starred: true }), task({ id: "b" })]
  tasks = T.setStart(tasks, "a", "someday")
  assert.deepEqual(plain(tasks[0]), task({ id: "a", start: "someday" }))
  assert.deepEqual(plain(T.openSections(tasks, TODAY)).map((s) => [s.key, s.tasks.length]), [["none", 1], ["someday", 1]])
  assert.deepEqual(plain(T.setDue(tasks, "a", TODAY)[0]), task({ id: "a", due: TODAY }))
  assert.deepEqual(plain(T.toggleStar(tasks, "a")[0]), task({ id: "a", starred: true }))
  assert.deepEqual(plain(T.setDue(tasks, "a", "")[0]), plain(tasks[0]))

  // Set at the same time on two devices.
  const both = task({ id: "a", start: "someday", due: TODAY })
  assert.equal(T.inFocus(both, TODAY), true)
  assert.equal(T.startOf(both), null)
  assert.equal(T.startsLater(both, TODAY), false)
})

test("a typed start date can be someday", () => {
  for (const text of ["someday", " Some", "irgendwann"]) assert.equal(T.parseStart(text, TODAY), "someday")
  assert.equal(T.parseStart("so", TODAY), T.parseDate("so", TODAY))
  assert.equal(T.parseDate("someday", TODAY), null)
})

const turn = (over, day) => {
  const next = T.nextTask(task({ ...over, doneAt: new Date(`${day}T09:00:00`).getTime() }), "a-r2")
  return next && [next.start, next.due, next.repeat]
}

test("a repeating task comes back on its next turn after today", () => {
  const weekly = { repeat: "1w", due: "2026-11-16" }
  // Early, on the day, and three turns late.
  assert.deepEqual(turn(weekly, "2026-11-14"), [null, "2026-11-23", "1w"])
  assert.deepEqual(turn(weekly, "2026-11-16"), [null, "2026-11-23", "1w"])
  assert.deepEqual(turn(weekly, "2026-12-08"), [null, "2026-12-14", "1w"])
  assert.deepEqual(turn({ repeat: "2w+", due: "2026-11-16" }, "2026-12-08"), [null, "2026-12-22", "2w+"])
  // The start date keeps its distance, or repeats alone.
  assert.deepEqual(turn({ ...weekly, start: "2026-11-12" }, "2026-11-16"), ["2026-11-19", "2026-11-23", "1w"])
  assert.deepEqual(turn({ repeat: "1d", start: "2026-11-12" }, "2026-11-16"), ["2026-11-17", null, "1d"])
  assert.deepEqual(turn({ repeat: "1d" }, "2026-11-16"), ["2026-11-17", null, "1d"])
  assert.deepEqual(turn({ repeat: "1y", due: "2026-11-16" }, "2026-11-16"), [null, "2027-11-16", "1y"])
  assert.equal(turn({ due: "2026-11-16" }, "2026-11-16"), null)
})

test("a task that repeats on the 31st returns there after a short month", () => {
  assert.deepEqual(turn({ repeat: "1m", due: "2027-01-31" }, "2027-01-31"), [null, "2027-02-28", "1m@31"])
  assert.deepEqual(turn({ repeat: "1m@31", due: "2027-02-28" }, "2027-02-28"), [null, "2027-03-31", "1m"])
  assert.deepEqual(turn({ repeat: "1y", due: "2028-02-29" }, "2028-02-29"), [null, "2029-02-28", "1y@29"])
  // A new date sets a new day.
  const [moved] = T.setDue([task({ repeat: "1m@31", due: "2027-02-28" })], "a", "2027-02-15")
  assert.equal(moved.repeat, "1m")
  assert.equal(T.setStart([moved], "a", "2027-02-01")[0].repeat, "1m")
})

test("finishing a repeating task adds the next one, opening it again takes it away", () => {
  const list = [task({ repeat: "1w", due: TODAY, starred: true, description: "Note" })]
  const done = T.setDone(list, "a", true, NOW)
  assert.deepEqual(plain(done).map((t) => [t.id, t.doneAt !== null, t.starred, t.description]), [["a-r2", false, false, "Note"], ["a", true, true, "Note"]])
  assert.deepEqual(plain(T.setDone(done, "a", false, NOW)), plain(list))
  // Changed since: both stay, and finishing again adds nothing.
  const changed = T.toggleStar(done, "a-r2")
  const both = T.setDone(changed, "a", false, NOW)
  assert.equal(both.length, 2)
  assert.equal(T.setDone(both, "a", true, NOW).length, 2)
  assert.equal(T.setDone(done, "a", true, NOW), done)
})

test("typed repeats and their labels", () => {
  const cases = {
    "week": "1w", "every 2 weeks": "2w", "monthly": "1m", "täglich": "1d", "alle 3 Monate": "3m", "jedes Jahr": "1y", "2w": "2w",
    "10 days after done": "10d+", "2 wochen nach Erledigung": "2w+", "1m+": "1m+", "never": "", "": null, "0 days": null, "sometimes": null, "1000 days": null, "after": null
  }
  for (const [text, repeat] of Object.entries(cases)) assert.equal(T.parseRepeat(text), repeat, text)
  const labels = { "1w": "every week", "2w": "every 2 weeks", "1m@31": "every month", "1d+": "1 day after done", "3m+": "3 months after done" }
  for (const [repeat, label] of Object.entries(labels)) assert.equal(T.repeatLabel(repeat), label)
  assert.equal(T.repeatLabel(null), "")
})

test("checklist items keep their order, ticks, and text", () => {
  const says = (list) => plain(T.itemsOf(list[0])).map((i) => (i.done ? "x " : "- ") + i.text)
  const ids = (list) => plain(T.itemsOf(list[0])).map((i) => i.id)
  let list = T.addItems([task({})], "a", "Bread\n\n- [x] Milk\n  * Eggs \u2028 6", NOW, 0.5)
  assert.deepEqual(says(list), ["- Bread", "x Milk", "- Eggs \u2028 6"])
  assert.equal(T.progress(list[0]), "1/3")
  const [bread, milk, eggs] = ids(list)
  list = T.moveItem(list, "a", eggs, 0)
  assert.deepEqual(ids(list), [eggs, bread, milk])
  // One item changed, so another device's change to the others survives.
  assert.equal(list[0].checklist[bread], "-1024 Bread")
  list = T.tickItem(list, "a", bread, true)
  list = T.editItem(list, "a", milk, " Oat milk ")
  assert.deepEqual(says(list), ["- Eggs \u2028 6", "x Bread", "x Oat milk"])
  assert.equal(T.tickItem(list, "a", bread, true), list)
  assert.equal(T.moveItem(list, "a", bread, 1), list)
  assert.deepEqual(says(T.editItem(list, "a", milk, " ")), ["- Eggs \u2028 6", "x Bread"])
  assert.deepEqual(says(T.removeItem(list, "a", eggs)), ["x Bread", "x Oat milk"])
  assert.equal(T.progress(task({})), "")
  assert.equal(T.addItems(list, "a", " \n", NOW, 0.5), list)

  // Moved to the front until no number is left there.
  for (let i = 0; i < 40; i++) {
    const last = ids(list)[2]
    list = T.moveItem(list, "a", last, 0)
    assert.equal(ids(list)[0], last)
  }
  const file = T.parseStore(T.serialize(list, null))
  assert.deepEqual(plain(file.tasks), plain(list))
})

test("a checklist stays within what the hub takes", () => {
  let list = T.addItems([task({})], "a", "x".repeat(300), NOW, 0.5)
  assert.equal(T.itemsOf(list[0])[0].text.length, T.MAX_ITEM_LENGTH)
  list = T.addItems(list, "a", Array(150).fill("More").join("\n"), NOW, 0.6)
  assert.equal(T.itemsOf(list[0]).length, T.MAX_ITEMS)
  // Many removed: their ids are used again.
  const removed = Array.from({ length: T.MAX_KNOWN_ITEMS }, (_, i) => "r" + i)
  const [added] = T.addItems([task({})], "a", "One\nTwo", NOW, 0.999, removed)
  assert.deepEqual(Object.keys(added.checklist), ["r399", "r0"])
})

test("parseStore refuses a checklist it cannot read back", () => {
  for (const checklist of [[], "x", null, { i1: "1024 No mark" }, { i1: "-0 Zero" }, { i1: "-1  Space" }, { i1: "-1 " }, { "I-1": "-1 Id" }, { i1: "-1 " + "x".repeat(201) }])
    assert.equal(T.parseStore(JSON.stringify({ version: 4, tasks: [task({ checklist })] })).ok, false, JSON.stringify(checklist))
})

test("the next task has the checklist, unticked", () => {
  const list = T.setDone([task({ repeat: "1d", checklist: { i1: "x5 Salt" } })], "a", true, NOW)
  assert.deepEqual(plain(list[0].checklist), { i1: "-5 Salt" })
  assert.equal(T.setDone(list, "a", false, NOW).length, 1)
  assert.equal(T.setDone(T.tickItem(list, "a-r2", "i1", true), "a", false, NOW).length, 2)
})

test("start labels", () => {
  const labels = { "2026-11-13": "since yesterday", "2026-11-02": "since 2 Nov", [TODAY]: "from today", "2026-11-15": "from tomorrow", "2026-11-20": "from Fri", "2027-07-01": "from 1 Jul 2027" }
  for (const [start, label] of Object.entries(labels)) assert.equal(T.startLabel(start, TODAY), label)
  assert.equal(T.startLabel(null, TODAY), "")
})

test("focus: only open tasks that are starred, overdue, or due today", () => {
  const tasks = [
    task({ id: "none" }),
    task({ id: "overdue", due: "2026-11-01" }),
    task({ id: "today2", due: TODAY, createdAt: 3 }),
    task({ id: "today1", due: TODAY, createdAt: 2 }),
    task({ id: "tomorrow", due: "2026-11-15" }),
    task({ id: "starNoDate", starred: true, createdAt: 1 }),
    task({ id: "starToday", starred: true, due: TODAY }),
    task({ id: "starLater", starred: true, due: "2026-12-24" }),
    task({ id: "doneToday", due: TODAY, doneAt: NOW }),
    task({ id: "doneStar", starred: true, doneAt: NOW })
  ]
  const sections = plain(T.focusSections(tasks, TODAY))
  assert.deepEqual(
    sections.map((s) => [s.key, s.title, s.tasks.map((t) => t.id)]),
    [
      ["starred", "Starred", ["starToday", "starLater", "starNoDate"]],
      ["overdue", "Overdue", ["overdue"]],
      ["today", "Today", ["today1", "today2"]]
    ]
  )
  assert.deepEqual(
    tasks.filter((t) => T.inFocus(t, TODAY)).map((t) => t.id).sort(),
    ["overdue", "starLater", "starNoDate", "starToday", "today1", "today2"]
  )
  assert.equal(T.inFocus(null, TODAY), false)
  assert.deepEqual(plain(T.focusSections([task({ id: "none" })], TODAY)), [])
})

test("done tasks are grouped by completion day, newest first", () => {
  const tasks = [
    task({ id: "old", doneAt: new Date(2026, 10, 2, 8, 0).getTime() }),
    task({ id: "yesterday", doneAt: new Date(2026, 10, 13, 18, 0).getTime() }),
    task({ id: "early", doneAt: new Date(2026, 10, 14, 7, 0).getTime() }),
    task({ id: "late", doneAt: new Date(2026, 10, 14, 9, 0).getTime() }),
    task({ id: "open" })
  ]
  const sections = plain(T.doneSections(tasks, TODAY))
  assert.deepEqual(
    sections.map((s) => [s.title, s.tasks.map((t) => t.id)]),
    [
      ["Today", ["late", "early"]],
      ["Yesterday", ["yesterday"]],
      ["Mon, 2 Nov", ["old"]]
    ]
  )
  assert.equal(T.countOpen(tasks), 1)
  assert.equal(T.timeOfDay(new Date(2026, 10, 14, 7, 5).getTime()), "07:05")
})

test("typed dates, in English and German", () => {
  // Sat 14 Nov 2026.
  const cases = {
    "today": TODAY, "Heute": TODAY, "tom": "2026-11-15", "morgen": "2026-11-15", "Übermorgen": "2026-11-16",
    "fri": "2026-11-20", "Fr": "2026-11-20", "Freitag": "2026-11-20", "do.": "2026-11-19", "tu": "2026-11-17", "Di": "2026-11-17",
    "sat": "2026-11-21", "so": "2026-11-15", "next mon": "2026-11-16", "nächsten Montag": "2026-11-16",
    "in 3 days": "2026-11-17", "3d": "2026-11-17", "in 3 Tagen": "2026-11-17", "2w": "2026-11-28", "in einer Woche": "2026-11-21",
    "next week": "2026-11-21", "nächste Woche": "2026-11-21", "in a month": "2026-12-14", "3 Monate": "2027-02-14", "1 year": "2027-11-14",
    "15 jan": "2027-01-15", "15jan": "2027-01-15", "Jan 15": "2027-01-15", "january 15th, 2028": "2028-01-15", "15. Januar": "2027-01-15", "1 märz": "2027-03-01",
    "15 dec": "2026-12-15", "15. Dez.": "2026-12-15", "14 nov": TODAY, "13 nov": "2027-11-13", "3 okt 28": "2028-10-03",
    "15.1.": "2027-01-15", "15.1": "2027-01-15", "15.01.2027": "2027-01-15", "1.2.27": "2027-02-01", "24. 12.": "2026-12-24",
    "29 feb": "2028-02-29", "29.2.27": null, "31 apr": null,
    "15th": "2026-11-15", "13.": "2026-12-13", "31.": "2026-12-31", "2027-1-5": "2027-01-05",
    "": null, " ": null, "f": null, "m": null, "15": null, "to": null, "jan": null, "33.": null, "friday lunch": null, "1/2": null, "0 jan": null
  }
  for (const [text, expected] of Object.entries(cases)) assert.equal(T.parseDate(text, TODAY), expected, text)
})

test("what is saved is always the text JSON.stringify makes", () => {
  const text = (tasks, sync) => JSON.stringify({ version: 5, tasks, ...(sync ? { sync } : {}) }, null, 2) + "\n"
  let tasks = [task({ id: "a", checklist: { i1: "x1024 Milk" } }), task({ id: "constructor", text: "Two\\n \"lines\"", description: "one\ntwo" }), task({ id: "c" })]
  let sync = { device: "d", cursor: 0, stamps: { a: { text: "1" }, 9: {}, constructor: { text: "2" } }, pending: {}, gone: undefined, list: [], none: null, constructor: 1 }
  const same = () => assert.equal(T.serialize(tasks, sync), text(tasks, sync))
  same()
  tasks = T.toggleStar(tasks, "constructor")
  sync = { ...sync, cursor: 3, stamps: { ...sync.stamps, constructor: { text: "3" } }, pending: { constructor: true } }
  same()
  tasks = [tasks[2], tasks[0]]
  same()
  tasks = []
  sync = { ...sync, stamps: {} }
  same()
  sync = null
  same()
  // More than are kept.
  for (let n = 0; n < 3; n++) {
    tasks = Array.from({ length: 200 }, (_, i) => task({ id: `n${n}-${i}` }))
    same()
    tasks = tasks.slice(0, 2)
    same()
  }
})

test("a search finds what a task says now, also after many others are gone", () => {
  const found = (tasks, query) => plain(T.searchSections(tasks, TODAY, query)).flatMap((s) => s.tasks.map((t) => t.id))
  for (let n = 0; n < 5; n++) {
    const tasks = Array.from({ length: 200 }, (_, i) => task({ id: `t${i}`, text: `Round ${"abcdef"[n]}-`, description: `Number ${i}.` }))
    assert.deepEqual(found(tasks, `round ${"abcdef"[n]}- 177.`), ["t177"])
    assert.deepEqual(found(tasks, `round ${"abcdef"[n + 1]}-`), [])
    assert.deepEqual(found(tasks.slice(0, 1), "number"), ["t0"])
  }
  assert.ok(Object.keys(T.folded).length <= 300)
})

test("done tasks are under their own day when a clock set back repeats midnight", () => {
  process.env.TZ = "America/St_Johns"
  try {
    const at = (iso) => new Date(iso).getTime()
    // At 00:01 on 1 November 2009, it was 23:01 on 31 October again.
    const times = ["2009-11-01T12:00Z", "2009-11-01T03:45Z", "2009-11-01T03:15Z", "2009-11-01T02:30:30Z", "2009-11-01T01:00Z", "2009-10-31T15:00Z"].map(at)
    const sections = T.doneSections(times.map((doneAt, i) => task({ id: `t${i}`, doneAt })), "2009-11-02")
    for (const s of sections) for (const t of s.tasks) assert.equal(s.key, T.dateKey(new Date(t.doneAt)))
    assert.deepEqual(plain(sections).map((s) => s.tasks.length), [2, 1, 1, 2])
  } finally {
    process.env.TZ = "Europe/Berlin"
  }
})
