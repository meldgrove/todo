.pragma library
.import "tasks.js" as Tasks

// Sync without QML or network: which change to a task is newer, what still
// has to be sent, and how changes from other devices are merged. docs/sync.md
// describes the rules; android/ follows the same ones, checked against
// test/sync-vectors.json. tasksfile.js, SyncClient.qml, and sync/ (Node)
// load this file, the tests in test/ too.
//
// A stamp says when and where a field was last changed:
//   <13 digits: ms since 1970>-<4 hex digits: counter>-<8 characters: device>
// Stamps compare as text. A device's next stamp is later than every stamp it
// has seen, so a wrong clock cannot make a new change lose to an old one.
//
// Sync state, stored next to the tasks (`sync` in the tasks file):
//   device   this device, as in its stamps
//   clock    the latest stamp seen
//   epoch    which hub database cursor and seen belong to, "" before the first
//   cursor   every change of the hub up to this number is merged
//   stamps   { task id: { field: stamp } }
//   extra    { task id: { field: [value, stamp] } }: fields a newer version of
//            To Do added. Kept, so this version does not drop them.
//   deleted  { task id: stamp }
//   seen     { task id: number of the hub's change this device has merged }
//   pending  { task id: true }: changed here, not on the hub yet
//   records  the latest version of records it can read. When that was less,
//            every change is read again.
//
// Record, what devices exchange (encrypted) about one task:
//   { v: 1, id, createdAt, fields: { field: [value, stamp] } }
//   { v: 1, id, deleted: stamp }
// Areas, projects, and headings are the same with v: 2. A version of To Do
// that does not know them skips those instead of showing them as tasks.
// A record without one of the ADDED fields or an item comes from a version
// that does not know it, or nobody has changed it yet.

var RECORD_VERSION = 2
// In every record.
var FIRST_FIELDS = ["text", "description", "due", "starred", "doneAt"]
// Added since, with their value until somebody changes it.
var ADDED = { start: null, repeat: null, kind: null, parent: null, order: null, focusOrder: null }
var FIELDS = FIRST_FIELDS.concat(Object.keys(ADDED))
var IS_FIELD = {}
FIELDS.forEach(function(f) { IS_FIELD[f] = true })
// Each checklist item is a field of its own, "item-" and its id. null: removed.
var ITEM = /^item-[a-z0-9]{1,16}$/
var STAMP = /^\d{13}-[0-9a-f]{4}-[a-z0-9]{8}$/
// The device in stamps of changes made before sync was turned on.
var BEFORE_SYNC = "00000000"
// The stamp of an added field that nobody has changed. Any other is later.
var NEVER = "0000000000000-0000-00000000"
// The stamp of the task after a repeating one: devices that finish it at the
// same time make the same task, and any change to it is later.
var NEXT = "0000000000001-0000-00000000"
// The last time a date can hold.
var MAX_TIME = 8640000000000000

// ---- stamps -----------------------------------------------------------------

function pad(text, length) {
  while (text.length < length) text = "0" + text
  return text
}

function stamp(ms, counter, device) {
  return pad(String(ms), 13) + "-" + pad(counter.toString(16), 4) + "-" + device
}

// The next stamp of this device: now, or just after the latest one seen.
function nextStamp(clock, now, device) {
  var ms = Math.floor(now)
  if (!clock) return stamp(ms, 0, device)
  var lastMs = Number(clock.substring(0, 13))
  if (ms > lastMs) return stamp(ms, 0, device)
  var counter = parseInt(clock.substring(14, 18), 16) + 1
  return counter > 0xffff ? stamp(lastMs + 1, 0, device) : stamp(lastMs, counter, device)
}

function later(a, b) {
  return a > b ? a : b
}

function isStamp(value) {
  return typeof value === "string" && STAMP.test(value)
}

// Two devices never make the same stamp, but copies of one tasks file have
// equal ones from before sync. Then every device keeps the same value: null,
// then false, true, numbers, texts, each in their order.
function outranks(a, b) {
  var rank = function(v) { return v === null ? 0 : typeof v === "boolean" ? 1 : typeof v === "number" ? 2 : typeof v === "string" ? 3 : 4 }
  if (rank(a) !== rank(b)) return rank(a) > rank(b)
  return rank(a) === 4 ? JSON.stringify(a) > JSON.stringify(b) : a > b
}

