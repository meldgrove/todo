// Writes test/sync-vectors.json: what tasks.js, sync.js, and sync/crypto.mjs
// do, with places.js, for other implementations of the same rules (android/) to be tested
// against. Run it after changing one of them: node dev/sync-vectors.mjs
// test/vectors.test.mjs fails while the file is out of date.
import { readFileSync, writeFileSync } from "node:fs"
import { fileURLToPath } from "node:url"
import { Box } from "../sync/crypto.mjs"
import { Markdown, Places, Sync, Tasks } from "../sync/engine.mjs"

const FILE = new URL("../test/sync-vectors.json", import.meta.url)
const START = 1_800_000_000_000
const LIST_KEY = Buffer.from([...Array(32).keys()]).toString("base64url")

// The same numbers on every run.
function random(seed) {
  let state = seed
  return (n) => {
    state = (Math.imul(state, 1103515245) + 12345) >>> 0
    return Math.floor((state / 2 ** 32) * n)
  }
}

const plain = (value) => JSON.parse(JSON.stringify(value))

const texts = [
  "", " ", "Title", "  spaces \t around\n", "two\r\nlines\n\nmore", "nbsp\u00a0inside \u00a0", "\ufeffbom\ufeff", "\u2003em space\u2003",
  "\u0085next line\u0085", "\u200bzero width\u200b", "a".repeat(999) + "🎉", "a".repeat(998) + "🎉b", "a".repeat(995) + "     bbbbbb",
  "ä".repeat(1001), "👩‍👩‍👧".repeat(200), "\u001cseparator\u001f", "tab\tin\ttitle", "x\u2028y\u2029"
]
const descriptions = [...texts, "line\r\nline\rline\nline", "\n\n  indented\n", "b".repeat(9999) + "🎉", "c".repeat(9990) + "\n".repeat(20) + "d"]
const dates = ["2027-01-31", "2028-02-29", "2027-02-29", "2027-13-01", "2027-00-10", "2027-1-1", "27-01-01", "0099-01-01", "0100-01-01", "9999-12-31", "2027-01-01 ", "", "today"]

const typedDates = ["today", "Heute", "tom", "morgen", "Übermorgen", "fri", "Fr", "Freitag", "do.", "tu", "Di", "sat", "so", "next mon", "nächsten Montag", "in 3 days", "3d", "in 3 Tagen", "2w", "in einer Woche", "next week", "nächste Woche", "in a month", "3 Monate", "1 year", "15 jan", "15jan", "Jan 15", "january 15th, 2028", "15. Januar", "1 märz", "15 dec", "15. Dez.", "14 nov", "13 nov", "3 okt 28", "15.1.", "15.1", "15.01.2027", "1.2.27", "24. 12.", "29 feb", "29.2.27", "31 apr", "15th", "13.", "31.", "2027-1-5", "", " ", "f", "m", "15", "to", "jan", "33.", "friday lunch", "1/2", "0 jan"]

// Ticks, edits, removes, or moves one item of a task's checklist.
function oneItem(tasks, id, pick) {
  const task = Tasks.findTask(tasks, id)
  const items = task ? Tasks.itemsOf(task) : []
  if (items.length === 0) return tasks
  const item = items[pick(items.length)].id
  return [
    () => Tasks.tickItem(tasks, id, item, pick(3) > 0),
    () => Tasks.editItem(tasks, id, item, `Edited ${pick(9)}`),
    () => Tasks.removeItem(tasks, id, item),
    () => Tasks.moveItem(tasks, id, item, pick(items.length))
  ][pick(4)]()
}

