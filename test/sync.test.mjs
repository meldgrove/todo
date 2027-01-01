// Unit tests for sync.js. Run: node --test test/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { Places as P, Sync as S, Tasks as T } from "../sync/engine.mjs"

const plain = (value) => JSON.parse(JSON.stringify(value))
const NOW = 1_800_000_000_000

// A device with its own list, clock, and hub connection.
class Device {
  constructor(name, tasks = []) {
    this.tasks = tasks
    this.sync = S.start(tasks, name)
    this.offset = 0
  }
  edit(change, now) {
    const next = change(this.tasks)
    this.sync = S.changed(this.tasks, next, this.sync, now + this.offset)
    this.tasks = next
  }
  merge(changes) {
    const result = S.merge(this.tasks, this.sync, changes)
    this.tasks = result.tasks
    this.sync = result.sync
    return result
  }
  task(id) { return T.findTask(this.tasks, id) }
}

// What hub/src/index.js does with records, without network and encryption.
class Hub {
  constructor(epoch = "hub") {
    this.epoch = epoch
    this.seq = 0
    this.records = new Map()
  }
  sync(device, { limit = 1000, loseAnswer = false } = {}) {
    device.sync = S.connected(device.sync, this.epoch)
    device.merge([...this.records.values()].filter((r) => r.seq > device.sync.cursor).sort((a, b) => a.seq - b.seq).map(plain))
    for (let i = 0; i < 20; i++) {
      const out = plain(S.outgoing(device.tasks, device.sync, limit))
      if (out.length === 0) return
      const acks = []
      const conflicts = []
      for (const { id, base, revision, record } of out) {
        const have = this.records.get(id)
        if (have && have.seq !== base) conflicts.push(plain(have))
        else {
          this.records.set(id, { seq: ++this.seq, record })
          acks.push({ id, seq: this.seq, revision })
        }
      }
      if (loseAnswer) return
      device.merge(conflicts)
      device.sync = S.sent(device.tasks, device.sync, acks)
    }
    assert.fail("never done sending")
  }
}

const add = (text, id) => (tasks) => T.addTask(tasks, { text }, NOW, 0.5).map((t, i) => i === 0 ? { ...t, id } : t)
const content = (device) => plain(device.tasks).sort((a, b) => a.id < b.id ? -1 : 1)

test("a stamp is later than every one seen, also with a slow clock", () => {
  const first = S.nextStamp("", NOW, "aaaaaaaa")
  const second = S.nextStamp(first, NOW - 5000, "bbbbbbbb")
  assert.equal(first, `${NOW}-0000-aaaaaaaa`)
  assert.equal(second, `${NOW}-0001-bbbbbbbb`)
  assert.equal(S.nextStamp(`${NOW}-ffff-aaaaaaaa`, NOW, "bbbbbbbb"), `${NOW + 1}-0000-bbbbbbbb`)
})

test("edits of different fields made offline both survive", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  a.edit(add("Call the dentist", "t1"), NOW)
  hub.sync(a); hub.sync(b)
  a.edit((t) => T.editTask(t, "t1", "Call the dentist back", ""), NOW + 1000)
  b.edit((t) => T.setDue(t, "t1", "2027-01-04"), NOW + 2000)
  hub.sync(b); hub.sync(a); hub.sync(b)
  assert.deepEqual(content(a), content(b))
  assert.equal(a.task("t1").text, "Call the dentist back")
  assert.equal(a.task("t1").due, "2027-01-04")
})

test("the later edit of one field wins, whoever syncs first", () => {
  for (const order of [["a", "b"], ["b", "a"]]) {
    const hub = new Hub()
    const d = { a: new Device("aaaaaaaa"), b: new Device("bbbbbbbb") }
    d.a.edit(add("Task", "t1"), NOW)
    hub.sync(d.a); hub.sync(d.b)
    d.a.edit((t) => T.editTask(t, "t1", "Earlier", ""), NOW + 1000)
    d.b.edit((t) => T.editTask(t, "t1", "Later", ""), NOW + 2000)
    for (const name of [...order, ...order]) hub.sync(d[name])
    assert.equal(d.a.task("t1").text, "Later")
    assert.equal(d.b.task("t1").text, "Later")
  }
})

