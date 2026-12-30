// Keeps the tasks file of this device in sync with the hub.
import { watch } from "node:fs"
import { Sync } from "./engine.mjs"
import { HubConnection } from "./hub.mjs"

const BATCH = 200

export class Device {
  // onState(name): connecting, online, offline, refused, or synced: connected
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
      welcome: (epoch) => this.step((s) => ({ ...s, sync: Sync.connected(s.sync ?? Sync.start(s.tasks, config.device), epoch) })),
      changes: (changes) => this.step((s) => Sync.merge(s.tasks, s.sync, changes)),
      ready: () => this.step((s) => s, true),
      pushed: (acks, changes) => this.step((s) => {
        const merged = Sync.merge(s.tasks, s.sync, changes)
        return { tasks: merged.tasks, sync: Sync.sent(merged.tasks, merged.sync, acks) }
      }, true)
    })
    this.sync = sync
  }

  step(change, thenPush = false) {
    this.queue = this.queue.then(async () => {
      const after = await this.files.update((state) => {
        const { tasks, sync } = change(state)
        return { tasks, sync }
      })
      this.sync = after.sync
      if (thenPush) this.push(after)
    }).catch(this.onError)
    return this.queue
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
          if (name !== "synced" && name !== "refused") return
          clearTimeout(timer)
          if (name === "synced") resolve(true)
          else reject(new Error("This device was removed from the hub."))
        }
      })
      device.connection.connect()
    })
  } finally {
    await device?.stop()
  }
}