// Lists on a few devices that change, sync, and lose answers, with a hub in
// between. Every step has its input and the state after it.
function story(seed) {
  const pick = random(seed)
  const steps = []
  const hub = { seq: 0, records: new Map() }
  const devices = ["aaaaaaaa", "bbbbbbbb", "cccccccc"].map((name, d) => {
    let tasks = []
    for (let i = 0; i < pick(4); i++) {
      tasks = tasks.concat([{ id: `t${pick(6)}`, text: `Before ${pick(3)}`, description: "", checklist: {}, start: pick(4) === 0 ? "2027-01-20" : null, due: null, repeat: pick(2) === 0 ? "1w" : null, starred: pick(2) === 1, createdAt: START - pick(5) * 1000, doneAt: pick(4) === 0 ? START - pick(3) * 1000 : null, kind: null, parent: null, order: null, focusOrder: null }])
        .filter((t, n, all) => all.findIndex((o) => o.id === t.id) === n)
    }
    const sync = Sync.start(tasks, name)
    steps.push({ op: "start", device: d, tasks, name, after: { tasks, sync } })
    return { tasks, sync, drift: (pick(3) - 1) * 60_000 }
  })
  const record = (op, d, input, after) => {
    steps.push(plain({ op, device: d, ...input, after }))
    devices[d].tasks = after.tasks
    devices[d].sync = after.sync
  }
  let now = START
  for (let i = 0; i < 28; i++) {
    now += pick(2000)
    const d = pick(devices.length)
    const { tasks, sync, drift } = devices[d]
    if (pick(2) === 0) {
      const id = tasks.length > 0 ? tasks[pick(tasks.length)].id : ""
      const next = [
        () => [{ id: `n${i}`, text: `New ${i}`, description: "", checklist: {}, start: pick(4) === 0 ? "2027-01-20" : null, due: null, repeat: null, starred: false, createdAt: now + drift, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }].concat(tasks),
        () => Tasks.editTask(tasks, id, `Title ${pick(4)}`, `Note ${pick(4)}`),
        () => Tasks.setDue(tasks, id, `2027-01-0${1 + pick(9)}`),
        () => Tasks.setStart(tasks, id, pick(4) === 0 ? "someday" : `2027-01-0${1 + pick(9)}`),
        () => Tasks.toggleStar(tasks, id),
        () => Tasks.addItems(tasks, id, `Item ${i}`, now, pick(1000) / 1000, Sync.removedItems(Tasks.findTask(tasks, id), sync)),
        () => oneItem(tasks, id, pick),
        () => Tasks.setRepeat(tasks, id, ["1w", "2d+", null][pick(3)]),
        () => Tasks.setDone(tasks, id, pick(3) > 0, now + drift, sync.deleted),
        () => Tasks.removeTask(tasks, id),
        () => Tasks.addTask(tasks, { text: `Place ${i}`, kind: ["area", "project", "heading"][pick(3)], parent: id || null }, now + drift, pick(1000) / 1000),
        () => Places.setParent(tasks, id, tasks.length > 0 ? tasks[pick(tasks.length)].id : null, now + drift),
        () => Places.moveInFocus(tasks, id, pick(3), "2027-01-20")
      ][pick(13)]()
      record("change", d, { now: now + drift, tasks: next }, { tasks: next, sync: Sync.changed(tasks, next, sync, now + drift) })
      continue
    }
    record("connect", d, { epoch: "hub" }, { tasks, sync: Sync.connected(sync, "hub") })
    let changes = plain([...hub.records.values()].filter((r) => r.seq > devices[d].sync.cursor).sort((a, b) => a.seq - b.seq))
    // Sometimes a record from a version that has only the first fields, one of a
    // newer version, a broken record, or one twice.
    if (changes.length > 0 && pick(5) === 0 && changes[0].record.fields) {
      delete changes[0].record.fields.start
      delete changes[0].record.fields.repeat
      for (const f in changes[0].record.fields) if (f.startsWith("item-")) delete changes[0].record.fields[f]
    }
    if (changes.length > 0 && pick(4) === 0 && changes[0].record.fields) changes[0].record.fields.color = [["red", 1.5, null, { a: true }][pick(4)], `${now}-0000-zzzzzzzz`]
    // An older version finishes a task without adding the next one.
    if (changes.length > 0 && pick(2) === 0 && changes[0].record.fields?.doneAt[0] === null) changes[0].record.fields.doneAt = [now, `${now}-0000-zzzzzzzz`]
    if (pick(6) === 0) changes.push({ seq: hub.seq, record: null })
    if (changes.length > 0 && pick(6) === 0) changes.push(changes[0])
    let merged = Sync.merge(devices[d].tasks, devices[d].sync, changes)
    record("merge", d, { changes }, merged)
    const out = Sync.outgoing(devices[d].tasks, devices[d].sync, 100)
    steps.push(plain({ op: "outgoing", device: d, records: [...out].sort((a, b) => (a.id < b.id ? -1 : 1)) }))
    const acks = []
    const conflicts = []
    for (const o of plain(out)) {
      const have = hub.records.get(o.id)
      if (have && have.seq !== o.base) conflicts.push(plain(have))
      else {
        hub.records.set(o.id, { seq: ++hub.seq, record: o.record })
        acks.push({ id: o.id, seq: hub.seq, revision: o.revision })
      }
    }
    if (pick(5) === 0) continue // the answer got lost
    merged = Sync.merge(devices[d].tasks, devices[d].sync, conflicts)
    record("merge", d, { changes: conflicts }, merged)
    record("sent", d, { acks }, { tasks: merged.tasks, sync: Sync.sent(merged.tasks, merged.sync, acks) })
  }
  return steps
}