test("a device whose clock is an hour slow can still change what it has seen", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  b.offset = -3_600_000
  a.edit(add("Task", "t1"), NOW)
  hub.sync(a); hub.sync(b)
  b.edit((t) => T.setDone(t, "t1", true, NOW), NOW + 1000)
  hub.sync(b); hub.sync(a)
  assert.equal(a.task("t1").doneAt, NOW)
})

test("a deleted task stays deleted, also when it was edited later elsewhere", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  a.edit(add("Task", "t1"), NOW)
  hub.sync(a); hub.sync(b)
  a.edit((t) => T.removeTask(t, "t1"), NOW + 1000)
  b.edit((t) => T.editTask(t, "t1", "Still here", ""), NOW + 9000)
  hub.sync(a); hub.sync(b); hub.sync(a)
  assert.deepEqual([a.tasks.length, b.tasks.length], [0, 0])
  assert.equal(S.pendingCount(b.sync), 0)
  const c = new Device("cccccccc")
  hub.sync(c)
  assert.equal(c.tasks.length, 0)
})

test("turning on sync joins two lists and keeps every task", () => {
  const task = (id, text) => ({ id, text, description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: NOW, doneAt: null, kind: null, parent: null, order: null, focusOrder: null })
  const hub = new Hub()
  const a = new Device("aaaaaaaa", [task("t1", "On the laptop")])
  const b = new Device("bbbbbbbb", [task("t2", "On the phone")])
  hub.sync(a); hub.sync(b); hub.sync(a)
  assert.deepEqual(content(a).map((t) => t.text), ["On the laptop", "On the phone"])
  assert.deepEqual(content(a), content(b))
})

test("a checklist too long for the hub waits, and holds up nothing else", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  const full = (random) => (tasks) => T.addItems(tasks, "t1", Array(T.MAX_ITEMS).fill("\u6f22".repeat(T.MAX_ITEM_LENGTH)).join("\n"), NOW, random)
  a.edit(add("Task", "t1"), NOW)
  a.edit((t) => T.editTask(t, "t1", "Task", "\u6f22".repeat(T.MAX_DESCRIPTION_LENGTH)), NOW)
  hub.sync(a); hub.sync(b)
  a.edit(full(0.1), NOW + 1)
  b.edit(full(0.2), NOW + 1)
  hub.sync(a); hub.sync(b)
  b.edit(add("Other", "t2"), NOW + 2)
  hub.sync(b); hub.sync(a)
  assert.equal(T.itemsOf(b.task("t1")).length, 2 * T.MAX_ITEMS)
  assert.equal(S.pendingCount(b.sync), 1)
  assert.equal(a.task("t2").text, "Other")
  b.edit((t) => T.itemsOf(b.task("t1")).slice(0, T.MAX_ITEMS).reduce((l, i) => T.removeItem(l, "t1", i.id), t), NOW + 3)
  hub.sync(b); hub.sync(a)
  assert.equal(S.pendingCount(b.sync), 0)
  assert.deepEqual(content(a), content(b))
})

test("a task changed while its record was on the way is sent again", () => {
  const a = new Device("aaaaaaaa")
  a.edit(add("Task", "t1"), NOW)
  const [sent] = S.outgoing(a.tasks, a.sync, 10)
  a.edit((t) => T.toggleStar(t, "t1"), NOW + 1)
  a.sync = S.sent(a.tasks, a.sync, [{ id: "t1", seq: 1, revision: sent.revision }])
  assert.equal(S.pendingCount(a.sync), 1)
  assert.equal(S.outgoing(a.tasks, a.sync, 10)[0].base, 1)
})