// ---- state ------------------------------------------------------------------

function copy(map) {
  return Object.assign({}, map)
}

function change(sync, fields) {
  var out = copy(sync)
  for (var k in fields) out[k] = fields[k]
  return out
}

function has(map, key) {
  return Object.prototype.hasOwnProperty.call(map, key)
}

function byId(tasks) {
  var out = Object.create(null)
  for (var i = 0; i < tasks.length; i++) out[tasks[i].id] = tasks[i]
  return out
}

// The fields of these maps of fields, with the items in them. Nobody may change
// the list.
function fieldsIn(maps) {
  var names = null
  for (var i = 0; i < maps.length; i++)
    for (var f in maps[i]) if (IS_FIELD[f] !== true && ITEM.test(f)) (names = names || {})[f] = true
  return names ? FIELDS.concat(Object.keys(names)) : FIELDS
}

// The checklist as fields.
function itemFields(task) {
  var fields = {}
  for (var id in task.checklist) fields["item-" + id] = task.checklist[id]
  return fields
}

function valueOf(task, f) {
  if (!ITEM.test(f)) return task[f]
  var id = f.substring(5)
  return has(task.checklist, id) ? task.checklist[id] : null
}

// task is a copy, its checklist too.
function setValue(task, f, value) {
  if (!ITEM.test(f)) task[f] = value
  else if (value === null) delete task.checklist[f.substring(5)]
  else task.checklist[f.substring(5)] = value
}

function copyTask(task) {
  var out = copy(task)
  out.checklist = copy(task.checklist)
  return out
}

// The value of a field that nobody has changed, for those not in every record.
function untouched(f) {
  return has(ADDED, f) ? ADDED[f] : null
}

// Ids of removed items of a task that sync still knows, for Tasks.addItems.
function removedItems(task, sync) {
  if (!sync || !task) return []
  return Object.keys(sync.stamps[task.id] || {}).filter(function(f) { return ITEM.test(f) && valueOf(task, f) === null })
    .map(function(f) { return f.substring(5) })
}

// Stamps for a task nobody changed since sync was turned on.
function firstStamps(task) {
  var created = stamp(task.createdAt, 0, BEFORE_SYNC)
  var stamps = {}
  FIRST_FIELDS.forEach(function(f) { stamps[f] = created })
  if (task.doneAt !== null) stamps.doneAt = stamp(Math.max(task.doneAt, task.createdAt), 0, BEFORE_SYNC)
  fieldsIn([itemFields(task)]).forEach(function(f) {
    if (stamps[f] === undefined) stamps[f] = valueOf(task, f) === untouched(f) ? NEVER : stamp(Math.max(task.createdAt, 1), 0, BEFORE_SYNC)
  })
  return stamps
}

// The state when sync is turned on for these tasks.
function start(tasks, device) {
  var sync = { device: device, clock: "", epoch: "", cursor: 0, stamps: {}, extra: {}, deleted: {}, seen: {}, pending: {}, records: RECORD_VERSION }
  tasks.forEach(function(t) {
    sync.stamps[t.id] = firstStamps(t)
    for (var f in sync.stamps[t.id]) sync.clock = later(sync.clock, sync.stamps[t.id][f])
    sync.pending[t.id] = true
  })
  return sync
}

function isMap(value) {
  return !!value && typeof value === "object" && !Array.isArray(value)
}