// A device gets that a repeating task was finished and the next one deleted.
function ended() {
  const tasks = Tasks.setRepeat(Tasks.addTask([], { text: "Task" }, START, 0), Tasks.addTask([], { text: "Task" }, START, 0)[0].id, "1w")
  const id = tasks[0].id
  const sync = Sync.start(tasks, "aaaaaaaa")
  const { record } = plain(Sync.outgoing(tasks, sync, 1))[0]
  record.fields.doneAt = [START + 5, `${START + 5}-0000-bbbbbbbb`]
  const changes = [{ seq: 1, record }, { seq: 2, record: { v: 1, id: `${id}-r2`, deleted: `${START + 6}-0000-bbbbbbbb` } }]
  // The same tasks on a device that had none: one finished by an older
  // version, one before sync was turned on.
  const empty = Sync.start([], "cccccccc")
  const before = plain(record)
  before.id = "before"
  before.fields.doneAt[1] = `${START + 5}-0000-00000000`
  const first = [{ seq: 1, record }, { seq: 2, record: before }]
  return plain([
    { op: "start", device: 0, tasks, name: "aaaaaaaa", after: { tasks, sync } },
    { op: "merge", device: 0, changes, after: Sync.merge(tasks, sync, changes) },
    { op: "start", device: 1, tasks: [], name: "cccccccc", after: { tasks: [], sync: empty } },
    { op: "merge", device: 1, changes: first, after: Sync.merge([], empty, first) }
  ])
}

function searches() {
  const pick = random(13)
  const words = ["Zahnärztin", "Straße", "STRASSE", "Crème", "Creme", "cre\u0300me", "İstanbul", "ΣΟΦΟΣ", "paper", "Papers", "a", "7", "🎉"]
  const some = (n) => [...Array(1 + pick(n))].map(() => words[pick(words.length)])
  const tasks = [...Array(40).keys()].map((i) => ({
    id: `t${i}`, text: some(2).join(" "), description: pick(4) === 0 ? `- ${some(12).join(" ")} **${some(3).join(" ")}** [${words[pick(8)]}](https://x.org/${pick(2) ? "zahn" : "7"})` : some(4).join(pick(2) ? "\n" : " "), checklist: pick(3) ? {} : { a: `-1024 ${some(2).join(" ")}` },
    start: null, due: pick(3) ? null : Tasks.addDays(TODAY, pick(9) - 4), repeat: null, starred: pick(6) === 0, createdAt: START + i, doneAt: pick(3) ? null : START + pick(9) * 1000,
    kind: pick(6) ? null : ["area", "project", "heading"][pick(3)], parent: null, order: null, focusOrder: null
  }))
  const queries = ["", " ", "zahn", "strasse", "creme pap", "istanbul", "σοφος", "i\u0307", "7\ta", "ss a", "🎉", "x", ...[...Array(20)].map(() => some(3).join("\u00a0"))]
  return { today: TODAY, tasks, queries: queries.map((query) => {
    const found = Tasks.searchSections(tasks, TODAY, query)
    const ids = (key) => (found.find((s) => s.key === key)?.tasks ?? []).map((t) => t.id)
    return { query, places: ids("places"), open: ids("open"), done: ids("done"), excerpts: tasks.map((t) => Tasks.searchExcerpt(t, query, Markdown.plain)) }
  }) }
}

function markdown() {
  const pick = random(11)
  const parts = ["*", "**", "***", "_", "__", "~~", "`", "``", "```", "\\", "[", "](", ")", "(", "https://x.org", "http://y.org/a_b", "mailto:a@b.org", "javascript:x", "![", "![a](https://x.org/a.png)", "[a](http://x.org)", " #", " ## ", "<", ">", "# ", "## ", "- ", "1. ", "[x] ", "> ", "---",
    " ", " ", " ", "\n", "\n", "\t", "  ", ".", "!", "a", "b", "word", "Ünï", "🎉", "“", "\u00a0", "\u2028", "7"]
  const texts = ["# Title #\n- a\n  - [ ] b\n    12) c\n> q\n***\n~~~ js\n*x*\n~~\n~~~~\n**a *b*** [c](https://x.org/(d)) (https://y.org)."]
  for (let i = 0; i < 400; i++) texts.push([...Array(1 + pick(14))].map(() => parts[pick(parts.length)]).join(""))
  return texts.map((text) => [text, Markdown.parse(text)])
}

