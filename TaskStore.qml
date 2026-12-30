import QtQuick
import Quickshell
import Quickshell.Io
import "tasks.js" as Tasks
import "places.js" as Places
import "sync.js" as Sync

// Loads and saves the task list. The drop-down and the window share one store.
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
  property string lastText: ""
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
        fail("read-failed", "Can't read " + filePath + ".", "FileViewError " + readError)
      }
    })
  }

  // Before a change here: reads what changed in the file and is not in tasks
  // yet, so saving does not write over it.
  function catchUp() {
    if (settle.running || reading) file.waitForJob()
    if (settle.running) {
      settle.stop()
      read()
      file.waitForJob()
    }
    take()
  }

  function apply(text, exists) {
    if (ready && error === "" && text === lastText) return
    var result = Tasks.parseStore(text)
    // Another program emptied the file and may still be about to write it.
    if (exists && tasks.length > 0 && text.trim() === "") result = { ok: false, error: "empty" }
    ready = true
    if (!result.ok) {
      // Never overwrite a file this version cannot read.
      fail("unreadable-file", "Can't read " + filePath + " (" + result.error + "). Changes are not saved until the file is fixed or moved away.", result.error)
      return
    }
    var file = result.sync ? Sync.readState(result.sync, result.tasks) : { tasks: result.tasks, sync: null }
    if (!file) {
      fail("unreadable-file", "Can't read " + filePath + " (sync state is not valid). Changes are not saved until the file is fixed or moved away.", "sync state")
      return
    }
    var first = !loaded
    loaded = true
    error = ""
    if (first || !sync) {
      lastText = text
      tasks = file.tasks
      sync = file.sync
      return
    }
    // The file changed outside To Do: take over what is newer in it.
    var adopted = Sync.adopt(tasks, sync, file, Date.now())
    save(adopted.tasks, adopted.sync)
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

  function commit(next) {
    if (!ready || error !== "" || next === tasks) return false
    save(next, sync ? Sync.changed(tasks, next, sync, Date.now()) : null)
    changedHere()
    return true
  }

  function save(nextTasks, nextSync) {
    var text = Tasks.serialize(nextTasks, nextSync)
    lastText = text
    if (nextTasks !== tasks) tasks = nextTasks
    sync = nextSync
    file.setText(text)
  }

  // Changes that sync makes: change({ tasks, sync }) returns the new ones.
  // Returns whether they were saved.
  function syncStep(action, change) {
    return run(action, function() {
      if (!ready || error !== "") return false
      var next = change({ tasks: tasks, sync: sync })
      if (next.tasks !== tasks || next.sync !== sync) save(next.tasks, next.sync)
      return true
    })
  }

  // draft: as for Tasks.addTask, also for areas, projects, and headings.
  // Returns the new one's id, or "" when nothing was added.
  function add(draft) {
    return run("add", function() {
      var next = Tasks.addTask(tasks, draft, Date.now(), Math.random())
      return next !== tasks && commit(next) ? next[0].id : ""
    })
  }
  function setDone(id, done) { return run("setDone", function() { return commit(Tasks.setDone(tasks, id, done, Date.now(), sync ? sync.deleted : null)) }) }
  function toggleStar(id) { return run("toggleStar", function() { return commit(Tasks.toggleStar(tasks, id)) }) }
  function setDue(id, due) { return run("setDue", function() { return commit(Tasks.setDue(tasks, id, due)) }) }
  function setStart(id, start) { return run("setStart", function() { return commit(Tasks.setStart(tasks, id, start)) }) }
  function setRepeat(id, repeat) { return run("setRepeat", function() { return commit(Tasks.setRepeat(tasks, id, repeat)) }) }
  // text, description: null keeps what is stored.
  function edit(id, text, description) {
    return run("edit", function() {
      var task = Tasks.findTask(tasks, id)
      if (!task) return false
      return commit(Tasks.editTask(tasks, id, text === null ? task.text : text, description === null ? task.description : description))
    })
  }
  // Item changes: the checklist of the task with this id. text: an item a line.
  function addItems(id, text) {
    return run("addItems", function() {
      return commit(Tasks.addItems(tasks, id, text, Date.now(), Math.random(), Sync.removedItems(Tasks.findTask(tasks, id), sync)))
    })
  }
  function editItem(id, item, text) { return run("editItem", function() { return commit(Tasks.editItem(tasks, id, item, text)) }) }
  function tickItem(id, item, done) { return run("tickItem", function() { return commit(Tasks.tickItem(tasks, id, item, done)) }) }
  function removeItem(id, item) { return run("removeItem", function() { return commit(Tasks.removeItem(tasks, id, item)) }) }
  function moveItem(id, item, index) { return run("moveItem", function() { return commit(Tasks.moveItem(tasks, id, item, index)) }) }
  function remove(id) { return run("remove", function() { return commit(Places.remove(tasks, id)) }) }
  function clearDone() { return run("clearDone", function() { return commit(Places.clearDone(tasks)) }) }
  // before, after: the ids of its new neighbours, or null. parent: as in places.js.
  function move(id, before, after, parent) {
    return run("move", function() { return commit(Places.move(tasks, id, before, after, Date.now(), parent)) })
  }
  function moveInFocus(id, index) { return run("moveInFocus", function() { return commit(Places.moveInFocus(tasks, id, index, today)) }) }
  function setParent(id, parent) { return run("setParent", function() { return commit(Places.setParent(tasks, id, parent, Date.now())) }) }
  function finishProject(id) { return run("finishProject", function() { return commit(Places.finishProject(tasks, id, Date.now())) }) }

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
    // A save ends a read under way without a signal.
    onSaved: store.reading = false
    onSaveFailed: function(error) {
      store.reading = false
      store.fail("save-failed", "Can't save " + store.filePath + ". Recent changes are not saved.", "FileViewError " + error)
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
    interval: 60000
    running: true
    repeat: true
    onTriggered: store.refreshToday()
  }
}