// { tasks, sync } from the tasks file, or null when the state is not valid. A
// task without stamps, added to the file by hand, gets some and is sent.
// Fields an older version kept in extra move into the tasks.
function readState(raw, tasks) {
  if (!isMap(raw) || !/^[a-z0-9]{8}$/.test(raw.device) || (raw.clock !== "" && !isStamp(raw.clock))
      || typeof raw.epoch !== "string" || typeof raw.cursor !== "number"
      || !isMap(raw.stamps) || !isMap(raw.extra) || !isMap(raw.deleted) || !isMap(raw.seen) || !isMap(raw.pending)) return null
  var sync = copy(raw)
  sync.stamps = {}
  sync.extra = copy(raw.extra)
  sync.pending = copy(raw.pending)
  if (raw.records !== RECORD_VERSION) {
    sync.records = RECORD_VERSION
    sync.cursor = 0
  }
  var list = []
  for (var i = 0; i < tasks.length; i++) {
    var task = tasks[i]
    var id = task.id
    var stamps = raw.stamps[id]
    if (stamps === undefined) {
      stamps = firstStamps(task)
      sync.pending[id] = true
    } else if (isMap(stamps) && !sync.extra[id] && complete(task, stamps)) {
      // As it should be: nothing to add or to look at closer.
    } else if (!isMap(stamps) || !FIRST_FIELDS.every(function(f) { return isStamp(stamps[f]) })) {
      return null
    } else {
      stamps = copy(stamps)
      var fields = fieldsIn([stamps, itemFields(task), sync.extra[id] || {}])
      for (var n = 0; n < fields.length; n++) {
        var f = fields[n]
        if (stamps[f] === undefined && ITEM.test(f) && valueOf(task, f) !== null) {
          // An item added to the file by hand.
          stamps[f] = firstStamps(task)[f]
          sync.pending[id] = true
        } else if (stamps[f] === undefined) {
          stamps[f] = NEVER
          task = takeExtra(task, stamps, sync.extra, f)
          if (stamps[f] === NEVER && ITEM.test(f)) delete stamps[f]
        } else if (!isStamp(stamps[f])) {
          return null
        }
      }
    }
    list.push(task)
    sync.stamps[id] = stamps
  }
  return { tasks: list, sync: sync }
}

// Whether these are valid stamps for every field and item of the task, and for
// nothing this version does not know.
function complete(task, stamps) {
  var fields = 0
  // Most fields of a task have the same one.
  var valid = NEVER
  for (var f in stamps) {
    if (stamps[f] !== valid && !isStamp(stamps[f])) return false
    valid = stamps[f]
    if (IS_FIELD[f] === true) fields++
    else if (!ITEM.test(f)) return false
  }
  if (fields !== FIELDS.length) return false
  for (var id in task.checklist) if (stamps["item-" + id] === undefined) return false
  return true
}

// The task with the value an older version kept for field f, if any.
function takeExtra(task, stamps, extra, f) {
  if (!extra[task.id] || !has(extra[task.id], f)) return task
  var kept = extra[task.id][f]
  var rest = copy(extra[task.id])
  delete rest[f]
  if (Object.keys(rest).length > 0) extra[task.id] = rest
  else delete extra[task.id]
  var raw = copyTask(task)
  setValue(raw, f, kept[0])
  var next = Tasks.normalizeTask(raw)
  if (!next || !Tasks.readsBack(raw, next)) return task
  stamps[f] = kept[1]
  return next
}

// ---- changes made here ------------------------------------------------------

// The state after the tasks changed from before to after on this device.
function changed(before, after, sync, now) {
  if (before === after) return sync
  var clock = nextStamp(sync.clock, now, sync.device)
  // Nearly all tasks are the same, at both ends of the lists.
  var first = 0
  while (first < before.length && first < after.length && before[first] === after[first]) first++
  var same = 0
  while (same < before.length - first && same < after.length - first
    && before[before.length - 1 - same] === after[after.length - 1 - same]) same++
  var old = byId(before.slice(first, before.length - same))
  var left = byId(after.slice(first, after.length - same))
  var stamps = copy(sync.stamps)
  var pending = copy(sync.pending)
  var any = false
  after.slice(first, after.length - same).forEach(function(t) {
    var was = old[t.id]
    if (was === t) return
    var mine = was ? copy(stamps[t.id]) : {}
    var touched = false
    fieldsIn(was ? [itemFields(was), itemFields(t)] : [itemFields(t)]).forEach(function(f) {
      if (was && valueOf(was, f) === valueOf(t, f)) return
      mine[f] = was ? clock : newStamp(t, f, clock)
      touched = true
    })
    if (!touched) return
    stamps[t.id] = mine
    pending[t.id] = true
    any = true
  })
  var gone = Object.keys(old).filter(function(id) { return !left[id] })
  // The same maps while nothing is deleted.
  var deleted = gone.length > 0 ? copy(sync.deleted) : sync.deleted
  var extra = gone.length > 0 ? copy(sync.extra) : sync.extra
  gone.forEach(function(id) {
    deleted[id] = clock
    pending[id] = true
    delete stamps[id]
    delete extra[id]
    any = true
  })
  return any ? change(sync, { clock: clock, stamps: stamps, extra: extra, deleted: deleted, pending: pending }) : sync
}