const good = { v: 1, id: "t1", createdAt: START, fields: Object.fromEntries(
  [["text", "Task"], ["description", ""], ["due", null], ["starred", false], ["doneAt", null]].map(([f, v]) => [f, [v, `${START}-0000-aaaaaaaa`]])) }
const field = (name, value) => ({ ...good, fields: { ...good.fields, [name]: value } })
const stamp = `${START}-0000-aaaaaaaa`
const records = [
  good, { ...good, v: 2 }, { ...good, v: 3 }, { ...good, id: "" }, { ...good, id: "a b" }, { ...good, id: "x".repeat(65) }, { ...good, createdAt: 0 },
  { ...good, createdAt: -1 }, { ...good, createdAt: 1.5 }, { ...good, createdAt: "1" }, { ...good, createdAt: 8640000000000001 }, { ...good, createdAt: null },
  { ...good, fields: [] }, { ...good, fields: {} }, field("text", ["", stamp]), field("text", [" x", stamp]), field("text", ["x".repeat(1001), stamp]),
  field("text", ["x", "yesterday"]), field("text", ["x"]), field("text", null), field("description", ["a\r\nb", stamp]), field("description", ["a\nb", stamp]),
  field("due", ["2027-02-30", stamp]), field("due", ["2027-02-28", stamp]), field("start", ["2027-02-30", stamp]), field("start", ["2027-02-28", stamp]), field("start", [null, stamp]), field("start", ["someday", stamp]), field("start", ["Someday", stamp]), field("due", ["someday", stamp]), field("item-a1", ["-1 Milk", stamp]), field("item-a1", ["x1024 Milk", stamp]), field("item-a1", [null, stamp]), field("item-a1", ["-0 Milk", stamp]), field("item-a1", ["-1  Milk", stamp]), field("item-a1", ["-1 ", stamp]), field("item-a1", ["-1 a\u2028b", stamp]), field("item-a1", ["-1 " + "x".repeat(201), stamp]), field("item-a1", ["-1234567890123456 x", stamp]), field("item-a1", [7, stamp]), field("item-A", [7, stamp]), field("item-a1", ["-1 Milk", "no"]),
  field("repeat", ["2w", stamp]), field("repeat", ["3m+", stamp]), field("repeat", ["1m@31", stamp]), field("repeat", ["1w@31", stamp]), field("repeat", ["1m@28", stamp]), field("repeat", ["0d", stamp]), field("repeat", ["1000d", stamp]), field("repeat", [7, stamp]), field("starred", ["yes", stamp]), field("starred", [null, stamp]), field("doneAt", [0, stamp]),
  field("doneAt", [START, stamp]), field("doneAt", [1.5, stamp]), field("kind", ["area", stamp]), field("kind", ["folder", stamp]), field("parent", ["t2", stamp]), field("parent", ["", stamp]), field("order", ["0m1i", stamp]), field("order", ["0m10", stamp]), field("order", ["A", stamp]), field("focusOrder", ["i".repeat(201), stamp]), field("focusOrder", [null, stamp]), field("color", ["red", stamp]), field("color", ["red", "no"]),
  { v: 1, id: "t1", deleted: stamp }, { v: 1, id: "t1", deleted: "no" }, { v: 1, id: "t1", deleted: null }, null, [], "t1"
]

const TODAY = "2027-01-15"
function views() {
  const pick = random(7)
  const tasks = [...Array(60).keys()].map((i) => ({
    id: `t${i}`, text: `Task ${i}`, description: "", checklist: {}, start: pick(3) === 0 ? Tasks.addDays(TODAY, pick(12) - 5) : pick(3) === 0 ? "someday" : null,
    due: pick(4) === 0 ? null : Tasks.addDays(TODAY, pick(12) - 5), repeat: null, starred: pick(5) === 0,
    createdAt: START + pick(10), doneAt: pick(3) === 0 ? START + i * 1000 : null, kind: null, parent: null, order: null, focusOrder: null
  }))
  const ids = (sections) => sections.map((s) => ({ key: s.key, tasks: s.tasks.map((t) => t.id) }))
  return { today: TODAY, tasks, open: ids(Tasks.openSections(tasks, TODAY)) }
}

