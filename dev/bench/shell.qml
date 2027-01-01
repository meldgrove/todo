//@ pragma AppId todo-bench
import QtQuick
import QtQuick.Window
import Quickshell
import Quickshell.Io
import "todo" as Todo

// Times what people do in the real app (Main.qml), see dev/bench/run. Each
// action runs several times. For each, in milliseconds:
//   blocked  until the app can take the next event: the event itself and what
//            it left for right after
//   shown    until the frame with the result is on the screen
ShellRoot {
  id: bench

  readonly property int rounds: Number(Quickshell.env("BENCH_ROUNDS") || 5)
  readonly property string only: Quickshell.env("BENCH_ONLY") || ""
  property real began: Date.now()
  property var app: null
  property var store: null
  property var drop: null
  property var view: null
  property var appWindow: null
  property var results: ({})

  Component { id: main; Todo.Main {} }

  // The first object below this one that fits.
  function find(object, fits, seen) {
    if (!object || seen.indexOf(object) >= 0) return null
    seen.push(object)
    if (fits(object)) return object
    var lists = [object.contentItem ? [object.contentItem] : [], object.data || [], object.children || []]
    for (var l = 0; l < lists.length; l++)
      for (var n = 0; n < lists[l].length; n++) {
        var found = find(lists[l][n], fits, seen)
        if (found) return found
      }
    return null
  }

  Component.onCompleted: {
    began = Date.now()
    app = main.createObject(bench)
    store = find(app, function(o) { return o.changedHere !== undefined }, [])
    drop = find(app, function(o) { return o.closeRequested !== undefined && o.popupBounds }, [])
    view = find(app, function(o) { return o.closeRequested !== undefined && o.surface === "window" }, [])
    appWindow = find(app, function(o) { return o.title === "To Do" && o.minimumSize !== undefined }, [])
    waiting.start()
  }

  // The app starts: until the tasks are in its lists.
  Timer {
    id: waiting
    interval: 1
    repeat: true
    onTriggered: if (bench.store.ready) {
      stop()
      bench.results["start"] = [{ blocked: Date.now() - bench.began, shown: 0 }]
      if (bench.store.error !== "") console.log("BENCH error " + bench.store.error)
      bench.next()
    }
  }

  function list(id) { return function() { view.send({ type: "list", list: id }) } }
  function key(name, from) { return function() { view.send({ type: "key", name: name, from: from || "title" }) } }
  function someProject() {
    return store.tasks.filter(function(t) { return t.kind === "project" && t.doneAt === null })[0].id
  }
  // The search field, which has no other name outside.
  function searchField() {
    return find(view, function(o) { return o.placeholderText !== undefined && String(o.placeholderText).indexOf("Search") === 0 }, [])
  }
  function type(text) {
    var field = searchField()
    field.text = text
    field.textEdited()
  }
  function hubChanges(count) {
    var tasks = store.tasks.filter(function(t) { return t.kind === null }).slice(0, count)
    var ms = Date.now() + 1000
    return tasks.map(function(t, n) {
      var fields = {}
      var stamp = ms + "-0000-otherdev"
      ;["description", "due", "starred", "doneAt"].forEach(function(f) { fields[f] = [t[f], stamp] })
      fields.text = [t.text + " " + n, stamp]
      return { seq: store.sync.cursor + n + 1, record: { v: 1, id: t.id, createdAt: t.createdAt, fields: fields } }
    })
  }

  // before: not timed. view: whose frame counts.
  readonly property var steps: [
    { name: "open the drop-down", view: "drop", before: function() { app.close() }, act: function() { app.open("") } },
    { name: "drop-down: star a task", view: "drop", before: function() {}, act: function(n) { store.toggleStar(drop.rows.filter(function(r) { return r.kind === "task" })[2].task.id) } },
    { name: "open the window", view: "window", before: function() { app.close(); appWindow.visible = false }, act: function() { app.open("window") } },
    { name: "go to Inbox", before: list("focus"), act: list("inbox") },
    { name: "go to Upcoming", before: list("focus"), act: list("upcoming") },
    { name: "go to Anytime", before: list("focus"), act: list("anytime") },
    { name: "go to Done", before: list("focus"), act: list("done") },
    { name: "go to a project", before: list("focus"), act: function() { view.send({ type: "list", list: someProject() }) } },
    { name: "Focus: next task (Down)", before: list("focus"), act: key("Down") },
    { name: "Done: next task (Down)", before: list("done"), act: key("Down") },
    { name: "Focus: star a task", before: list("focus"), act: function() { view.send({ type: "act", action: "star", id: view.rows.filter(function(r) { return r.kind === "task" })[1].task.id }) } },
    { name: "Focus: finish a task", before: list("focus"), act: function() { view.send({ type: "act", action: "finish", id: view.rows.filter(function(r) { return r.kind === "task" })[1].task.id }) } },
    { name: "Focus: add a task", before: list("focus"), act: function(n) { store.add({ text: "New task " + n, start: store.today }) } },
    { name: "Focus: type a letter", before: list("focus"), act: function() { view.send({ type: "typed" }) } },
    { name: "open a task", before: list("focus"), act: function() { view.send({ type: "open", id: view.rows.filter(function(r) { return r.kind === "task" })[0].task.id }) } },
    { name: "save a title", before: list("focus"), act: function(n) { store.edit(view.rows.filter(function(r) { return r.kind === "task" })[0].task.id, "Title " + n, null) } },
    { name: "search: first letter", before: function() { list("focus")(); view.send({ type: "search" }) }, act: function() { type("g") } },
    { name: "search: a word", before: function() { type("garde") }, act: function() { type("garden") } },
    { name: "200 changes from the hub", needsSync: true, before: list("focus"), act: function() { store.receive({ event: "changes", changes: bench.changes }) },
      prepare: function() { bench.changes = store.sync ? hubChanges(200) : [] } }
  ]
  property var changes: []

  property int at: 0
  property int round: 0
  property real t0: 0
  property real t1: 0

  function next() {
    // There are changes from the hub only in a file that syncs.
    while (at < steps.length && ((only !== "" && !new RegExp(only).test(steps[at].name)) || (steps[at].needsSync && !store.sync))) at++
    if (at >= steps.length) {
      console.log("BENCH " + JSON.stringify(results))
      Qt.callLater(Qt.quit)
      return
    }
    var step = steps[at]
    // Without a window, there are no frames.
    if (step.view === undefined && !appWindow.visible) app.open("window")
    step.before()
    if (step.prepare) step.prepare()
    pause.restart()
  }

  // Until nothing is left from the step before.
  Timer {
    id: pause
    interval: 150
    onTriggered: {
      var step = bench.steps[bench.at]
      frames.target = null
      gc()
      bench.t1 = 0
      bench.t0 = Date.now()
      step.act(bench.round)
      Qt.callLater(function() { bench.t1 = Date.now(); bench.watch() })
    }
  }

  function watch() {
    var step = steps[at]
    var item = step.view === "drop" ? drop : view
    var win = item.Window.window
    if (!win) return retry.restart()
    frames.target = win
    win.update()
  }
  Timer { id: retry; interval: 1; onTriggered: bench.watch() }

  Connections {
    id: frames
    target: null
    function onFrameSwapped() {
      frames.target = null
      var step = bench.steps[bench.at]
      if (!bench.results[step.name]) bench.results[step.name] = []
      bench.results[step.name].push({ blocked: bench.t1 - bench.t0, shown: Date.now() - bench.t0 })
      if (++bench.round >= bench.rounds) {
        bench.round = 0
        bench.at++
      }
      Qt.callLater(bench.next)
    }
  }
}
