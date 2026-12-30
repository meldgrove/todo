// Unit tests for tasksfile.js. Run: node --test test/*.test.mjs
import { test } from "node:test"
import assert from "node:assert/strict"
import { mkdtempSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { Files } from "../sync/files.mjs"
import { Sync as S, Tasks as T, TasksFile as F } from "../sync/engine.mjs"

const plain = (value) => JSON.parse(JSON.stringify(value))
const NOW = 1_800_000_000_000
const at = (n = 0) => ({ now: NOW + n, today: "2027-01-15", random: 0.5 })
const EMPTY = { tasks: [], sync: null }

// One task, "Task", on a device that syncs or not.
const one = () => F.change(EMPTY, "add", [{ text: "Task", repeat: "1w" }], at())
const synced = (device = "aaaaaaaa") => F.receive(one(), { event: "joined", device })
// What a device has to send, as changes from the hub.
const from = (content, seq = 1) => plain(S.outgoing(content.tasks, content.sync, 100)).map(({ record }, i) => ({ seq: seq + i, record }))
const acks = (content, seq = 1) => plain(S.outgoing(content.tasks, content.sync, 100)).map(({ id, revision }, i) => ({ id, seq: seq + i, revision }))

test("what is written reads back, with and without sync", () => {
  for (const content of [EMPTY, one(), synced()]) assert.deepEqual(plain(F.read(F.write(content))), plain({ content, error: "" }))
  assert.deepEqual(plain(F.read("")), { content: EMPTY, error: "" })
})

test("a file that can't be read says why and has no content", () => {
  const broken = plain(JSON.parse(F.write(synced())))
  broken.sync.device = "no"
  assert.deepEqual(plain(F.read(JSON.stringify(broken))), { content: null, error: "sync state is not valid" })
  assert.deepEqual(plain(F.read("{")), { content: null, error: "not valid JSON" })
})

test("a change is stamped and waits to be sent once the device syncs", () => {
  const id = one().tasks[0].id
  assert.equal(F.change(one(), "toggleStar", [id], at(1)).sync, null)
  const before = synced()
  const after = F.change(before, "toggleStar", [id], at(1))
  assert.equal(after.tasks[0].starred, true)
  assert.ok(after.sync.stamps[id].starred > before.sync.stamps[id].starred)
  assert.equal(before.tasks[0].starred, false)
})

test("the todo command stamps a new task not before it was made", async () => {
  const directory = mkdtempSync(join(tmpdir(), "todo-"))
  try {
    const files = new Files(directory)
    await files.update((content) => F.receive(content, { event: "joined", device: "aaaaaaaa" }))
    const { tasks: [task], sync } = await files.edit((tasks) => {
      const start = Date.now()
      while (Date.now() < start + 3);
      return T.addTask(tasks, { text: "New" }, Date.now(), 0.5)
    })
    assert.ok(Number(sync.stamps[task.id].text.slice(0, 13)) >= task.createdAt)
  } finally {
    rmSync(directory, { recursive: true })
  }
})

test("the changes to repeats, items, and done tasks reach the task", () => {
  let content = one()
  const id = content.tasks[0].id
  const change = (name, ...args) => { content = F.change(content, name, args, at(1)) }
  const items = () => plain(T.itemsOf(content.tasks[0]).map((i) => [i.text, i.done]))
  change("setRepeat", id, null)
  assert.equal(content.tasks[0].repeat, null)
  change("addItems", id, "Milk\nBread\nEggs")
  const [milk, bread, eggs] = T.itemsOf(content.tasks[0]).map((i) => i.id)
  change("editItem", id, milk, "Oat milk")
  change("tickItem", id, bread, true)
  change("moveItem", id, bread, 0)
  change("removeItem", id, eggs)
  assert.deepEqual(items(), [["Bread", true], ["Oat milk", false]])
  change("setDone", id, true)
  change("clearDone")
  assert.equal(content.tasks.length, 0)
})

test("nothing changed: the same content", () => {
  const content = synced()
  const id = content.tasks[0].id
  assert.equal(F.change(content, "edit", [id, null, null], at()), content)
  assert.equal(F.change(content, "remove", ["gone"], at()), content)
  assert.equal(F.edit(content, content.tasks, NOW), content)
  assert.equal(F.receive(content, { event: "ready" }), content)
  const connected = F.receive(content, { event: "welcome", epoch: "hub", device: "aaaaaaaa" })
  assert.equal(F.receive(connected, { event: "welcome", epoch: "hub", device: "aaaaaaaa" }), connected)
})

test("changes know what sync remembers of what was deleted", () => {
  // The next task was deleted on another device, so finishing makes a later one.
  const content = synced()
  const id = content.tasks[0].id
  content.sync.deleted[`${id}-r2`] = `${NOW}-0000-bbbbbbbb`
  assert.deepEqual(plain(F.change(content, "setDone", [id, true], at(1)).tasks.map((t) => t.id)), [`${id}-r3`, id])

  // Once a task has had many items, new ones take the ids of removed ones.
  for (let n = 0; n < T.MAX_KNOWN_ITEMS; n++) content.sync.stamps[id][`item-gone${n}`] = `${NOW}-0000-bbbbbbbb`
  assert.match(Object.keys(F.change(content, "addItems", [id, "Milk"], at(1)).tasks[0].checklist)[0], /^gone\d+$/)
})

test("joining a hub starts the state of sync, joining again keeps it", () => {
  const first = synced()
  assert.deepEqual([first.sync.device, S.pendingCount(first.sync)], ["aaaaaaaa", 1])
  const again = F.receive(F.receive(first, { event: "pushed", acks: acks(first), changes: [] }), { event: "joined", device: "bbbbbbbb" })
  assert.deepEqual([again.sync.device, S.pendingCount(again.sync)], ["bbbbbbbb", 0])
})

test("a file that lost its sync state gets a new one when the hub answers", () => {
  const { sync } = F.receive(one(), { event: "welcome", epoch: "hub", device: "aaaaaaaa" })
  assert.deepEqual([sync.device, sync.epoch, sync.cursor, S.pendingCount(sync)], ["aaaaaaaa", "hub", 0, 1])
})

test("an answer of the hub merges what it had newer and marks what it took", () => {
  const mine = F.change(synced(), "add", [{ text: "Mine" }], at(5))
  const id = one().tasks[0].id
  const theirs = F.change(synced("bbbbbbbb"), "edit", [id, "Theirs", null], at(9))
  const taken = acks(mine, 7).filter((a) => a.id !== id)
  const after = F.receive(mine, { event: "pushed", acks: taken, changes: from(theirs, 20) })
  assert.deepEqual(plain(after.tasks.map((t) => t.text)), ["Mine", "Theirs"])
  assert.deepEqual([S.pendingCount(after.sync), after.sync.cursor], [0, 20])
  assert.deepEqual(plain(Object.keys(after)), ["tasks", "sync"])
  assert.deepEqual(plain(F.receive(mine, { event: "changes", changes: from(theirs, 20) }).tasks), plain(after.tasks))
})

test("another program's file counts as it is until this device syncs", () => {
  const file = F.change(one(), "add", [{ text: "By hand" }], at(3))
  assert.equal(F.takeOver(null, file, NOW), file)
  assert.equal(F.takeOver(one(), EMPTY, NOW), EMPTY)
  // With sync, a task missing in it stays.
  const kept = F.takeOver(synced(), { tasks: [file.tasks[0]], sync: null }, NOW + 9)
  assert.deepEqual(plain(kept.tasks.map((t) => t.text)), ["By hand", "Task"])
})