// Areas, projects, headings, and tasks in them, in every list, and changes to
// them one after the other: the tasks each changed, and the lists after it.
function lists() {
  const pick = random(17)
  const kinds = [...Array(4).fill("area"), ...Array(6).fill("project"), ...Array(6).fill("heading"), ...Array(54).fill(null)]
  const make = (i, kind) => ({
    id: `t${i}`, text: `Task ${i}`, description: "", checklist: {}, start: kind || pick(3) ? null : pick(4) ? Tasks.addDays(TODAY, pick(50) - 5) : "someday",
    due: kind || pick(4) ? null : Tasks.addDays(TODAY, pick(60) - 5), repeat: pick(8) ? null : "1w", starred: !kind && pick(9) === 0,
    createdAt: START + pick(5), doneAt: kind === "area" || kind === "heading" || pick(8) ? null : START + i * 1000,
    kind, parent: pick(5) ? `t${pick(18)}` : null, order: pick(3) ? null : Places.timeKey(START + pick(30)), focusOrder: pick(4) ? null : Places.between("", "z".repeat(1 + pick(3)))
  })
  let tasks = kinds.map((kind, i) => make(i, kind))
  const state = () => {
    const places = Places.places(tasks).map((p) => [p.task.id, p.inArea])
    return {
      places, counts: Places.counts(tasks, TODAY), progress: places.map(([id]) => Places.progressOf(tasks, id)),
      sections: [...Places.VIEWS, ...tasks.filter((t) => t.kind !== null && t.doneAt === null).map((t) => t.id), "gone"]
        .map((view) => ({ view, sections: Places.sections(tasks, view, TODAY).map((s) => ({ key: s.key, day: s.day ?? null, place: s.place ?? null, tasks: s.tasks.map((t) => t.id) })) }))
    }
  }
  const steps = [plain({ op: "start", changed: tasks, ...state() })]
  for (let i = 0; i < 80; i++) {
    const [a, b, c] = [0, 0, 0].map(() => tasks[pick(tasks.length)].id)
    const focus = Places.sections(tasks, "focus", TODAY)[0]?.tasks ?? []
    const now = START + 1000 * i
    // Two that were made in the same moment, or the same one twice.
    const [d, e = d] = tasks.filter((t) => Places.orderKey(t) === Places.orderKey(Tasks.findTask(tasks, b))).map((t) => t.id).sort()
    const [op, args, next] = [
      () => ["move", { id: a, before: b, after: c, now }, Places.move(tasks, a, b, c, now)],
      () => ["move", { id: a, before: null, after: c, now, parent: b }, Places.move(tasks, a, null, c, now, b)],
      () => ["move", { id: a, before: b, after: null, now, parent: null }, Places.move(tasks, a, b, null, now, null)],
      () => ["move", { id: a, before: d, after: e, now }, Places.move(tasks, a, d, e, now)],
      () => ["parent", { id: a, parent: b, now }, Places.setParent(tasks, a, b, now)],
      () => ["focus", { id: focus.length ? focus[pick(focus.length)].id : a, index: pick(6) }],
      () => ["focus", { id: focus.length ? focus[pick(focus.length)].id : a, index: pick(6) }],
      () => ["finish", { id: a, now }, Places.finishProject(tasks, a, now)],
      () => ["remove", { id: a }, Places.remove(tasks, a)],
      () => ["clear", {}, Places.clearDone(tasks)]
    ][i === 79 ? 9 : pick(9)]()
    const before = tasks
    tasks = plain(op === "focus" ? Places.moveInFocus(tasks, args.id, args.index, TODAY) : next)
    const was = new Map(before.map((t) => [t.id, JSON.stringify(t)]))
    const changed = tasks.filter((t) => was.get(t.id) !== JSON.stringify(t))
    const gone = before.filter((t) => !tasks.some((o) => o.id === t.id)).map((t) => t.id)
    if (changed.length + gone.length === 0) continue
    steps.push(plain({ op, ...args, changed, gone, ...state(), undone: Places.undo(tasks, before, tasks).length }))
  }
  const seeds = [...Array(60)].map(() => [Places.timeKey(START + pick(5)), Places.timeKey(START + pick(5))])
  return {
    today: TODAY, steps, keys: [...seeds, ["", null], ["", "1"], ["", "01"], ["z", null], ["zz", null], ["a", "b"], ["a", "a1"], ["abc", "abd"], ["b", "a"]].map(([a, b]) => [a, b, Places.between(a, b)]),
    ends: ["Buy milk friday", "Milk on 3 feb", "Steuer bis 31.5.", "Call in 3 days", "Bake someday", "friday", "2 l milk", "Was sagt er so", "Chapter 12", "", "Milk", "a  b\tmorgen", "Reise nächste Woche"]
      .map((text) => [text, Places.dayAtEnd(text, TODAY)])
  }
}