// The stamp of a field of a new task.
function newStamp(task, f, clock) {
  return has(ADDED, f) && valueOf(task, f) === ADDED[f] ? NEVER : Tasks.isNext(task.id) ? NEXT : clock
}

// ---- records ----------------------------------------------------------------

function record(task, sync) {
  var fields = copy(sync.extra[task.id] || {})
  fieldsIn([sync.stamps[task.id]]).forEach(function(f) {
    var stamp = sync.stamps[task.id][f]
    if (stamp !== NEVER || !has(ADDED, f)) fields[f] = [valueOf(task, f), stamp]
  })
  return { v: task.kind === null ? 1 : 2, id: task.id, createdAt: task.createdAt, fields: fields }
}

function deletion(id, sync) {
  return { v: 1, id: id, deleted: sync.deleted[id] }
}

// The latest stamp in a record: which state of the task it is.
function revision(rec) {
  if (rec.deleted) return rec.deleted
  var latest = ""
  for (var f in rec.fields) latest = later(latest, rec.fields[f][1])
  return latest
}

// Whether a record from another device can be merged. One that a tasks file
// could not hold is left out, so it never makes the file unreadable.
function isRecord(rec) {
  if (!isMap(rec) || (rec.v !== 1 && rec.v !== 2) || !Tasks.isId(rec.id)) return false
  if (rec.deleted !== undefined) return isStamp(rec.deleted)
  if (!isMap(rec.fields)) return false
  for (var f in rec.fields) {
    var field = rec.fields[f]
    if (!Array.isArray(field) || field.length !== 2 || field[0] === undefined || !isStamp(field[1])) return false
  }
  if (!FIRST_FIELDS.every(function(f) { return has(rec.fields, f) })) return false
  var raw = taskOf(rec)
  if (raw.createdAt > MAX_TIME || raw.doneAt > MAX_TIME) return false
  var task = Tasks.normalizeTask(raw)
  return task !== null && Tasks.readsBack(raw, task)
}

function taskOf(rec) {
  var task = { id: rec.id, createdAt: rec.createdAt, checklist: {} }
  fieldsIn([rec.fields]).forEach(function(f) { setValue(task, f, fieldOf(rec, f)[0]) })
  return task
}

// [value, stamp]
function fieldOf(rec, f) {
  return has(rec.fields, f) ? rec.fields[f] : [untouched(f), NEVER]
}

// ---- the hub ----------------------------------------------------------------

// The state after the hub said which database it has. In a new one, nothing
// is seen and everything has to be sent.
function connected(sync, epoch) {
  if (sync.epoch === epoch) return sync
  var pending = {}
  for (var id in sync.stamps) pending[id] = true
  for (var gone in sync.deleted) pending[gone] = true
  return change(sync, { epoch: epoch, cursor: 0, seen: {}, pending: pending })
}

// The bytes of the longest record the hub takes, once encrypted: 200,000
// characters of base64.
var MAX_RECORD = 149000

function fits(record) {
  var text = JSON.stringify(record)
  if (text.length * 3 <= MAX_RECORD) return true
  var bytes = 0
  for (var i = 0; i < text.length; i++) {
    var c = text.charCodeAt(i)
    // Half an emoji has two of its four bytes.
    bytes += c < 0x80 ? 1 : c < 0x800 || (c >= 0xD800 && c <= 0xDFFF) ? 2 : 3
  }
  return bytes <= MAX_RECORD
}