test("a new hub gets everything again, deletions too", () => {
  const a = new Device("aaaaaaaa")
  a.edit(add("Stays", "t1"), NOW)
  a.edit(add("Goes", "t2"), NOW)
  a.edit((t) => T.removeTask(t, "t2"), NOW + 1)
  new Hub("one").sync(a)
  const second = new Hub("two")
  second.sync(a)
  assert.equal(second.records.size, 2)
  assert.equal(a.sync.epoch, "two")
})

test("fields of a newer version are kept and passed on", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  a.edit(add("Task", "t1"), NOW)
  hub.sync(a)
  hub.records.get("t1").record.fields.color = ["red", `${NOW + 1}-0000-zzzzzzzz`]
  hub.sync(b)
  b.edit((t) => T.editTask(t, "t1", "Changed", ""), NOW + 1000)
  hub.sync(b)
  assert.equal(hub.records.get("t1").record.fields.color[0], "red")
  assert.equal(b.task("t1").color, undefined)
  assert.ok(S.readState(plain(b.sync), b.tasks))
})

// The tasks file of this device had it run a version with only the first fields.
function older(device) {
  const sync = plain(device.sync)
  for (const [id, stamps] of Object.entries(sync.stamps)) {
    for (const f of Object.keys(stamps).filter((f) => !S.FIRST_FIELDS.includes(f))) {
      if (stamps[f] !== S.NEVER) sync.extra[id] = { ...sync.extra[id], [f]: [S.valueOf(device.task(id), f), stamps[f]] }
      delete stamps[f]
    }
  }
  return JSON.stringify({ version: 3, tasks: plain(device.tasks).map(({ start, repeat, checklist, kind, parent, order, focusOrder, ...task }) => task), sync })
}

test("a start date survives a device whose version does not know it yet", () => {
  const hub = new Hub()
  const a = new Device("aaaaaaaa")
  a.edit(add("Task", "t1"), NOW)
  a.edit(add("Other", "t2"), NOW)
  hub.sync(a)
  assert.equal("start" in hub.records.get("t1").record.fields, false)
  a.edit((t) => T.setStart(t, "t1", "2027-07-01"), NOW + 1000)
  hub.sync(a)
  assert.equal(hub.records.get("t1").record.fields.start[0], "2027-07-01")

  // The older version kept the field apart; after its update it is a start date.
  const file = T.parseStore(older(a))
  assert.equal(file.ok, true)
  assert.equal(T.findTask(file.tasks, "t1").start, null)
  assert.deepEqual(plain(S.readState(file.sync, file.tasks)), plain({ tasks: a.tasks, sync: a.sync }))

  // A record without the field does not take the date away, and is replaced.
  const { start, ...fields } = plain(hub.records.get("t1").record.fields)
  hub.records.set("t1", { id: "t1", seq: ++hub.seq, record: { ...plain(hub.records.get("t1").record), fields: { ...fields, text: ["Renamed", `${NOW + 2000}-0000-zzzzzzzz`] } } })
  hub.sync(a)
  assert.deepEqual([a.task("t1").text, a.task("t1").start], ["Renamed", "2027-07-01"])
  assert.equal(hub.records.get("t1").record.fields.start[0], "2027-07-01")
})

test("records a tasks file could not hold are left out", () => {
  const a = new Device("aaaaaaaa")
  const good = S.record({ ...T.addTask([], { text: "Task" }, NOW, 0.5)[0], id: "t1" }, { stamps: { t1: S.firstStamps({ createdAt: NOW, doneAt: null, start: null }) }, extra: {} })
  const bad = [null, {}, { ...good, v: 3 }, { ...good, id: "../x" }, { ...good, deleted: "now" },
    { ...good, fields: { ...good.fields, text: ["", good.fields.text[1]] } },
    { ...good, fields: { ...good.fields, text: ["two\nlines", good.fields.text[1]] } },
    { ...good, fields: { ...good.fields, due: ["2027-02-30", good.fields.due[1]] } },
    { ...good, fields: { ...good.fields, due: ["2027-02-28", "9"] } },
    { ...good, fields: { ...good.fields, start: ["soon", good.fields.due[1]] } },
    { ...good, fields: { text: good.fields.text } }]
  const result = a.merge(bad.map((record, i) => ({ seq: i + 1, record: plain(record) })))
  assert.equal(result.skipped, bad.length)
  assert.equal(result.tasks.length, 0)
  assert.equal(result.sync.cursor, bad.length)
  assert.equal(a.merge([{ seq: 20, record: plain(good) }]).skipped, 0)
})