// Rows let go at another place, in the lists as they were some steps before:
// what each changed. After some, another one is deleted.
function drops() {
  const pick = random(26)
  const kinds = [...Array(3).fill("area"), ...Array(7).fill("project"), ...Array(6).fill("heading"), ...Array(24).fill(null)]
  const start = kinds.map((kind, i) => ({
    id: `t${i}`, text: `Task ${i}`, description: "", checklist: {}, start: null, due: null, repeat: null, starred: !kind && pick(3) === 0, createdAt: START + pick(20), doneAt: null, kind,
    parent: kind === "project" && pick(3) ? `t${pick(3)}` : kind === "heading" ? `t${3 + pick(3)}` : !kind && pick(5) ? `t${pick(16)}` : null, order: null, focusOrder: null
  }))
  const lists = ["sidebar", "focus", "inbox", "someday", "upcoming", ...start.slice(0, 10).map((t) => t.id)]
  const rows = (tasks, list) => list === "sidebar" ? Places.places(tasks).map((p) => p.task.id)
    : Places.sections(tasks, list, TODAY).flatMap((s) => [s.place ?? `title ${s.key}`, ...s.tasks.map((t) => t.id)])
  const past = [start]
  const steps = []
  for (let i = 0; i < 240; i++) {
    const tasks = past[0]
    const now = START + 1000 * i
    const list = lists[pick(2) ? pick(3) : pick(lists.length)]
    const shown = rows(past[pick(past.length)], list)
    const movable = shown.filter((key) => Tasks.findTask(tasks, key))
    if (movable.length === 0) continue
    const id = movable[pick(movable.length)]
    shown.splice(shown.indexOf(id), 1)
    shown.splice(pick(shown.length + 1), 0, id)
    // A folded area hides its projects.
    const folded = list === "sidebar" && pick(3) === 0 ? [`t${pick(3)}`] : []
    const seen = shown.filter((key) => key === id || !folded.includes(Tasks.findTask(tasks, key)?.parent))
    const next = plain(Places.drop(tasks, list, seen, id, TODAY, now, folded))
    const was = new Map(tasks.map((t) => [t.id, JSON.stringify(t)]))
    const removed = pick(8) ? null : `t${3 + pick(37)}`
    steps.push(plain({
      list, shown: seen, folded, id, now, changed: next.filter((t) => was.get(t.id) !== JSON.stringify(t)),
      up: Places.stepped(tasks, list, id, -1, TODAY), down: Places.stepped(tasks, list, id, 1, TODAY), removed
    }))
    past.unshift(removed ? plain(Places.remove(next, removed)) : next)
    past.length = Math.min(past.length, 4)
  }
  return { today: TODAY, tasks: start, steps }
}

// What setting a date or a star does to the others.
function changes() {
  const out = []
  for (const start of [null, "2027-01-20", "someday"]) for (const due of [null, "2027-01-25"]) for (const starred of [false, true]) {
    const task = { id: "t1", text: "Task", description: "", checklist: {}, start, due, repeat: "1m@31", starred, createdAt: START, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }
    out.push({
      task,
      start: [null, "2027-01-05", "someday"].map((to) => ({ to, task: Tasks.setStart([task], "t1", to)[0] })),
      due: [null, "2027-01-06"].map((to) => ({ to, task: Tasks.setDue([task], "t1", to)[0] })),
      plan: [null, "2027-01-15", "2027-01-22", "2027-01-30", "someday"].map((to) => ({ to, task: Places.plan([task], "t1", to, TODAY)[0] })),
      star: Tasks.toggleStar([task], "t1")[0],
      add: Tasks.addTask([], task, START, 0)[0]
    })
  }
  return out
}

