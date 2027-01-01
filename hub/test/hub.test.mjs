// The hub as Cloudflare would run it (wrangler dev), with the devices' own
// code. Run in hub/: npm test
import { after, before, test } from "node:test"
import assert from "node:assert/strict"
import { spawn, execFile } from "node:child_process"
import { copyFileSync, mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { DatabaseSync } from "node:sqlite"
import { promisify } from "node:util"
import { Tasks } from "../../sync/engine.mjs"
import { Device, syncOnce } from "../../sync/device.mjs"
import { Files } from "../../sync/files.mjs"
import * as Hub from "../../sync/hub.mjs"
import { Sync } from "../../sync/engine.mjs"

const PORT = 20_000 + Math.floor(Math.random() * 20_000)
const HUB = `http://localhost:${PORT}`
const SETUP_KEY = "setup-key-for-the-tests"
const work = mkdtempSync(join(tmpdir(), "todo-hub-"))
let server

async function start() {
  server = spawn("npx", ["wrangler", "dev", "--port", String(PORT), "--persist-to", join(work, "state"), "--var", `SETUP_KEY:${SETUP_KEY}`],
    { cwd: new URL("..", import.meta.url), stdio: "ignore", detached: true, env: { ...process.env, WRANGLER_SEND_METRICS: "false", CI: "1" } })
  for (let i = 0; i < 100; i++) {
    if (await fetch(HUB).then((r) => r.ok, () => false)) return
    await new Promise((r) => setTimeout(r, 200))
  }
  throw new Error("the hub did not start")
}

async function stop() {
  const gone = new Promise((resolve) => server.once("exit", resolve))
  process.kill(-server.pid)
  await gone
  // The hub itself can end after npx, and holds the database until then.
  const running = () => { try { return process.kill(-server.pid, 0) } catch { return false } }
  for (let i = 0; running() && i < 100; i++) await new Promise((r) => setTimeout(r, 50))
}

// While the hub is off, as an older version would have left it.
async function changeDatabase(sql) {
  await stop()
  const folder = join(work, "state/v3/do/todo-hub-Hub")
  const files = readdirSync(folder).filter((n) => /^[0-9a-f]{64}\.sqlite$/.test(n))
  assert.equal(files.length, 1)
  const db = new DatabaseSync(join(folder, files[0]))
  if (sql) assert.ok(db.prepare("SELECT count(*) AS n FROM records").get().n > 0)
  db.exec(sql)
  db.close()
  await start()
}

before(start)

after(async () => {
  await stop()
  rmSync(work, { recursive: true, force: true })
})

let count = 0
const newFiles = () => new Files(join(work, `device${++count}`))

async function joined(options, files = newFiles()) {
  const config = await Hub.join({ name: `Device ${count}`, key: files.newKey(), ...options })
  files.setConfig(config)
  await files.update(({ tasks }) => ({ tasks, sync: Sync.start(tasks, config.device) }))
  return files
}

const add = (files, text) => files.edit((tasks) => Tasks.addTask(tasks, { text }, Date.now(), Math.random()))
const titles = (files) => Array.from(files.read().tasks, (t) => t.text).sort()
const link = async (files) => ({ link: (await Hub.pair(files.config())).link })
const first = () => joined({ hub: HUB, setupKey: SETUP_KEY, reset: true })
const api = (path, options = {}) => fetch(`${HUB}/api/${path}`, options)

async function until(check, message) {
  for (let i = 0; i < 100; i++) {
    if (check()) return
    await new Promise((r) => setTimeout(r, 30))
  }
  assert.fail(message)
}

test("the hub says its version, as the release workflow reads it from the code", async () => {
  const [, version] = readFileSync(new URL("../src/index.js", import.meta.url), "utf8").match(/^const VERSION = ([0-9]+)$/m)
  assert.equal(await fetch(`${HUB}/version`).then((r) => r.text()), version)
})

test("only the setup key or an unused link adds a device", async () => {
  await assert.rejects(joined({ hub: HUB, setupKey: "not-the-setup-key" }), /not right/)
  const a = await first()
  const invitation = await link(a)
  await joined(invitation)
  await assert.rejects(joined(invitation), /works once/)
  // The setup key alone: this device would have another list key.
  await assert.rejects(joined({ hub: HUB, setupKey: SETUP_KEY }), /already has a list/)
  assert.equal((await Hub.devices(a.config())).length, 2)
})

test("the first device can try again when the hub's answer got lost", async () => {
  await first()
  const files = newFiles()
  const setup = { hub: HUB, setupKey: SETUP_KEY, name: "First", key: files.newKey() }
  // The hub has the list now, but this device never hears of it.
  await Hub.join({ ...setup, reset: true })
  const again = await joined({ hub: HUB, setupKey: SETUP_KEY }, new Files(files.directory))
  assert.equal(await syncOnce(again), true)
  // On the hub: the next list gets another key.
  assert.notEqual(files.newKey(), setup.key)
})

test("nothing works without a device's token", async () => {
  for (const [method, path] of [["GET", "devices"], ["POST", "pairing"], ["GET", "sync"], ["DELETE", "devices/x"], ["POST", "reset"]]) {
    assert.equal((await api(path, { method })).status, 401, path)
    assert.equal((await api(path, { method, headers: { authorization: "Bearer aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" } })).status, 401, path)
  }
})

test("two lists join, and deletions arrive", async () => {
  const a = await first()
  const b = newFiles()
  await add(b, "On the phone")
  await add(a, "On the laptop")
  await syncOnce(a)
  await joined(await link(a), b)
  assert.equal(await syncOnce(b), true)
  assert.equal(await syncOnce(a), true)
  assert.deepEqual(titles(a), ["On the laptop", "On the phone"])
  assert.deepEqual(titles(b), titles(a))
  await b.edit((tasks) => Tasks.removeTask(tasks, tasks.find((t) => t.text === "On the laptop").id))
  await syncOnce(b)
  await syncOnce(a)
  assert.deepEqual(titles(a), ["On the phone"])
})

test("a change reaches a connected device at once, and the hub can't read it", async () => {
  const a = await first()
  const b = await joined(await link(a))
  const states = []
  const devices = [new Device(a), new Device(b, { onState: (s) => states.push(s) })]
  devices.forEach((d) => d.start())
  await until(() => states.includes("synced"), "never connected")
  const start = Date.now()
  await add(a, "Secret plan")
  await until(() => titles(b).includes("Secret plan"), "never arrived")
  assert.ok(Date.now() - start < 1500, `took ${Date.now() - start} ms`)
  await Promise.all(devices.map((d) => d.stop()))

  const socket = new WebSocket(`${HUB.replace("http", "ws")}/api/sync`, { headers: { authorization: `Bearer ${b.config().token}` } })
  const seen = []
  socket.onmessage = (e) => seen.push(e.data)
  socket.onopen = () => socket.send(JSON.stringify({ type: "hello", version: 2, epoch: "", cursor: 0 }))
  await until(() => seen.some((m) => m.includes('"ready"')), "no answer")
  socket.close()
  const [task] = a.read().tasks
  assert.ok(seen.some((m) => m.includes("blob")))
  assert.ok(!seen.join().includes("Secret") && !seen.join().includes(task.id))
})

test("a device with another version is told, and nothing is exchanged", async () => {
  const a = await first()
  const socket = new WebSocket(`${HUB.replace("http", "ws")}/api/sync`, { headers: { authorization: `Bearer ${a.config().token}` } })
  const seen = []
  let code = 0
  socket.onmessage = (e) => seen.push(e.data)
  socket.onclose = (e) => { code = e.code }
  socket.onopen = () => socket.send(JSON.stringify({ type: "hello", version: 1, epoch: "", cursor: 0 }))
  await until(() => code !== 0, "not closed")
  assert.equal(code, 4002)
  assert.deepEqual(seen, [])
})

test("a hub of another version tells the device to update", async () => {
  const { WebSocket } = globalThis
  globalThis.WebSocket = class extends EventTarget {
    constructor() {
      super()
      setTimeout(() => this.onclose({ code: 4002 }), 10)
    }
    close() {}
  }
  try {
    await assert.rejects(syncOnce(await first()), /different versions/)
  } finally {
    globalThis.WebSocket = WebSocket
  }
})

test("a hub with records of an older version starts empty, and the devices fill it again", async () => {
  const a = await first()
  const b = await joined(await link(a))
  await add(a, "Before the update")
  await syncOnce(a)
  await syncOnce(b)
  await add(b, "Made offline")
  await changeDatabase("DELETE FROM meta WHERE name = 'version'; UPDATE records SET blob = 'b2xk'")
  assert.equal(await syncOnce(b), true)
  assert.equal(await syncOnce(a), true)
  assert.deepEqual(titles(a), ["Before the update", "Made offline"])
  // Only once: after another start, a new device gets everything from the hub.
  await changeDatabase("")
  const c = await joined(await link(a))
  assert.equal(await syncOnce(c), true)
  assert.deepEqual(titles(c), titles(a))
  assert.equal((await Hub.devices(a.config())).length, 3)
  // An older hub ran in between and took a record that nobody can read now.
  await changeDatabase("UPDATE records SET blob = 'b2xk', seq = seq + 100; UPDATE meta SET value = value + 100 WHERE name = 'seq'")
  await add(a, "After going back")
  assert.equal(await syncOnce(a), true)
  assert.equal(await syncOnce(c), true)
  assert.deepEqual(titles(c), ["After going back", "Before the update", "Made offline"])
})

test("edits of one task made offline on two devices are merged", async () => {
  const a = await first()
  await add(a, "Task")
  await syncOnce(a)
  const b = await joined(await link(a))
  await syncOnce(b)
  const id = a.read().tasks[0].id
  await a.edit((t) => Tasks.editTask(t, id, "New title", ""))
  await b.edit((t) => Tasks.setDue(t, id, "2027-01-04"))
  // Both at once, so one meets the other's record.
  await Promise.all([syncOnce(a), syncOnce(b)])
  await syncOnce(a)
  await syncOnce(b)
  for (const files of [a, b]) {
    assert.equal(files.read().tasks[0].text, "New title")
    assert.equal(files.read().tasks[0].due, "2027-01-04")
    assert.equal(Sync.pendingCount(files.read().sync), 0)
  }
})

test("a tasks file without sync state joins the list again", async () => {
  const losses = {
    "moved away": (files) => rmSync(files.tasksFile),
    "from before sync": (files) => copyFileSync(join(files.directory, "tasks-before-sync.json"), files.tasksFile)
  }
  for (const [name, lose] of Object.entries(losses)) {
    const a = newFiles()
    await add(a, "Before sync")
    await joined({ hub: HUB, setupKey: SETUP_KEY, reset: true }, a)
    await add(a, "On the hub")
    await syncOnce(a)
    const b = await joined(await link(a))
    lose(a)
    await add(a, "Added since")
    assert.equal(a.read().sync, null, name)
    assert.equal(await syncOnce(a), true, name)
    await syncOnce(b)
    assert.deepEqual(titles(a), ["Added since", "Before sync", "On the hub"], name)
    assert.deepEqual(titles(b), titles(a), name)
  }
})

test("a removed device is told, keeps its tasks, and stops", async () => {
  const a = await first()
  await add(a, "Task")
  await syncOnce(a)
  const b = await joined(await link(a))
  const states = []
  const device = new Device(b, { onState: (s) => states.push(s) })
  device.start()
  await until(() => states.includes("synced"), "never connected")
  await Hub.removeDevice(a.config(), b.config().device)
  await until(() => states.includes("refused"), `never told: ${states}`)
  await device.stop()
  assert.deepEqual(titles(b), ["Task"])
  await assert.rejects(syncOnce(b), /removed/)
})

test("thousands of long tasks sync", async () => {
  const a = await first()
  const description = "Zeile äöü 🙂 ".repeat(160)
  await a.edit(() => Array.from({ length: 3000 }, (_, i) => ({ id: `t${i}`, text: `Task ${i}`, description: i % 3 ? "" : description.trim(), due: null, starred: false, createdAt: 1 + i, doneAt: null })))
  assert.equal(await syncOnce(a), true)
  const b = await joined(await link(a))
  assert.equal(await syncOnce(b), true)
  assert.equal(b.read().tasks.length, 3000)
  assert.deepEqual(titles(b), titles(a))
})

test("the todo command syncs a list", async () => {
  const run = (directory, args, input = "") => {
    const child = promisify(execFile)(new URL("../../sync/todo", import.meta.url).pathname, args, { env: { ...process.env, TODO_DIRECTORY: join(work, directory) } })
    child.child.stdin.end(input)
    return child.then((r) => r.stdout.trim())
  }
  await run("one", ["add", "Before", "sync", "--star"])
  assert.match(await run("one", ["setup", HUB, "--reset"], `${SETUP_KEY}\n`), /Synced\. 1 open/)
  const invitation = await run("one", ["pair"])
  assert.match(await run("two", ["join"], `${invitation}\n`), /Synced\. 1 open/)
  const id = await run("two", ["add", "Water the plants", "--due", "tomorrow"])
  await run("one", ["sync"])
  await run("one", ["done", id])
  await run("two", ["sync"])
  assert.match(await run("two", ["list"]), /Starred\n.*Before sync \*$/)
  assert.match(await run("two", ["list", "--done"]), /x Water the plants/)
  // Someday takes the star away, so --no-star has nothing left to do.
  const later = await run("two", ["add", "Learn to sail", "--star"])
  await run("two", ["edit", later, "--start", "someday", "--no-star"])
  assert.match(await run("two", ["list"]), /Someday\n.*Learn to sail$/)
  const area = await run("two", ["add-area", "Home"])
  await run("two", ["add-project", "Norway", "--in", "home", "--due", "in 3 days"])
  await run("two", ["add-heading", "Before we go", "--in", "Norway"])
  const ferry = await run("two", ["add", "Book the ferry", "--in", "norway/before we go"])
  const lamp = await run("two", ["add", "New lamp"])
  assert.match(await run("two", ["list", "--inbox"]), /^\S+\s+New lamp$/)
  await run("two", ["edit", lamp, "--in", area])
  await run("one", ["sync"])
  assert.match(await run("one", ["places"]), /Home\n\S+ {4}Norway {2}\[0\/1\]/)
  assert.match(await run("one", ["list", "--in", "Norway"]), /^Before we go\n.*Book the ferry$/)
  assert.match(await run("one", ["list", "--anytime"]), /Home\n.*New lamp\nNorway\n.*Book the ferry$/)
  assert.match(await run("one", ["show", ferry]), / in Norway$/)
  await assert.rejects(run("one", ["add", "Lost", "--in", "Sweden"]), /No area, project or heading Sweden/)
  await assert.rejects(run("one", ["edit", area, "--star"]), /it has no star/)
  const [norway] = /\S+(?= {4}Norway)/.exec(await run("one", ["places"]))
  await assert.rejects(run("one", ["done", norway]), /open tasks/)
  await run("one", ["done", norway, "--with-tasks"])
  assert.match(await run("one", ["list", "--done"]), /x Norway .*\n.*x Book the ferry {2}in Norway/)
  assert.match(await run("two", ["leave"]), /no longer syncs/)
  assert.match(await run("one", ["devices"]), /this device/)
  assert.ok(readFileSync(join(work, "two/tasks.json"), "utf8").includes("Before"))
  await assert.rejects(run("two", ["done", "nothing"]), /No task nothing/)
})