test("the state reads back from the tasks file", () => {
  const a = new Device("aaaaaaaa")
  a.edit(add("Task", "t1"), NOW)
  const file = T.parseStore(T.serialize(a.tasks, a.sync))
  assert.equal(file.ok, true)
  assert.deepEqual(plain(S.readState(file.sync, file.tasks)), plain({ tasks: a.tasks, sync: a.sync }))
  assert.equal(JSON.parse(T.serialize(a.tasks, a.sync)).version, 5)
  assert.equal(JSON.parse(T.serialize(a.tasks, null)).version, 5)
  assert.equal(S.readState({ ...plain(a.sync), device: "no" }, a.tasks), null)
  assert.equal(S.readState({ ...plain(a.sync), stamps: { t1: {} } }, a.tasks), null)
  assert.equal(T.parseStore('{"version":3,"tasks":[]}').ok, false)
})

test("a tasks file edited by hand counts as a change; a restored backup undoes nothing", () => {
  const a = new Device("aaaaaaaa")
  a.edit(add("Task", "t1"), NOW)
  const backup = plain({ tasks: a.tasks, sync: a.sync })
  a.edit((t) => T.editTask(t, "t1", "Newer", ""), NOW + 1000)
  a.edit(add("Second", "t2"), NOW + 2000)
  const restored = S.adopt(a.tasks, a.sync, backup, NOW + 3000)
  assert.deepEqual(plain(restored.tasks), plain(a.tasks))

  const byHand = plain({ tasks: a.tasks, sync: a.sync })
  byHand.tasks.find((t) => t.id === "t1").text = "By hand"
  const adopted = S.adopt(a.tasks, a.sync, byHand, NOW + 4000)
  assert.equal(T.findTask(adopted.tasks, "t1").text, "By hand")
  assert.ok(adopted.sync.stamps.t1.text > a.sync.stamps.t1.text)
  assert.equal(adopted.sync.pending.t1, true)
})

// A small generator with a seed, so a failure can be repeated.
function random(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
}

test("each checklist item keeps its latest change", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  const says = (d) => plain(T.itemsOf(d.task("t1"))).map((i) => (i.done ? "x " : "- ") + i.text)
  a.edit(add("Shopping", "t1"), NOW)
  a.edit((t) => T.addItems(t, "t1", "Bread\nMilk\nEggs", NOW, 0.1), NOW + 1)
  hub.sync(a); hub.sync(b)
  const [bread, milk, eggs] = T.itemsOf(a.task("t1")).map((i) => i.id)
  a.edit((t) => T.tickItem(t, "t1", bread, true), NOW + 1000)
  a.edit((t) => T.removeItem(t, "t1", eggs), NOW + 1001)
  a.edit((t) => T.addItems(t, "t1", "Tea", NOW + 1002, 0.2), NOW + 1002)
  b.edit((t) => T.editItem(t, "t1", milk, "Oat milk"), NOW + 1003)
  b.edit((t) => T.addItems(t, "t1", "Jam", NOW + 1004, 0.3), NOW + 1004)
  for (const d of [a, b, a]) hub.sync(d)
  assert.deepEqual(says(a), ["x Bread", "- Oat milk", "- Tea", "- Jam"])
  assert.deepEqual(content(a), content(b))
  assert.deepEqual(plain(S.removedItems(a.task("t1"), a.sync)), [eggs])

  // Through the tasks file of a version that knows no checklists, and back.
  const file = T.parseStore(older(a))
  assert.deepEqual(plain(file.tasks[0].checklist), {})
  assert.deepEqual(plain(S.readState(file.sync, file.tasks)), plain({ tasks: a.tasks, sync: a.sync }))
  // An item added to the file by hand.
  const byHand = plain(a.tasks)
  byHand[0].checklist.hand = "-9999 By hand"
  const state = S.readState(plain(a.sync), byHand)
  assert.ok(state.sync.stamps.t1["item-hand"] && state.sync.pending.t1)
})

