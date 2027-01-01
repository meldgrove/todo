// Connects SyncClient.qml to the hub: QML has neither encryption nor
// WebSockets. It keeps the config of this device's connection (sync.json);
// the tasks and what is merged stay in TaskStore.qml.
//
//   node bridge.mjs DIRECTORY    one JSON message a line, in on stdin, out on stdout
//
// In:  { do: "start", epoch, cursor }   connect, if this device joined a hub
//      { do: "setup", hub, key }        add the first device
//      { do: "join", link }             add this device
//      { do: "push", records }          sync.js, outgoing
//      { do: "pair" | "devices" | "leave" }    { do: "remove", id }
// Out: { event: "state", name }         off, connecting, online, offline, outdated, refused
//      { event: "joined", device }      then QML starts again with "start"
//      { event: "welcome", epoch, device }  { event: "changes", changes }  { event: "ready" }
//      { event: "pushed", acks, changes }
//      { event: "pair", link, code }    code: the QR code's rows, "1" is dark
//      { event: "devices", devices }  { event: "left", reached }: whether the hub knows
//      { event: "failed", do, message }
import { execFile } from "node:child_process"
import { hostname } from "node:os"
import { createInterface } from "node:readline"
import { Files } from "./files.mjs"
import * as Hub from "./hub.mjs"

// Node.js before 22 has none. Ends before it says anything, which SyncClient
// takes as "needs a newer one".
if (typeof WebSocket === "undefined") process.exit(1)

const files = new Files(process.argv[2])
let connection = null
let position = { epoch: "", cursor: 0 }

const tell = (message) => process.stdout.write(JSON.stringify(message) + "\n")
const upTo = (changes) => { for (const { seq } of changes) position.cursor = Math.max(position.cursor, seq) }

function connect() {
  connection?.close()
  const config = files.config()
  if (!config) {
    tell({ event: "state", name: "off" })
    return
  }
  // What was passed on counts as merged: QML gets it in the same order.
  connection = new Hub.HubConnection(config, {
    position: () => position,
    state: (name) => tell({ event: "state", name }),
    welcome: (epoch) => {
      if (epoch !== position.epoch) position = { epoch, cursor: 0 }
      tell({ event: "welcome", epoch, device: config.device })
    },
    changes: (changes) => {
      upTo(changes)
      tell({ event: "changes", changes })
    },
    ready: () => tell({ event: "ready" }),
    pushed: (acks, changes) => {
      upTo(acks)
      tell({ event: "pushed", acks, changes })
    }
  })
  connection.connect()
}

async function join(options) {
  const config = await Hub.join({ ...options, name: hostname() })
  files.setConfig(config)
  tell({ event: "joined", device: config.device })
}

// The QR code as rows of "0" and "1", or [] without qrencode.
function qrCode(text) {
  return new Promise((resolve) => {
    const child = execFile("qrencode", ["-t", "ASCII", "-m", "2", "-o", "-"], (error, out) => {
      resolve(error ? [] : out.split("\n").filter(Boolean).map((row) => row.replace(/(.)./g, (_, c) => (c === "#" ? "1" : "0"))))
    })
    child.on("error", () => resolve([]))
    child.stdin?.on("error", () => {})
    child.stdin?.end(text)
  })
}

const actions = {
  start({ epoch, cursor }) {
    position = { epoch, cursor }
    connect()
  },
  setup: ({ hub, key }) => join({ hub, setupKey: key, key: files.newKey() }),
  join: ({ link }) => join({ link }),
  push: ({ records }) => { connection?.push(records) },
  async pair() {
    const { link } = await Hub.pair(files.config())
    tell({ event: "pair", link, code: await qrCode(link) })
  },
  async devices() {
    tell({ event: "devices", devices: await Hub.devices(files.config()) })
  },
  async remove({ id }) {
    await Hub.removeDevice(files.config(), id)
    await actions.devices()
  },
  async leave() {
    const reached = await Hub.leave(files.config())
    connection?.close()
    files.setConfig(null)
    tell({ event: "left", reached })
  }
}

// The Omarchy shell is gone when stdin ends.
const lines = createInterface({ input: process.stdin })
lines.on("close", () => process.exit(0))
lines.on("line", async (line) => {
  const message = JSON.parse(line)
  try {
    await actions[message.do](message)
  } catch (error) {
    tell({ event: "failed", do: message.do, message: error instanceof Hub.HubError ? error.message : `Something went wrong (${error.message}).` })
  }
})
