// Keeps the tasks file of this device in sync with the hub.
import { watch } from "node:fs"
import { Sync, TasksFile } from "./engine.mjs"
import { HubConnection } from "./hub.mjs"

const BATCH = 200

export class Device {
  // onState(name): connecting, online, offline, outdated, refused, or synced: connected
  // and nothing left to send.
  constructor(files, { onState = () => {}, onError = (error) => { throw error } } = {}) {
    this.files = files
    this.onState = onState
    this.onError = onError
    // One step after the other, in the order the messages came.
    this.queue = Promise.resolve()
    const { sync } = files.read()
    const config = files.config()
    this.connection = new HubConnection(config, {
      // The tasks file has no sync state when it was moved away or replaced
      // by one from before sync: then welcome starts one.
      position: () => ({ epoch: this.sync?.epoch ?? "", cursor: this.sync?.cursor ?? 0 }),
      state: (name) => this.onState(name),
      welcome: (epoch) => this.receive({ event: "welcome", epoch, device: config.device }),
      changes: (changes) => this.receive({ event: "changes", changes }),
      ready: () => this.step((s) => s, true),
      pushed: (acks, changes) => this.receive({ event: "pushed", acks, changes }, true)
    })
    this.sync = sync
  }

  step(change, thenPush = false) {
    this.queue = this.queue.then(async () => {
      const after = await this.files.update(change)
      this.sync = after.sync
      if (thenPush) this.push(after)
    // Not waited for: what it does may wait for this step (stop).
    }).catch((error) => { this.onError(error) })
    return this.queue
  }

  receive(message, thenPush) {
    return this.step((s) => TasksFile.receive(s, message), thenPush)
  }

  push({ tasks, sync }) {
    if (!this.connection.ready || this.connection.sent.size > 0) return
    const records = Sync.outgoing(tasks, sync, BATCH)
    if (records.length === 0) this.onState("synced")
    else this.connection.push(records)
  }

  start() {
    this.connection.connect()
    // Commands change the file while the service runs.
    this.watcher = watch(this.files.directory, (_, name) => {
      if (name !== "tasks.json") return
      clearTimeout(this.settle)
      this.settle = setTimeout(() => this.step((s) => s, true), 100)
    })
  }

  async stop() {
    this.watcher?.close()
    clearTimeout(this.settle)
    this.connection.close()
    await this.queue
  }
}

// Exchanges everything once. Returns whether it worked within the time.
export async function syncOnce(files, timeout = 20_000) {
  let device
  try {
    return await new Promise((resolve, reject) => {
      const timer = setTimeout(() => resolve(false), timeout)
      device = new Device(files, {
        onError: reject,
        onState: (name) => {
          if (!["synced", "refused", "outdated"].includes(name)) return
          clearTimeout(timer)
          if (name === "synced") resolve(true)
          else reject(new Error(name === "refused" ? "This device was removed from the hub."
            : "This device and the hub have different versions of To Do. Update both; then sync goes on."))
        }
      })
      device.connection.connect()
    })
  } finally {
    await device?.stop()
  }
}
