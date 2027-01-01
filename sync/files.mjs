// The tasks file and the config of this device's connection, for the todo
// command. Several commands and the running service may use them at once, so
// every change happens under a lock, on what the file holds at that moment.
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { homedir } from "node:os"
import { join } from "node:path"
import { newListKey } from "./crypto.mjs"
import { TasksFile } from "./engine.mjs"

const LOCK_WAIT = 5_000
// A command holds the lock for milliseconds; an older one was left behind.
const LOCK_STALE = 30_000

export const defaultDirectory = () => join(process.env.XDG_STATE_HOME || join(homedir(), ".local/state"), "meldgrove-todo")

function readOr(path, fallback) {
  try {
    return readFileSync(path, "utf8")
  } catch (error) {
    if (error.code === "ENOENT") return fallback
    throw error
  }
}

function replaceFile(path, text) {
  const temporary = `${path}.${process.pid}.new`
  writeFileSync(temporary, text, { mode: 0o600, flush: true })
  renameSync(temporary, path)
}

// A copy of the tasks file as it was before sync, once.
export function backUp(directory) {
  const [from, to] = ["tasks.json", "tasks-before-sync.json"].map((name) => join(directory, name))
  if (existsSync(from) && !existsSync(to)) copyFileSync(from, to)
}

export class Files {
  constructor(directory = defaultDirectory()) {
    this.directory = directory
    this.tasksFile = join(directory, "tasks.json")
    this.configFile = join(directory, "sync.json")
    this.newKeyFile = join(directory, "sync-new-key")
    this.lockFile = join(directory, "lock")
    mkdirSync(directory, { recursive: true, mode: 0o700 })
    chmodSync(directory, 0o700)
  }

  config() {
    const text = readOr(this.configFile, "")
    return text ? JSON.parse(text) : null
  }

  setConfig(config) {
    if (!config) {
      rmSync(this.configFile, { force: true })
      return
    }
    backUp(this.directory)
    replaceFile(this.configFile, JSON.stringify(config, null, 2) + "\n")
    rmSync(this.newKeyFile, { force: true })
  }

  // The key for a new list. The same one until this device is on a hub: when
  // the hub's answer got lost, it has the key already and takes no other.
  newKey() {
    const kept = readOr(this.newKeyFile, "")
    if (/^[A-Za-z0-9_-]{43}$/.test(kept)) return kept
    const key = newListKey()
    replaceFile(this.newKeyFile, key)
    return key
  }

  // { tasks, sync }; sync is null before this device joined a hub.
  read() {
    const { content, error } = TasksFile.read(readOr(this.tasksFile, ""))
    if (!content) throw new Error(`Can't read ${this.tasksFile} (${error}).`)
    return content
  }

  // change({ tasks, sync }) returns the new { tasks, sync }, or the same to
  // leave the file alone.
  async update(change) {
    await this.lock()
    try {
      const before = this.read()
      const after = change(before)
      if (after !== before) replaceFile(this.tasksFile, TasksFile.write(after))
      return after
    } finally {
      rmSync(this.lockFile, { force: true })
    }
  }

  // A change made by a person on this device: change(tasks, sync).
  edit(change) {
    return this.update((content) => TasksFile.edit(content, change(content.tasks, content.sync), Date.now()))
  }

  async lock() {
    const start = Date.now()
    for (;;) {
      try {
        closeSync(openSync(this.lockFile, "wx", 0o600))
        return
      } catch (error) {
        if (error.code !== "EEXIST") throw error
      }
      if (existsSync(this.lockFile)) {
        const age = Date.now() - (statSync(this.lockFile, { throwIfNoEntry: false })?.mtimeMs ?? Date.now())
        if (age > LOCK_STALE) rmSync(this.lockFile, { force: true })
      }
      if (Date.now() - start > LOCK_WAIT) throw new Error(`${this.lockFile} is in use.`)
      await new Promise((resolve) => setTimeout(resolve, 20))
    }
  }
}
