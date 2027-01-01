// The To Do hub: passes encrypted changes between the devices of one person.
// It stores the latest record of every task and never sees what is in it.
// One Durable Object holds everything. ../../docs/sync.md describes the API.
import { DurableObject } from "cloudflare:workers"

// Of the messages and the records in them. The hub cannot read a record, so
// it cannot turn an old one into a new one: with a new version it starts
// empty, and the devices send everything again.
const VERSION = 2
const CODE_MINUTES = 10
const MAX_DEVICES = 50
const MAX_TASKS = 100_000
// About 10,000 characters of description, encrypted.
const MAX_BLOB = 200_000
const MAX_PUSH = 500
const PAGE_BYTES = 700_000

const json = (body, status = 200) => Response.json(body, { status, headers: { "cache-control": "no-store" } })
const refuse = (status, code, error) => json({ code, error }, status)

export default {
  async fetch(request, env) {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith("/api/")) return env.HUB.getByName("hub").fetch(request)
    if (pathname === "/pair") return page("Add a device to To Do", "This page has no code to scan. In To Do on the new device, tap the cloud and paste this page's address. " +
      "To scan a code instead, open To Do on a device that already syncs, click the cloud, then Add a device.")
    // The release workflow asks before it deploys (.github/workflows/release.yml).
    if (pathname === "/version") return new Response(String(VERSION), { headers: { "cache-control": "no-store" } })
    if (pathname === "/") return page("To Do hub", "This hub passes encrypted changes between devices. There is nothing to see here.")
    return new Response("Not found", { status: 404 })
  }
}

function page(title, text) {
  const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width">` +
    `<meta name="color-scheme" content="light dark"><title>${title}</title>` +
    `<body style="font:1.1rem system-ui;max-width:32rem;margin:20vh auto;padding:0 1rem"><h1 style="font-size:1.4rem">${title}</h1><p>${text}</p>`
  return new Response(html, { headers: {
    "content-type": "text/html; charset=utf-8",
    "content-security-policy": "default-src 'none'; style-src 'unsafe-inline'",
    "referrer-policy": "no-referrer"
  } })
}

async function hash(text) {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)))
}

const hex = (bytes) => [...bytes].map((b) => b.toString(16).padStart(2, "0")).join("")

function randomText(bytes) {
  return btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(bytes)))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")
}

// Eight characters from a-z0-9: devices use it in their stamps.
function deviceId() {
  const letters = "abcdefghijklmnopqrstuvwxyz234567"
  return [...crypto.getRandomValues(new Uint8Array(8))].map((b) => letters[b % 32]).join("")
}

export class Hub extends DurableObject {
  constructor(state, env) {
    super(state, env)
    this.sql = state.storage.sql
    this.createTables()
    // Answered without waking the hub up.
    state.setWebSocketAutoResponse(new WebSocketRequestResponsePair("ping", "pong"))
  }

