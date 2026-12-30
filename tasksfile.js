.pragma library
.import "tasks.js" as Tasks
.import "places.js" as Places
.import "sync.js" as Sync

// What the tasks file holds, and every way it changes: by a person on this
// device, by the hub, and by another program. TaskStore.qml (the app) and
// sync/files.mjs (the todo command) read and write the file itself; the tests
// in test/ load this file directly.
//
// content: { tasks, sync }. sync is the state of sync (sync.js), or null while
// it has never been turned on. No content is ever changed: each function
// returns a new one, or the same one when both stay the same objects.

// { content, error }: error says why the text can't be read, else "". Nobody
// may write over a file that can't be read.
function read(text) {
  var file = Tasks.parseStore(text)
  if (!file.ok) return { content: null, error: file.error }
  var content = file.sync ? Sync.readState(file.sync, file.tasks) : { tasks: file.tasks, sync: null }
  return { content: content, error: content ? "" : "sync state is not valid" }
}

function write(content) {
  return Tasks.serialize(content.tasks, content.sync)
}

// ---- changes a person makes -----------------------------------------------------

// tasks: the list after the change. now: not before the change was made, else a
// new task could count as newer than what is changed in it later.
function edit(content, tasks, now) {
  if (tasks === content.tasks) return content
  return { tasks: tasks, sync: content.sync ? Sync.changed(content.tasks, tasks, content.sync, now) : null }
}

// What the app lets people do. The first two parameters are the content and
// at: { now, today, random: from 0 to 1 }. What follows is as in tasks.js and
// places.js.
var CHANGES = {
  // draft: as for Tasks.addTask, also for areas, projects, and headings. The
  // new one is the first in the list.
  add: function(c, at, draft) { return Tasks.addTask(c.tasks, draft, at.now, at.random) },
  // text, description: null keeps what is there.
  edit: function(c, at, id, text, description) {
    var t = Tasks.findTask(c.tasks, id)
    return t ? Tasks.editTask(c.tasks, id, text === null ? t.text : text, description === null ? t.description : description) : c.tasks
  },
  setDone: function(c, at, id, done) { return Tasks.setDone(c.tasks, id, done, at.now, c.sync ? c.sync.deleted : null) },
  toggleStar: function(c, at, id) { return Tasks.toggleStar(c.tasks, id) },
  setStart: function(c, at, id, start) { return Tasks.setStart(c.tasks, id, start) },
  setDue: function(c, at, id, due) { return Tasks.setDue(c.tasks, id, due) },
  setRepeat: function(c, at, id, repeat) { return Tasks.setRepeat(c.tasks, id, repeat) },
  // text: an item a line.
  addItems: function(c, at, id, text) {
    return Tasks.addItems(c.tasks, id, text, at.now, at.random, Sync.removedItems(Tasks.findTask(c.tasks, id), c.sync))
  },
  editItem: function(c, at, id, item, text) { return Tasks.editItem(c.tasks, id, item, text) },
  tickItem: function(c, at, id, item, done) { return Tasks.tickItem(c.tasks, id, item, done) },
  removeItem: function(c, at, id, item) { return Tasks.removeItem(c.tasks, id, item) },
  moveItem: function(c, at, id, item, index) { return Tasks.moveItem(c.tasks, id, item, index) },
  remove: function(c, at, id) { return Places.remove(c.tasks, id) },
  clearDone: function(c) { return Places.clearDone(c.tasks) },
  drop: function(c, at, list, shown, id, folded) { return Places.drop(c.tasks, list, shown, id, at.today, at.now, folded) },
  setParent: function(c, at, id, parent) { return Places.setParent(c.tasks, id, parent, at.now) },
  finishProject: function(c, at, id) { return Places.finishProject(c.tasks, id, at.now) }
}

// The content after the change with this name; args: what follows at above.
function change(content, name, args, at) {
  return edit(content, CHANGES[name].apply(null, [content, at].concat(args)), at.now)
}

// ---- changes from outside ---------------------------------------------------------

// What a message about the hub does to the content. The events, as
// sync/bridge.mjs sends them; others do nothing:
//   joined   device: this device was added to a hub
//   welcome  device, epoch: connected to the hub with this database. The file
//            has no sync state when it was moved away or replaced by one from
//            before sync, so then it starts here.
//   changes  changes: from other devices
//   pushed   acks: what the hub took, changes: what it had newer
function receive(content, message) {
  var tasks = content.tasks
  var sync = content.sync
  switch (message.event) {
  case "joined":
    sync = sync ? Sync.change(sync, { device: message.device }) : Sync.start(tasks, message.device)
    break
  case "welcome":
    sync = Sync.connected(sync || Sync.start(tasks, message.device), message.epoch)
    break
  case "changes":
  case "pushed":
    var merged = Sync.merge(tasks, sync, message.changes)
    tasks = merged.tasks
    sync = message.event === "pushed" ? Sync.sent(tasks, merged.sync, message.acks) : merged.sync
    break
  }
  return tasks === content.tasks && sync === content.sync ? content : { tasks: tasks, sync: sync }
}

// Another program changed the file. content: what was there before, null at
// the first read; file: what is there now. Without sync, the file counts as it
// is. With sync, what is newer in it is taken over (Sync.adopt), and the
// result has to be saved.
function takeOver(content, file, now) {
  return content && content.sync ? Sync.adopt(content.tasks, content.sync, file, now) : file
}
