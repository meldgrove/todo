// The connection to the hub: adding this device, sending records, and
// receiving the ones of other devices. What they mean is up to the caller
// (sync.js); docs/sync.md describes the messages.
import { Box } from "./crypto.mjs"

// Of the messages and the records in them; the hub has to have the same.
const VERSION = 2
const PING_EVERY = 45_000
const PONG_WITHIN = 15_000
const RETRY_FIRST = 1_000
const RETRY_MOST = 60_000
// Most the hub takes in one message, less some room.
const MESSAGE_BYTES = 700_000

export class HubError extends Error {
  constructor(message, code = "") {
    super(message)
    this.code = code
  }
}

// "https://host" of what was typed. Without encryption only for this computer.
export function hubAddress(text) {
  let url
  try {
    url = new URL(/^[a-z]+:\/\//i.test(text.trim()) ? text.trim() : `https://${text.trim()}`)
  } catch {
    throw new HubError("That is not an address.")
  }
  const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) throw new HubError("The hub's address must start with https://.")
  return url.origin
}

async function request(hub, bearer, method, path, body) {
  let response
  try {
    response = await fetch(`${hub}/api/${path}`, {
      method,
      headers: { authorization: `Bearer ${bearer}`, ...(body ? { "content-type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(20_000)
    })
  } catch {
    throw new HubError(`Can't reach ${hub}.`, "unreachable")
  }
  const answer = await response.json().catch(() => null)
  if (!response.ok || !answer) throw new HubError(answer?.error || `${hub} is not a To Do hub (HTTP ${response.status}).`, answer?.code || "")
  return answer
}

// Links that add a device. The part after # stays on the devices: a browser
// that opens the link does not send it.
export function pairLink(hub, code, key) {
  return `${hub}/pair#${code}.${key}`
}

export function readPairLink(text) {
  const match = /^(.+)\/pair#([A-Za-z0-9_-]{16,})\.([A-Za-z0-9_-]{43})$/.exec(text.trim())
  if (!match) throw new HubError("That is not a link from To Do.")
  return { hub: hubAddress(match[1]), code: match[2], key: match[3] }
}

// Adds this device and returns its config: { hub, device, token, key }.
//   first device: { hub, setupKey, key, reset }    others: { link }
// key: for the new list (files.mjs, newKey).
export async function join({ hub, setupKey, key, reset, link, name }) {
  const from = link ? readPairLink(link) : { hub: hubAddress(hub), code: setupKey.trim(), key }
  if (reset) await request(from.hub, from.code, "POST", "reset")
  const answer = await request(from.hub, from.code, "POST", "devices", { name, check: new Box(from.key).check })
  return { hub: from.hub, device: answer.device, token: answer.token, key: from.key }
}

export const devices = (config) => request(config.hub, config.token, "GET", "devices").then((a) => a.devices)
export const removeDevice = (config, id) => request(config.hub, config.token, "DELETE", `devices/${id}`)
// Takes this device off the hub. Returns whether the hub could be reached.
export async function leave(config) {
  try {
    await removeDevice(config, config.device)
  } catch (error) {
    if (error.code === "unreachable") return false
    if (error.code !== "unknown-device") throw error
  }
  return true
}

export async function pair(config) {
  const { code, expires } = await request(config.hub, config.token, "POST", "pairing")
  return { link: pairLink(config.hub, code, config.key), expires }
}

// Stays connected until close(). handlers:
//   position()                   { epoch, cursor } to start from
//   state(name)                  connecting, online, offline, outdated: the
//                                hub has another version, it tries again; or
//                                refused: this device was removed, it does not
//   welcome(epoch)               before the first changes
//   changes([{ seq, record }])   record is null when it can't be decrypted
//   ready()                      everything missed has arrived
//   pushed(acks, changes)        acks: [{ id, seq, revision }]; changes: records
//                                the hub has a newer one of
export class HubConnection {
  constructor(config, handlers) {
    this.config = config
    this.on = handlers
    this.box = new Box(config.key)
    this.retry = RETRY_FIRST
    this.closed = false
    this.ready = false
    // hub id: { id, revision } of records sent and not answered.
    this.sent = new Map()
  }

  connect() {
    if (this.closed) return
    clearTimeout(this.retryTimer)
    this.on.state("connecting")
    const socket = new WebSocket(`${this.config.hub.replace(/^http/, "ws")}/api/sync`, {
      headers: { authorization: `Bearer ${this.config.token}` }
    })
    this.socket = socket
    // A server that accepts but never answers.
    this.watch = setTimeout(() => this.lost(socket), PONG_WITHIN)
    socket.onopen = () => {
      const { epoch, cursor } = this.on.position()
      socket.send(JSON.stringify({ type: "hello", version: VERSION, epoch, cursor }))
    }
    socket.onmessage = (event) => { if (this.socket === socket) this.receive(event.data) }
    socket.onclose = (event) => this.lost(socket, event.code)
    socket.onerror = () => this.lost(socket)
  }

  receive(data) {
    if (data === "pong") {
      clearTimeout(this.watch)
      return
    }
    const message = JSON.parse(data)
    if (message.type === "welcome") {
      this.on.welcome(message.epoch)
    } else if (message.type === "changes") {
      this.on.changes(this.open(message.changes))
    } else if (message.type === "ready") {
      clearTimeout(this.watch)
      this.ready = true
      this.retry = RETRY_FIRST
      this.pings = setInterval(() => this.ping(), PING_EVERY)
      this.on.state("online")
      this.on.ready()
    } else if (message.type === "pushed") {
      const acks = message.accepted.map(({ id, seq }) => ({ ...this.sent.get(id), seq })).filter((ack) => ack.id)
      this.sent.clear()
      this.on.pushed(acks, this.open(message.conflicts))
    }
  }

  open(changes) {
    return changes.map(({ id, seq, blob }) => ({ seq, record: this.box.open(id, blob) }))
  }

  // Sends records (sync.js, outgoing) and returns how many: the rest did not
  // fit. pushed() answers; nothing is sent before that.
  push(records) {
    if (!this.ready || this.sent.size > 0 || records.length === 0) return 0
    const changes = []
    let size = 0
    for (const { id, base, revision, record } of records) {
      const change = { id: this.box.hubId(id), base, blob: this.box.seal(record) }
      size += change.blob.length + 100
      if (changes.length > 0 && size > MESSAGE_BYTES) break
      changes.push(change)
      this.sent.set(change.id, { id, revision })
    }
    this.socket.send(JSON.stringify({ type: "push", changes }))
    return changes.length
  }

  ping() {
    this.socket.send("ping")
    const socket = this.socket
    this.watch = setTimeout(() => this.lost(socket), PONG_WITHIN)
  }

  lost(socket, code) {
    if (this.socket !== socket) return
    this.stop()
    if (this.closed) return
    if (code === 4001) {
      this.refuse()
      return
    }
    this.on.state(code === 4002 ? "outdated" : "offline")
    const wait = this.retry * (0.75 + Math.random() / 2)
    this.retry = Math.min(this.retry * 2, RETRY_MOST)
    this.retryTimer = setTimeout(() => this.retryOrRefuse(), wait)
  }

  // A socket does not say why it failed, so ask whether this device is known.
  async retryOrRefuse() {
    try {
      await devices(this.config)
    } catch (error) {
      if (this.closed) return
      if (error.code === "unknown-device") {
        this.refuse()
        return
      }
    }
    this.connect()
  }

  refuse() {
    this.closed = true
    this.on.state("refused")
  }

  stop() {
    clearTimeout(this.watch)
    clearInterval(this.pings)
    this.ready = false
    this.sent.clear()
    const socket = this.socket
    this.socket = null
    try { socket?.close() } catch {}
  }

  close() {
    this.closed = true
    clearTimeout(this.retryTimer)
    this.stop()
  }
}