  createTables() {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS meta (name TEXT PRIMARY KEY, value) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS devices (id TEXT PRIMARY KEY, name TEXT NOT NULL, token TEXT NOT NULL UNIQUE, added INTEGER NOT NULL, seen INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS codes (code TEXT PRIMARY KEY, expires INTEGER NOT NULL) WITHOUT ROWID;
      CREATE TABLE IF NOT EXISTS records (seq INTEGER PRIMARY KEY, id TEXT NOT NULL UNIQUE, blob TEXT NOT NULL);
    `)
    // With the last number, so records of an older hub in between are noticed too.
    if (this.meta("version") !== `${VERSION}/${this.meta("seq")}`) {
      this.ctx.storage.transactionSync(() => {
        this.sql.exec("DELETE FROM records")
        this.setMeta("epoch", randomText(12))
        this.setSeq(0)
      })
    }
  }

  meta(name) {
    return this.sql.exec("SELECT value FROM meta WHERE name = ?", name).toArray()[0]?.value ?? null
  }

  setMeta(name, value) {
    this.sql.exec("INSERT INTO meta (name, value) VALUES (?1, ?2) ON CONFLICT (name) DO UPDATE SET value = ?2", name, value)
  }

  setSeq(seq) {
    this.setMeta("seq", seq)
    this.setMeta("version", `${VERSION}/${seq}`)
  }

  // ---- requests ---------------------------------------------------------------

  async fetch(request) {
    const path = new URL(request.url).pathname.slice("/api/".length)
    const bearer = /^Bearer (\S{16,200})$/.exec(request.headers.get("authorization") || "")?.[1] || ""
    const digest = await hash(bearer)
    const route = `${request.method} ${path}`

    if (route === "POST devices") return this.addDevice(request, digest)
    if (route === "POST reset") return await this.isSetupKey(digest) ? this.reset() : this.badSetupKey()

    const device = bearer && this.sql.exec("SELECT id FROM devices WHERE token = ?", hex(digest)).toArray()[0]
    if (!device) return refuse(401, "unknown-device", "This device is not on the hub.")
    if (route === "GET sync") return this.openSocket(request, device.id)
    if (route === "POST pairing") return this.newCode()
    if (route === "GET devices") {
      const devices = this.sql.exec("SELECT id, name, added, seen FROM devices ORDER BY added").toArray()
      return json({ devices: devices.map((d) => ({ ...d, current: d.id === device.id })) })
    }
    if (request.method === "DELETE" && path.startsWith("devices/")) return this.removeDevice(path.slice("devices/".length))
    return refuse(404, "not-found", "The hub does not know this request.")
  }

  async isSetupKey(digest) {
    const key = this.env.SETUP_KEY || ""
    return key.length >= 16 && crypto.subtle.timingSafeEqual(await hash(key), digest)
  }

  badSetupKey() {
    return (this.env.SETUP_KEY || "").length < 16
      ? refuse(503, "no-setup-key", "The hub has no setup key of at least 16 characters yet.")
      : refuse(401, "bad-key", "The key or link is not right. A link works once, for 10 minutes.")
  }

  // With the setup key, or once with a code from a device on the hub. check
  // proves that the device has the key of the list on this hub.
  async addDevice(request, digest) {
    const body = await request.json().catch(() => null)
    const name = String(body?.name || "").replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 60)
    const check = body?.check
    if (!name || typeof check !== "string" || !/^[A-Za-z0-9_-]{43}$/.test(check)) {
      return refuse(400, "bad-request", "The hub does not understand this request.")
    }
    const setup = await this.isSetupKey(digest)
    const token = randomText(32)
    const tokenHash = hex(await hash(token))

    // From here on nothing waits, so no other request comes in between.
    const now = Date.now()
    this.sql.exec("DELETE FROM codes WHERE expires < ?", now)
    if (!setup && this.sql.exec("SELECT 1 FROM codes WHERE code = ?", hex(digest)).toArray().length === 0) return this.badSetupKey()
    const expected = this.meta("check")
    if (expected !== null && expected !== check) {
      return refuse(409, "other-list", "This hub already has a list. Add this device with a link from a device that syncs with it.")
    }
    if (this.sql.exec("SELECT count(*) AS n FROM devices").one().n >= MAX_DEVICES) {
      return refuse(409, "too-many", "The hub has too many devices. Remove one first.")
    }
    if (expected === null) this.setMeta("check", check)
    if (!setup) this.sql.exec("DELETE FROM codes WHERE code = ?", hex(digest))
    const device = deviceId()
    this.sql.exec("INSERT INTO devices (id, name, token, added, seen) VALUES (?, ?, ?, ?, ?)", device, name, tokenHash, now, now)
    return json({ device, token }, 201)
  }

  // Forgets the list and every device. Devices keep their tasks.
  reset() {
    for (const socket of this.ctx.getWebSockets()) socket.close(4001, "removed")
    this.sql.exec("DROP TABLE meta; DROP TABLE devices; DROP TABLE codes; DROP TABLE records;")
    this.createTables()
    return json({ ok: true })
  }

  async newCode() {
    const code = randomText(18)
    const expires = Date.now() + CODE_MINUTES * 60_000
    const digest = hex(await hash(code))
    this.sql.exec("DELETE FROM codes WHERE expires < ?", Date.now())
    this.sql.exec("INSERT INTO codes (code, expires) VALUES (?, ?)", digest, expires)
    return json({ code, expires })
  }

  removeDevice(id) {
    this.sql.exec("DELETE FROM devices WHERE id = ?", id)
    for (const socket of this.ctx.getWebSockets(id)) socket.close(4001, "removed")
    return json({ ok: true })
  }

  // ---- sync ---------------------------------------------------------------------

  openSocket(request, device) {
    if (request.headers.get("upgrade") !== "websocket") return refuse(426, "bad-request", "This address is for sync connections.")
    const { 0: client, 1: server } = new WebSocketPair()
    this.ctx.acceptWebSocket(server, [device])
    server.serializeAttachment({ device, ready: false })
    return new Response(null, { status: 101, webSocket: client })
  }

  // Nothing here waits, so every device gets the changes in the order of
  // their numbers. Devices rely on that: whoever has change 7 has 1 to 6 too.
  webSocketMessage(socket, data) {
    let message
    try { message = JSON.parse(data) } catch { message = null }
    if (message?.type === "hello") this.hello(socket, message)
    else if (message?.type === "push" && socket.deserializeAttachment().ready) this.push(socket, message)
    else socket.close(4000, "bad message")
  }

  hello(socket, message) {
    if (message.version !== VERSION) {
      socket.close(4002, "version")
      return
    }
    const { device } = socket.deserializeAttachment()
    const epoch = this.meta("epoch")
    const after = message.epoch === epoch && Number.isSafeInteger(message.cursor) ? message.cursor : 0
    this.sql.exec("UPDATE devices SET seen = ? WHERE id = ?", Date.now(), device)
    socket.send(JSON.stringify({ type: "welcome", epoch }))
    let page = []
    let size = 0
    const send = () => {
      if (page.length > 0) socket.send(JSON.stringify({ type: "changes", changes: page }))
      page = []
      size = 0
    }
    for (const row of this.sql.exec("SELECT id, seq, blob FROM records WHERE seq > ? ORDER BY seq", after)) {
      if (size + row.blob.length > PAGE_BYTES) send()
      page.push(row)
      size += row.blob.length + 100
    }
    send()
    socket.serializeAttachment({ device, ready: true })
    socket.send(JSON.stringify({ type: "ready" }))
  }

  // Takes a record only when the device has merged the one it replaces, so no
  // change is overwritten unseen. Otherwise the device gets the newer record,
  // merges it, and sends again.
  push(socket, message) {
    const changes = message.changes
    const valid = Array.isArray(changes) && changes.length <= MAX_PUSH && changes.every((c) =>
      typeof c?.id === "string" && /^[A-Za-z0-9_-]{22}$/.test(c.id) && Number.isSafeInteger(c.base) &&
      typeof c.blob === "string" && c.blob.length <= MAX_BLOB)
    if (!valid) {
      socket.close(4000, "bad message")
      return
    }
    // Before anything is written: a push counts as a whole.
    if (changes.some((c) => c.base === 0) && this.sql.exec("SELECT count(*) AS n FROM records").one().n + changes.length > MAX_TASKS) {
      socket.close(4003, "full")
      return
    }
    let seq = this.meta("seq")
    const accepted = []
    const conflicts = []
    const news = []
    for (const { id, base, blob } of changes) {
      const row = this.sql.exec("SELECT id, seq, blob FROM records WHERE id = ?", id).toArray()[0]
      if (row && row.seq !== base) {
        conflicts.push(row)
        continue
      }
      seq++
      if (row) this.sql.exec("UPDATE records SET seq = ?, blob = ? WHERE id = ?", seq, blob, id)
      else this.sql.exec("INSERT INTO records (seq, id, blob) VALUES (?, ?, ?)", seq, id, blob)
      accepted.push({ id, seq })
      news.push({ id, seq, blob })
    }
    if (accepted.length > 0) this.setSeq(seq)
    socket.send(JSON.stringify({ type: "pushed", accepted, conflicts }))
    if (news.length === 0) return
    const text = JSON.stringify({ type: "changes", changes: news })
    for (const other of this.ctx.getWebSockets()) {
      if (other !== socket && other.readyState === WebSocket.OPEN && other.deserializeAttachment().ready) other.send(text)
    }
  }

  webSocketClose(socket, code) {
    try { socket.close(code === 1005 || code === 1006 ? 1000 : code) } catch {}
  }

  webSocketError() {}
}