test("a repeating task finished on two devices has one next task", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  const finish = (d, id, now, done = true) => d.edit((t) => T.setDone(t, id, done, now, d.sync.deleted), now)
  const ids = (d) => plain(d.tasks.map((t) => t.id)).sort()
  a.edit(add("Water the plants", "t1"), NOW)
  a.edit((t) => T.setRepeat(t, "t1", "1w"), NOW + 1)
  hub.sync(a)
  hub.sync(b)
  finish(a, "t1", NOW + 1000)
  finish(b, "t1", NOW + 2000)
  // A change to the next task counts, whoever finished last.
  a.edit((t) => T.editTask(t, "t1-r2", "Water all plants", ""), NOW + 1500)
  for (const d of [a, b, a]) hub.sync(d)
  assert.deepEqual(ids(a), ["t1", "t1-r2"])
  assert.deepEqual(content(a), content(b))
  assert.equal(b.task("t1-r2").text, "Water all plants")

  // Opened again on one of them, where nothing was changed since.
  finish(a, "t1-r2", NOW + 2500)
  finish(b, "t1-r2", NOW + 2600)
  for (const d of [a, b, a]) hub.sync(d)
  finish(a, "t1-r2", NOW + 2700, false)
  for (const d of [a, b]) hub.sync(d)
  assert.deepEqual(ids(b), ["t1", "t1-r2"])

  // Opened and finished again: a deleted id is not used twice.
  const c = new Device("cccccccc")
  hub.sync(c)
  c.edit((t) => T.editTask(t, "t1-r2", "Water the plants", ""), NOW + 3000)
  finish(c, "t1-r2", NOW + 4000)
  finish(c, "t1-r2", NOW + 5000, false)
  assert.deepEqual(ids(c), ["t1", "t1-r2"])
  finish(c, "t1-r2", NOW + 6000)
  for (const d of [c, a, b]) hub.sync(d)
  assert.deepEqual(ids(a), ["t1", "t1-r2", "t1-r5"])
  assert.deepEqual(content(a), content(c))
})

test("a repeating task finished by an older version goes on", () => {
  const ids = (d) => plain(d.tasks.map((t) => t.id)).sort()
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  a.edit(add("Water the plants", "t1"), NOW)
  a.edit((t) => T.setRepeat(t, "t1", "1w"), NOW + 1)
  hub.sync(a)
  hub.sync(b)
  const record = plain(hub.records.get("t1").record)
  record.fields.doneAt = [NOW + 1000, `${NOW + 1000}-0000-zzzzzzzz`]
  hub.records.set("t1", { seq: ++hub.seq, record })
  for (const d of [a, b, a]) hub.sync(d)
  assert.deepEqual(plain(a.tasks.map((t) => t.id)), ["t1-r2", "t1"])
  assert.deepEqual(content(a), content(b))
  assert.equal(S.pendingCount(a.sync), 0)

  // Deleting the next one ends it.
  a.edit((t) => T.removeTask(t, "t1-r2"), NOW + 2000)
  for (const d of [a, b, a]) hub.sync(d)
  assert.deepEqual(plain(b.tasks.map((t) => t.id)), ["t1"])

  // A new device adds the next one too, but not for a task from before sync,
  // when nobody remembered that the next one was deleted.
  const task = { ...plain(T.addTask([], { text: "Pay rent", repeat: "1m" }, NOW, 0.5))[0], doneAt: NOW + 1 }
  const [early, late] = [new Hub(), new Hub()]
  early.sync(new Device("eeeeeeee", [{ ...task, id: "t3" }]))
  late.sync(new Device("eeeeeeee", [{ ...task, id: "t3" }]))
  late.records.get("t3").record.fields.doneAt[1] = `${NOW + 1}-0000-zzzzzzzz`
  const [f, g] = [new Device("ffffffff"), new Device("gggggggg")]
  early.sync(f)
  late.sync(g)
  assert.deepEqual(ids(f), ["t3"])
  assert.deepEqual(ids(g), ["t3", "t3-r2"])

  // Ended also for a device that gets both changes at once.
  const c = new Device("cccccccc")
  c.edit(add("Feed the cat", "t2"), NOW)
  c.edit((t) => T.setRepeat(t, "t2", "1d"), NOW + 1)
  for (const d of [c, a]) hub.sync(d)
  a.edit((t) => T.setDone(t, "t2", true, NOW + 3000, a.sync.deleted), NOW + 3000)
  a.edit((t) => T.removeTask(t, "t2-r2"), NOW + 3001)
  for (const d of [a, c, a]) hub.sync(d)
  assert.deepEqual(plain(c.tasks.map((t) => t.id)).filter((id) => id.startsWith("t2")), ["t2"])
})