// Up to limit records to send, in no particular order:
//   { id, base: the change of the hub this one builds on, revision, record }
// One that is too long waits until the task is shorter: the hub would refuse
// all that comes with it. Only checklists filled on several devices at once
// get there.
function outgoing(tasks, sync, limit) {
  var out = []
  var byId = {}
  tasks.forEach(function(t) { byId[t.id] = t })
  for (var id in sync.pending) {
    if (out.length >= limit) break
    var rec = byId[id] ? record(byId[id], sync) : sync.deleted[id] ? deletion(id, sync) : null
    if (rec && fits(rec)) out.push({ id: id, base: sync.seen[id] || 0, revision: revision(rec), record: rec })
  }
  return out
}

function pendingCount(sync) {
  return Object.keys(sync.pending).length
}

// The state after the hub took records: [{ id, seq, revision }]. A task
// changed again since then stays pending.
function sent(tasks, sync, acks) {
  var seen = copy(sync.seen)
  var pending = copy(sync.pending)
  var cursor = sync.cursor
  var byId = {}
  tasks.forEach(function(t) { byId[t.id] = t })
  acks.forEach(function(ack) {
    seen[ack.id] = ack.seq
    cursor = Math.max(cursor, ack.seq)
    var rec = byId[ack.id] ? record(byId[ack.id], sync) : sync.deleted[ack.id] ? deletion(ack.id, sync) : null
    if (!rec || revision(rec) === ack.revision) delete pending[ack.id]
  })
  return change(sync, { seen: seen, pending: pending, cursor: cursor })
}

// Merges changes from the hub: [{ seq, record }]. record is null when it
// could not be decrypted. Returns { tasks, sync, skipped }: tasks is the same
// list when nothing in it changed; skipped counts records left out.
//
// Each field keeps its latest change. A deleted task stays deleted. When
// another device finished a repeating task and sent no next one, because its
// version of To Do has none, it is added here. A deleted one was sent: the
// repetition ended. So it may have before sync was turned on, where nobody
// remembers what was deleted.
function merge(tasks, sync, changes) {
  var byId = {}
  tasks.forEach(function(t) { byId[t.id] = t })
  var next = change(sync, {
    stamps: copy(sync.stamps), extra: copy(sync.extra), deleted: copy(sync.deleted),
    seen: copy(sync.seen), pending: copy(sync.pending)
  })
  var replaced = {}
  var added = []
  var finished = {}
  var touched = false
  var skipped = 0

  changes.forEach(function(incoming) {
    next.cursor = Math.max(next.cursor, incoming.seq)
    var rec = incoming.record
    if (!isRecord(rec)) {
      skipped++
      return
    }
    var id = rec.id
    next.seen[id] = Math.max(next.seen[id] || 0, incoming.seq)
    next.clock = later(next.clock, revision(rec))

    if (rec.deleted) {
      if (next.deleted[id]) {
        next.deleted[id] = later(next.deleted[id], rec.deleted)
      } else {
        next.deleted[id] = rec.deleted
        if (byId[id]) touched = true
        delete byId[id]
        delete next.stamps[id]
        delete next.extra[id]
      }
      delete next.pending[id]
      return
    }
    if (next.deleted[id]) {
      next.pending[id] = true
      return
    }

    var mine = byId[id]
    if (!mine) {
      byId[id] = Tasks.normalizeTask(taskOf(rec))
      added.push(id)
      touched = true
      next.stamps[id] = {}
      fieldsIn([rec.fields]).forEach(function(f) { next.stamps[id][f] = fieldOf(rec, f)[1] })
      var others = unknownFields(rec.fields)
      if (Object.keys(others).length > 0) next.extra[id] = others
      delete next.pending[id]
      finished[id] = true
      return
    }

    // Whether this device has something the hub does not.
    var newer = false
    var task = copyTask(mine)
    var stamps = copy(next.stamps[id])
    var differs = false
    fieldsIn([stamps, rec.fields]).forEach(function(f) {
      var theirs = fieldOf(rec, f)
      var own = [valueOf(task, f), stamps[f] || NEVER]
      if (theirs[1] > own[1] || (theirs[1] === own[1] && outranks(theirs[0], own[0]))) {
        if (own[0] !== theirs[0]) differs = true
        setValue(task, f, theirs[0])
        stamps[f] = theirs[1]
      } else if (theirs[1] !== own[1] || theirs[0] !== own[0]) {
        newer = true
      }
    })
    var extra = copy(next.extra[id] || {})
    for (var e in extra) if (!has(rec.fields, e)) newer = true
    var unknown = unknownFields(rec.fields)
    for (var u in unknown) {
      var own = extra[u]
      if (!own || unknown[u][1] > own[1] || (unknown[u][1] === own[1] && outranks(unknown[u][0], own[0]))) extra[u] = unknown[u]
      else if (unknown[u][1] !== own[1] || outranks(own[0], unknown[u][0])) newer = true
    }
    if (rec.createdAt < task.createdAt) {
      task.createdAt = rec.createdAt
      differs = true
    } else if (rec.createdAt > task.createdAt) {
      newer = true
    }
    if (differs) {
      if (mine.doneAt === null && task.doneAt !== null) finished[id] = true
      byId[id] = task
      replaced[id] = true
      touched = true
    }
    next.stamps[id] = stamps
    if (Object.keys(extra).length > 0) next.extra[id] = extra
    if (newer) next.pending[id] = true
    else delete next.pending[id]
  })

  if (!touched) return { tasks: tasks, sync: next, skipped: skipped }
  for (var f in finished) {
    var done = byId[f]
    var follower = done && done.doneAt !== null && next.stamps[f].doneAt.substring(19) !== BEFORE_SYNC ? Tasks.nextTask(done, Tasks.nextId(done, null)) : null
    if (!follower || byId[follower.id] || next.deleted[follower.id]) continue
    byId[follower.id] = follower
    added.push(follower.id)
    next.stamps[follower.id] = {}
    fieldsIn([itemFields(follower)]).forEach(function(field) { next.stamps[follower.id][field] = newStamp(follower, field, NEXT) })
    next.clock = later(next.clock, NEXT)
    next.pending[follower.id] = true
  }
  var out = []
  added.forEach(function(id) { if (byId[id]) out.unshift(byId[id]) })
  tasks.forEach(function(t) { if (byId[t.id]) out.push(replaced[t.id] ? byId[t.id] : t) })
  return { tasks: out, sync: next, skipped: skipped }
}

