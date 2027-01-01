import QtQuick
import Quickshell
import Quickshell.Io
import "tasks.js" as Tasks
import "places.js" as Places
import "tasksfile.js" as TasksFile

// Loads and saves the task list. The drop-down and the window share one store.
// What a change does to the list is up to tasksfile.js.
Item {
  id: store
  visible: false

  readonly property string stateHome: Quickshell.env("XDG_STATE_HOME") || (Quickshell.env("HOME") + "/.local/state")
  // The directory keeps the app's first name, so its tasks stay where they are.
  readonly property string directory: stateHome + "/omarchy-todo"
  readonly property string filePath: directory + "/tasks.json"

  // ErrorReports, or null.
  property var reports: null

  property var tasks: []
  // The state of sync (sync.js), or null while it has never been turned on.
  property var sync: null
  property bool ready: false
  // Whether a tasks file (or none) has been read without an error.
  property bool loaded: false
  property string error: ""
  property string today: Tasks.dateKey(new Date())
  // The text last read or saved. savedText: what the file is known to hold.
  property string lastText: ""
  property string savedText: ""
  // A save was made and the file has not been read since. FileView says it has
  // saved also when it could not, such as on a full disk, so only that tells.
  property bool saving: false
  // The last save failed: it is tried again until it works.
  property bool unsaved: false
  // The file is being read. / What was read is not in tasks yet.
  property bool reading: false
  property bool arrived: false
  // Why the last read failed (FileViewError), or 0.
  property int readError: 0

  // The tasks or the state of sync changed here: SyncClient may have
  // something to send.
  signal changedHere()

  // How many tasks are in each list (Places.counts).
  readonly property var counts: Places.counts(tasks, today)

  function read() {
    reading = true
    file.reload()
  }

  function readEnded(error) {
    reading = false
    arrived = true
    readError = error
    // Not at once: FileView loses track of a save made in its load signal.
    Qt.callLater(function() { if (!settle.running && !store.reading) store.take() })
  }

  // Takes over what was read last, once.
  function take() {
    if (!arrived) return
    arrived = false
    guard("load", function() {
      if (readError === 0) {
        apply(file.text(), true)
      } else if (readError === FileViewError.FileNotFound) {
        apply("", false)
      } else {
        ready = true
        unsaved = false
        fail("read-failed", "Can't read " + filePath + ".", "FileViewError " + readError)
      }
    })
  }

  // Before a change here: reads what changed in the file and is not in tasks
  // yet, so saving does not write over it. Also whether the last save worked.
  function catchUp() {
    if (settle.running || reading || saving) file.waitForJob()
    if (settle.running) {
      settle.stop()
      read()
      file.waitForJob()
    }
    take()
  }

  function apply(text, exists) {
    if (saving && text !== lastText && text === savedText) {
      saveFailed("not written")
      return
    }
    var recovered = unsaved && text === lastText
    saving = false
    unsaved = false
    savedText = text
    if (recovered) error = ""
    if (ready && error === "" && text === lastText) return
    var result = TasksFile.read(text)
    // Another program emptied the file and may still be about to write it.
    if (exists && tasks.length > 0 && text.trim() === "") result = { content: null, error: "empty" }
    ready = true
    if (!result.content) {
      // Never overwrite a file this version cannot read.
      fail("unreadable-file", "Can't read " + filePath + " (" + result.error + "). Changes are not saved until the file is fixed or moved away.", result.error)
      return
    }
    var next = TasksFile.takeOver(loaded ? content() : null, result.content, Date.now())
    loaded = true
    error = ""
    if (next === result.content) {
      lastText = text
      show(next)
      return
    }
    save(next)
    changedHere()
  }

  // Shows the error and reports it. kind groups the reports.
  function fail(kind, message, detail) {
    error = message
    if (reports) reports.captureMessage(kind, message, detail || "")
  }

  // Runs an action on the tasks as the file has them.
  function run(action, fn) {
    return guard(action, function() {
      catchUp()
      return fn()
    })
  }

  // An exception in fn is reported, then thrown on.
  function guard(action, fn) {
    try {
      return fn()
    } catch (e) {
      if (reports) reports.captureException(e, action)
      throw e
    }
  }

  // As in tasksfile.js.
  function content() { return { tasks: tasks, sync: sync } }

  function show(next) {
    if (next.tasks !== tasks) tasks = next.tasks
    sync = next.sync
  }

  function save(next) {
    var text = TasksFile.write(next)
    lastText = text
    show(next)
    write()
  }

  function write() {
    saving = true
    file.setText(lastText)
  }

  function saveFailed(detail) {
    unsaved = true
    fail("save-failed", "Can't save " + filePath + ". The last change is not saved yet. To Do keeps trying.", detail)
  }

  // One of TasksFile.CHANGES. Returns whether anything changed.
  function change(name, args) {
    return run(name, function() {
      if (!ready || error !== "") return false
      var now = content()
      var next = TasksFile.change(now, name, args, { now: Date.now(), today: today, random: Math.random() })
      if (next === now) return false
      save(next)
      changedHere()
      return true
    })
  }

  // A message about the hub (TasksFile.receive). Returns false when the store
  // refuses changes, so what it says is not saved.
  function receive(message) {
    return run("sync-" + message.event, function() {
      if (!ready || error !== "") return false
      var now = content()
      var next = TasksFile.receive(now, message)
      if (next !== now) save(next)
      return true
    })
  }

  // draft: as for Tasks.addTask, also for areas, projects, and headings.
  // Returns the new one's id, or "" when nothing was added.
  function add(draft) { return change("add", [draft]) ? tasks[0].id : "" }
  // text, description: null keeps what is stored.
  function edit(id, text, description) { return change("edit", [id, text, description]) }
  function setDone(id, done) { return change("setDone", [id, done]) }
  function toggleStar(id) { return change("toggleStar", [id]) }
  function setDue(id, due) { return change("setDue", [id, due]) }
  function setStart(id, start) { return change("setStart", [id, start]) }
  function setRepeat(id, repeat) { return change("setRepeat", [id, repeat]) }
  // Item changes: the checklist of the task with this id. text: an item a line.
  function addItems(id, text) { return change("addItems", [id, text]) }
  function editItem(id, item, text) { return change("editItem", [id, item, text]) }
  function tickItem(id, item, done) { return change("tickItem", [id, item, done]) }
  function removeItem(id, item) { return change("removeItem", [id, item]) }
  function moveItem(id, item, index) { return change("moveItem", [id, item, index]) }
  function remove(id) { return change("remove", [id]) }
  function clearDone() { return change("clearDone", []) }
  // list, shown, folded: as in places.js.
  function drop(list, shown, id, folded) { return change("drop", [list, shown, id, folded]) }
  function setParent(id, parent) { return change("setParent", [id, parent]) }
  function finishProject(id) { return change("finishProject", [id]) }

  function refreshToday() {
    var key = Tasks.dateKey(new Date())
    if (key !== today) today = key
  }

  // The directory is private (0700), also when it already exists. The file
  // is only read after it.
  Process {
    command: ["install", "-d", "-m", "700", store.directory]
    running: true
    onExited: function(exitCode) {
      if (exitCode !== 0) store.fail("create-directory", "Can't create " + store.directory + ".", "exit " + exitCode)
      changes.path = store.filePath
      store.reading = true
      file.path = store.filePath
    }
  }

  FileView {
    id: file
    atomicWrites: true
    printErrors: false
    onLoaded: store.readEnded(0)
    onLoadFailed: function(error) { store.readEnded(error) }
    // A save ends a read under way without a signal. Reading the file shows
    // whether it was saved.
    onSaved: {
      store.reading = false
      settle.restart()
    }
    onSaveFailed: function(error) {
      store.reading = false
      store.saveFailed("FileViewError " + error)
    }
  }

  // Only watches. FileView starts a new watcher with every reload and misses
  // what changes meanwhile, so the one that reads can't watch too.
  FileView {
    id: changes
    preload: false
    watchChanges: true
    printErrors: false
    onFileChanged: settle.restart()
  }

  // Another program may write the file in several steps: read it when they
  // are over. FileView ignores a reload while it reads.
  Timer {
    id: settle
    interval: 100
    onTriggered: if (store.reading) restart()
      else store.read()
  }

  Timer {
    interval: 10000
    running: store.unsaved
    repeat: true
    onTriggered: if (!store.reading && !settle.running) store.write()
  }

  Timer {
    interval: 60000
    running: true
    repeat: true
    onTriggered: store.refreshToday()
  }
}