test("areas and projects sync, also past a version that does not know them", () => {
  const hub = new Hub()
  const [a, b] = [new Device("aaaaaaaa"), new Device("bbbbbbbb")]
  a.edit((t) => T.addTask(t, { text: "Work", kind: "area" }, NOW, 0.1).map((x) => ({ ...x, id: "area" })), NOW)
  a.edit(add("Task", "t1"), NOW + 1)
  a.edit((t) => P.setParent(t, "t1", "area", NOW + 2), NOW + 2)
  hub.sync(a)
  // Older versions leave out records with v: 2, so they never show an area as a task.
  assert.deepEqual([hub.records.get("area").record.v, hub.records.get("t1").record.v], [2, 1])

  // One that skipped it reads every change again after its update.
  hub.sync(b)
  const old = plain(b.sync)
  delete old.records
  delete old.stamps.area
  const file = S.readState(old, b.tasks.filter((t) => t.id !== "area"))
  assert.deepEqual([file.sync.cursor, file.sync.records], [0, 2])
  b.tasks = file.tasks
  b.sync = file.sync
  hub.sync(b)
  assert.deepEqual(content(b), content(a))
  assert.equal(S.readState(plain(b.sync), b.tasks).sync.cursor, hub.seq)

  // A task put into an area that is deleted at the same time is not lost.
  a.edit((t) => P.remove(t, "area"), NOW + 3000)
  b.edit(add("Late", "t2"), NOW + 3000)
  b.edit((t) => P.setParent(t, "t2", "area", NOW + 3001), NOW + 3001)
  for (const d of [a, b, a]) hub.sync(d)
  assert.deepEqual(content(b), content(a))
  assert.deepEqual(plain(P.counts(a.tasks, "2027-01-15")).inbox, 2)
})