function unknownFields(fields) {
  var out = {}
  for (var f in fields) if (FIELDS.indexOf(f) < 0 && !ITEM.test(f)) out[f] = fields[f]
  return out
}

// ---- the tasks file changed outside To Do -------------------------------------

// Takes over a tasks file that changed while To Do runs. A field edited by
// hand counts as changed now; older states, such as a restored backup, do not
// undo newer changes, and a task missing in the file stays.
// file: { tasks, sync } as read; sync is null for a file without sync state.
function adopt(tasks, sync, file, now) {
  var fileSync = file.sync || start(file.tasks, sync.device)
  var byId = {}
  tasks.forEach(function(t) { byId[t.id] = t })
  var changes = []
  var edits = {}
  file.tasks.forEach(function(t) {
    if (sync.deleted[t.id]) return
    var mine = byId[t.id]
    changes.push({ seq: 0, record: record(t, fileSync) })
    if (!mine) return
    fieldsIn([itemFields(t), itemFields(mine)]).forEach(function(f) {
      if (fileSync.stamps[t.id][f] !== sync.stamps[t.id][f] || valueOf(t, f) === valueOf(mine, f)) return
      edits[t.id] = edits[t.id] || {}
      edits[t.id][f] = valueOf(t, f)
    })
  })
  for (var id in fileSync.deleted) changes.push({ seq: 0, record: deletion(id, fileSync) })
  var merged = merge(tasks, sync, changes)
  // The hub may lack what came from the file.
  var pending = copy(sync.pending)
  for (var p in merged.sync.pending) pending[p] = true
  merged.tasks.forEach(function(t) { if (byId[t.id] !== t) pending[t.id] = true })
  for (var d in merged.sync.deleted) if (!sync.deleted[d]) pending[d] = true
  var state = change(merged.sync, { pending: pending })
  var edited = merged.tasks.map(function(t) {
    if (!edits[t.id]) return t
    var out = copyTask(t)
    for (var f in edits[t.id]) setValue(out, f, edits[t.id][f])
    return out
  })
  return { tasks: edited, sync: changed(merged.tasks, edited, state, now) }
}
