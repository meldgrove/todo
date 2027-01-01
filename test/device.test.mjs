// Tests for the todo command's service (todo run) without a hub.
// Run: node --test test/
import { test } from "node:test"
import assert from "node:assert/strict"
import { spawn } from "node:child_process"
import { once } from "node:events"
import { mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"

const TODO = new URL("../sync/todo", import.meta.url).pathname

test("run ends with the reason when the tasks file can't be read any more", { timeout: 20_000 }, async (t) => {
  const directory = mkdtempSync(join(tmpdir(), "todo-device-"))
  t.after(() => rmSync(directory, { recursive: true, force: true }))
  // Nothing answers there.
  writeFileSync(join(directory, "sync.json"), JSON.stringify({ hub: "http://localhost:9", device: "abcdefgh", token: "x", key: "A".repeat(43) }))
  writeFileSync(join(directory, "tasks.json"), '{ "version": 5, "tasks": [] }')
  const service = spawn(process.execPath, [TODO, "run"], { env: { ...process.env, TODO_DIRECTORY: directory } })
  t.after(() => service.kill())
  let said = ""
  service.stderr.on("data", (data) => { said += data })
  const ended = once(service, "close")
  await once(service.stdout, "data") // it watches the file soon after this
  const breaking = setInterval(() => writeFileSync(join(directory, "tasks.json"), "broken"), 300)
  const [code] = await ended
  clearInterval(breaking)
  // todo.service starts it again after any code but 3.
  assert.equal(code, 1)
  assert.match(said, /^todo: Can't read .*tasks\.json \(not valid JSON\)/)
})
