import QtQuick
import Quickshell.Io
import "sync.js" as Sync

// Keeps the store in sync with the hub, through sync/bridge.mjs. What a
// change means is up to sync.js; the store saves the results.
Item {
  id: client
  visible: false

  property var store: null

  // "off": this device does not sync. "connecting", "online", "offline".
  // "refused": the device was removed from the hub.
  property string status: "off"
  // An answer to setup, join, pair, devices, remove, or leave is awaited.
  property bool busy: false
  // Why the last of those failed, for people to read.
  property string problem: ""
  // The link and code that add a device, while they are shown.
  property string pairLink: ""
  property var pairCode: []
  property var devices: []
  readonly property bool on: status !== "off"
  readonly property int waiting: store && store.sync ? Sync.pendingCount(store.sync) : 0

  // Records per message; the bridge splits what is too large.
  readonly property int batch: 200
  property bool pushing: false

  readonly property string script: decodeURIComponent(String(Qt.resolvedUrl("sync/bridge.mjs")).replace(/^file:\/\//, ""))

  function setup(hub, key) { ask({ do: "setup", hub: hub, key: key }) }
  function join(link) { ask({ do: "join", link: link }) }
  function pair() { ask({ do: "pair" }) }
  function listDevices() { ask({ do: "devices" }) }
  function removeDevice(id) { ask({ do: "remove", id: id }) }
  function leave() { ask({ do: "leave" }) }
  function forgetPairing() {
    pairLink = ""
    pairCode = []
  }

  property var questions: []

  function ask(message) {
    busy = true
    problem = ""
    if (bridge.running) {
      send(message)
      return
    }
    questions = questions.concat([message])
    bridge.running = true
  }

  function send(message) {
    bridge.write(JSON.stringify(message) + "\n")
  }

  function start() {
    var sync = store.sync
    send({ do: "start", epoch: sync ? sync.epoch : "", cursor: sync ? sync.cursor : 0 })
  }

  function push() {
    if (status !== "online" || pushing || !store.sync) return
    var records = Sync.outgoing(store.tasks, store.sync, batch)
    if (records.length === 0) return
    pushing = true
    send({ do: "push", records: records })
  }

  function receive(message) {
    var event = message.event
    if (event === "state") {
      status = message.name
      pushing = false
    } else if (event === "joined") {
      busy = false
      store.syncStep("sync-start", function(now) {
        return { tasks: now.tasks, sync: now.sync ? Sync.change(now.sync, { device: message.device }) : Sync.start(now.tasks, message.device) }
      })
      start()
    } else if (event === "welcome") {
      // The tasks file has no sync state when it was moved away or replaced
      // by one from before sync.
      step("sync-welcome", function(now) {
        return { tasks: now.tasks, sync: Sync.connected(now.sync || Sync.start(now.tasks, message.device), message.epoch) }
      })
    } else if (event === "changes") {
      step("sync-merge", function(now) { return Sync.merge(now.tasks, now.sync, message.changes) })
    } else if (event === "ready") {
      push()
    } else if (event === "pushed") {
      pushing = false
      step("sync-pushed", function(now) {
        var merged = Sync.merge(now.tasks, now.sync, message.changes)
        return { tasks: merged.tasks, sync: Sync.sent(merged.tasks, merged.sync, message.acks) }
      })
      push()
    } else if (event === "pair") {
      busy = false
      pairLink = message.link
      pairCode = message.code
    } else if (event === "devices") {
      busy = false
      devices = message.devices
    } else if (event === "left") {
      busy = false
      status = "off"
      devices = []
      if (!message.reached) problem = "Sync is off here. The hub can't be reached, so it still lists this device. Remove it there with another device."
      forgetPairing()
      bridge.running = false
    } else if (event === "failed") {
      busy = false
      problem = message.message
      if (!on) bridge.running = false
    }
  }

  // While the store refuses changes (it shows an error), nothing may count as
  // merged, so the connection ends; it starts again from what is saved.
  function step(action, change) {
    if (!store.syncStep(action, change)) bridge.running = false
  }

  Connections {
    target: client.store
    function onChangedHere() { settle.restart() }
    function onLoadedChanged() { probe.running = true }
  }

  // Typing saves every half second; send what is there once it pauses.
  Timer {
    id: settle
    interval: 300
    onTriggered: client.push()
  }

  // Whether this device syncs: then the bridge starts with the shell.
  Process {
    id: probe
    command: ["test", "-f", client.store ? client.store.directory + "/sync.json" : ""]
    onExited: function(exitCode) {
      if (exitCode !== 0) return
      client.status = "offline"
      bridge.running = true
    }
  }

  Process {
    id: bridge
    command: ["node", client.script, client.store ? client.store.directory : ""]
    stdinEnabled: true
    onStarted: {
      if (client.status !== "off") client.start()
      var questions = client.questions
      client.questions = []
      questions.forEach(client.send)
    }
    stdout: SplitParser {
      onRead: function(line) {
        var message
        try { message = JSON.parse(line) } catch (e) { return }
        client.receive(message)
      }
    }
    stderr: SplitParser {
      onRead: function(line) { console.warn("todo: sync:", line) }
    }
    onRunningChanged: if (!running) client.stopped()
  }

  function stopped() {
    pushing = false
    if (busy) problem = "Sync needs Node.js 22 or newer. To install it, run in a terminal: omarchy install dev-env node"
    busy = false
    questions = []
    if (status === "off") return
    status = "offline"
    restart.restart()
  }

  Timer {
    id: restart
    interval: 30000
    onTriggered: if (client.status !== "off" && client.store.error === "") bridge.running = true
      else if (client.status !== "off") restart.restart()
  }
}