// Changes to a checklist, one after the other, with the items after each.
function checklists() {
  let list = [{ id: "t1", text: "Task", description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: START, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }]
  const step = (op, args, next) => {
    list = next
    return { op, ...args, checklist: list[0].checklist, items: Tasks.itemsOf(list[0]).map((i) => i.id), progress: Tasks.progress(list[0]) }
  }
  const add = (text, now, random, removed = []) => step("add", { text, now, random, removed }, Tasks.addItems(list, "t1", text, now, random, removed))
  const at = (n) => Tasks.itemsOf(list[0])[n].id
  const tick = (n, done) => step("tick", { item: at(n), done }, Tasks.tickItem(list, "t1", at(n), done))
  const edit = (n, text) => step("edit", { item: at(n), text }, Tasks.editItem(list, "t1", at(n), text))
  const move = (n, to) => step("move", { item: at(n), to }, Tasks.moveItem(list, "t1", at(n), to))
  const steps = [
    add("Bread\n\n- [x] Milk\r\n  * Eggs\n[ ] Tea\n-no list\n- \n+\tJam\u2028x", START, 0.25), tick(0, true), tick(1, false), tick(1, false),
    edit(2, " Six\teggs "), edit(0, ""), move(3, 0), move(0, 4), move(1, 9), move(2, -1), move(1, 1), add("x".repeat(250), START + 1, 0.5)
  ]
  for (let i = 0; i < 24; i++) steps.push(move(2, 0))
  steps.push(add(Array(120).fill("Many").join("\n"), START + 2, 0.75))
  list = [{ ...list[0], checklist: {} }]
  steps.push(step("clear", {}, list), add("One\nTwo", START + 3, 0.999, Array.from({ length: 400 }, (_, i) => `r${i}`)))
  return steps
}

// The task after a repeating one, for different dates and days it is done on.
function repeats() {
  const out = []
  const at = (day) => new Date(`${day}T12:00:00`).getTime()
  const dates = [[null, null], [null, "2027-01-31"], ["2027-01-28", "2027-01-31"], ["2027-01-31", null], ["2027-02-03", "2027-01-31"], ["someday", null], [null, "2024-02-29"], [null, "2027-02-28"], ["9999-12-01", null]]
  for (const repeat of ["1d", "3d", "1w", "2w", "1m", "3m", "1m@31", "1m@30", "1y", "1y@29", "10d+", "2w+", "1m+", "1y+", "999y+"]) for (const [start, due] of dates) {
    for (const done of ["2027-01-10", "2027-01-31", "2028-02-28"]) {
      const task = { id: "t1", text: "Task", description: "Note", checklist: {}, start, due, repeat, starred: true, createdAt: START, doneAt: at(done), kind: null, parent: "p1", order: "abc", focusOrder: "x" }
      const next = Tasks.nextTask(task, "t1-r2")
      out.push({ start, due, repeat, done, next: next && { start: next.start, due: next.due, repeat: next.repeat, parent: next.parent, order: next.order } })
    }
  }
  return out
}

// Finishing and opening again: the ids of the tasks after each step.
function turns() {
  const task = { id: "t1", text: "Task", description: "", checklist: {}, start: null, due: "2027-01-15", repeat: "1w", starred: false, createdAt: START - 9, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }
  const ids = (list) => list.map((t) => [t.id, t.doneAt !== null])
  const done = Tasks.setDone([task], "t1", true, START)
  const edited = Tasks.editTask(done, "t1-r2", "Changed", "")
  return {
    task, now: START, done: ids(done), undone: ids(Tasks.setDone(done, "t1", false, 0)), undoneEdited: ids(Tasks.setDone(edited, "t1", false, 0)),
    deleted: ids(Tasks.setDone([task], "t1", true, START, { "t1-r2": "x", "t1-r3": "x" })), twice: ids(Tasks.setDone(done, "t1-r2", true, START + 5)),
    undoneLater: ids(Tasks.setDone(done.map((t) => t.id === "t1" ? { ...t, doneAt: START + 9 } : t), "t1", false, 0)),
    there: ids(Tasks.setDone(Tasks.setDone(edited, "t1", false, 0), "t1", true, START))
  }
}