test("devices that edit and sync at random always end up equal", () => {
  for (let seed = 1; seed <= 400; seed++) {
    const r = random(seed)
    const pick = (list) => list[Math.floor(r() * list.length)]
    let hub = new Hub("one")
    const shared = Array.from({ length: 3 }, (_, i) => ({ id: `s${i}`, text: `Shared ${i}`, description: "", checklist: {}, start: null, due: null, repeat: null, starred: false, createdAt: NOW + i, doneAt: null, kind: null, parent: null, order: null, focusOrder: null }))
    // Two start from copies of one file, one of them edited before sync.
    const devices = [new Device("aaaaaaaa", shared), new Device("bbbbbbbb", shared.map((t, i) => i ? t : { ...t, text: "Edited copy" })), new Device("cccccccc"), new Device("dddddddd")]
    devices.forEach((d) => { d.offset = Math.floor((r() - 0.5) * 100_000) })
    let now = NOW
    for (let step = 0; step < 60; step++) {
      now += Math.floor(r() * 3) * 500
      const d = pick(devices)
      const id = d.tasks.length ? pick(d.tasks).id : ""
      const action = r()
      if (action < 0.3) hub.sync(d, { limit: 1 + Math.floor(r() * 3), loseAnswer: r() < 0.2 })
      else if (action < 0.45 || !id) d.edit(add(`New ${step}`, `n${step}`), now)
      else if (action < 0.6) d.edit((t) => T.editTask(t, id, `Title ${step}`, d.task(id).description), now)
      else if (action < 0.7) d.edit((t) => T.editTask(t, id, d.task(id).text, `Text ${step}`), now)
      else if (action < 0.78) d.edit((t) => T.setDone(t, id, d.task(id).doneAt === null, now, d.sync.deleted), now)
      else if (action < 0.79) d.edit((t) => T.toggleStar(t, id), now)
      else if (action < 0.83) d.edit((t) => {
        const items = T.itemsOf(d.task(id))
        const item = items.length ? pick(items).id : ""
        const op = r()
        if (op < 0.4 || !item) return T.addItems(t, id, `Item ${step}\nAnd ${step}`, now, r(), S.removedItems(d.task(id), d.sync))
        if (op < 0.6) return T.tickItem(t, id, item, r() < 0.7)
        if (op < 0.75) return T.editItem(t, id, item, `Edited ${step}`)
        return op < 0.9 ? T.removeItem(t, id, item) : T.moveItem(t, id, item, Math.floor(r() * items.length))
      }, now)
      else if (action < 0.87) d.edit((t) => {
        const other = pick(d.tasks).id
        return pick([
          () => T.addTask(t, { text: `Place ${step}`, kind: pick(["area", "project", "heading"]), parent: other }, now, r()),
          () => P.setParent(t, id, pick([other, null]), now),
          () => P.move(t, id, other, null, now),
          () => P.moveInFocus(t, id, Math.floor(r() * 4), "2027-01-15"),
          () => P.plan(t, id, pick(["2027-01-15", "2027-01-20", "someday", null]), "2027-01-15"),
          () => P.finishProject(t, id, now),
          () => P.remove(t, id),
          () => P.clearDone(t)
        ])()
      }, now)
      else if (action < 0.88) d.edit((t) => T.setRepeat(t, id, pick(["1w", "1m", "3d+", null])), now)
      else if (action < 0.9) d.edit((t) => T.setDue(t, id, pick(["2027-01-01", "2027-02-02", null])), now)
      else if (action < 0.93) d.edit((t) => T.setStart(t, id, pick(["2027-01-01", "2027-02-02", null])), now)
      else if (action < 0.98) d.edit((t) => T.removeTask(t, id), now)
      else hub = new Hub(`new ${step}`)
    }
    for (let round = 0; round < 3; round++) devices.forEach((d) => hub.sync(d))
    for (const d of devices) {
      assert.deepEqual(content(d), content(devices[0]), `seed ${seed}`)
      assert.equal(S.pendingCount(d.sync), 0, `seed ${seed}`)
      const file = T.parseStore(T.serialize(d.tasks, d.sync))
      assert.ok(file.ok && S.readState(file.sync, file.tasks), `seed ${seed}`)
    }
  }
})

test("a stamp that is none is refused, whichever field has it", () => {
  const tasks = T.addTask([], { text: "Milk" }, NOW, 0)
  const sync = plain(S.start(tasks, "phone000"))
  const id = tasks[0].id
  assert.ok(S.readState(sync, tasks))
  for (const field of Object.keys(sync.stamps[id])) {
    for (const bad of ["", null, 5, "never"]) {
      const raw = plain(sync)
      raw.stamps[id][field] = bad
      assert.equal(S.readState(raw, tasks), null, `${field}: ${bad}`)
    }
  }
})