// Tasks files of this version and those before, and what they are read as.
function files() {
  const old = (id, more) => ({ id, text: id, description: "", due: null, starred: false, createdAt: START, doneAt: null, ...more })
  const stamps = Object.fromEntries(["text", "description", "due", "starred", "doneAt"].map((f) => [f, `${START}-0000-aaaaaaaa`]))
  const kept = (value, n) => [value, `${START + n}-0000-bbbbbbbb`]
  const sync = {
    device: "aaaaaaaa", clock: `${START + 5}-0000-bbbbbbbb`, epoch: "hub", cursor: 3, stamps: { t1: stamps, t2: stamps, t3: stamps },
    extra: { t1: { start: kept("2027-07-01", 5), color: kept("red", 4) }, t2: { start: kept(null, 3) }, t3: { start: kept("soon", 2), "item-a1": kept("x1024 Milk", 1), "item-b2": kept(null, 1), "item-c3": kept(7, 1) } },
    deleted: {}, seen: { t1: 1, t2: 2, t3: 3 }, pending: {}
  }
  return [
    { version: 1, tasks: [{ id: "t1", text: "t1", createdAt: 7 }] },
    { version: 2, tasks: [old("t1", { due: "2027-01-05" })] },
    { version: 3, tasks: [old("t1"), old("t2"), old("t3")], sync },
    { version: 4, tasks: [old("t1", { start: "2027-01-05" })] },
    { version: 4, tasks: [old("t1", { color: "red" })] },
    { version: 4, tasks: [old("t1", { checklist: { a1: "-1024 Milk", b2: "x2048 Bread" } })] },
    { version: 4, tasks: [old("t1", { checklist: { a1: "Milk" } })] },
    { version: 4, tasks: [old("t1", { checklist: [] })] },
    { version: 4, tasks: [old("t1")], sync: { ...sync, stamps: { t1: stamps }, extra: { t1: { parent: kept("p1", 2), kind: kept("folder", 2), order: kept("a0", 2) } } } },
    { version: 5, tasks: [old("t1", { kind: "project", parent: null, order: "abc", focusOrder: "1" })] },
    { version: 5, tasks: [old("t1", { kind: "folder" })] },
    { version: 5, tasks: [old("t1", { order: "ab0" })] },
    { version: 5, tasks: [old("t1", { parent: "a b" })] },
    { version: 6, tasks: [] }
  ].map((file) => {
    const read = Tasks.parseStore(JSON.stringify(file))
    return { file, read: !read.ok ? null : read.sync ? Sync.readState(read.sync, read.tasks) : { tasks: read.tasks, sync: null } }
  })
}

// blobs: made once, since every encryption uses new random numbers.
export function vectors(blobs) {
  const box = new Box(LIST_KEY)
  return plain({
    about: "Written by dev/sync-vectors.mjs; do not edit.",
    titles: texts.map((text) => [text, Tasks.cleanText(text)]),
    descriptions: descriptions.map((text) => [text, Tasks.cleanDescription(text)]),
    dates: dates.map((date) => [date, Tasks.isDateKey(date)]),
    typedDates: [TODAY, "2028-02-29", "2026-12-31"].map((today) => ({ today, days: typedDates.map((text) => [text, Tasks.parseDate(text, today)]) })),
    someday: ["someday", "Some", " Irgendwann ", "som", "sometimes", "so", "", "4"].map((text) => [text, Tasks.parseStart(text, TODAY) === "someday"]),
    labels: [-400, -7, -2, -1, 0, 1, 2, 6, 7, 30, 400].map((n) => Tasks.addDays(TODAY, n)).map((due) => ({ due, today: TODAY, ...Tasks.dueInfo(due, TODAY) })),
    stamps: [["", START], [`${START}-0000-aaaaaaaa`, START + 1], [`${START}-0009-aaaaaaaa`, START], [`${START}-ffff-aaaaaaaa`, START - 5]]
      .map(([clock, now]) => ({ clock, now, device: "bbbbbbbb", next: Sync.nextStamp(clock, now, "bbbbbbbb") })),
    records: records.map((record) => ({ record, valid: Sync.isRecord(record) })),
    views: views(),
    lists: lists(),
    drops: drops(),
    changes: changes(),
    repeats: repeats(),
    checklists: checklists(),
    turns: turns(),
    markdown: markdown(),
    searches: searches(),
    files: files(),
    crypto: { key: LIST_KEY, check: box.check, ids: ["t1", "demo5", "A_-z"].map((id) => [id, box.hubId(id)]), blobs },
    stories: [...[1, 2, 3, 4, 5, 6, 7, 8].map(story), ended()]
  })
}

export const stored = () => JSON.parse(readFileSync(FILE, "utf8"))

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const box = new Box(LIST_KEY)
  let blobs = []
  try { blobs = stored().crypto.blobs ?? [] } catch { /* a new file */ }
  // Records stay as they are, until their format is replaced.
  if (!blobs.length || blobs.some(({ id, blob }) => !box.open(id, blob))) {
    blobs = [good, field("description", ["Grüße 🎉 ".repeat(40).trim(), stamp]), { v: 1, id: "t1", deleted: stamp }]
      .map((record) => ({ id: box.hubId(record.id), blob: box.seal(record), record }))
  }
  writeFileSync(FILE, JSON.stringify(vectors(blobs)) + "\n")
}
