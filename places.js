.pragma library
.import "tasks.js" as Tasks

// Where tasks are: areas, projects, and headings, the lists of the sidebar,
// the order made by hand, and planning. Like tasks.js, without QML; android/
// follows the same rules (Places.kt), checked against test/sync-vectors.json.
//
// An area holds projects and tasks. A project holds headings and tasks, may
// be in an area, and can be done. A heading is in a project and holds tasks.
// A parent that is gone or of the wrong kind counts as none, so what another
// device puts into a deleted project is never lost.
//
// Lists, by key:
//   "inbox"     no parent, no day, no star, not Someday: not sorted yet
//   "focus"     starred, overdue, due today, or started
//   "upcoming"  planned for a later day
//   "anytime"   in an area or project, without a day
//   "someday"   Someday
//   "done"      done tasks and projects
//   an id       everything open in this area or project

var VIEWS = ["inbox", "focus", "upcoming", "anytime", "someday", "done"]

// ---- order --------------------------------------------------------------------

var DIGITS = "0123456789abcdefghijklmnopqrstuvwxyz"

// The place of a task nobody has moved: by when it was made, so new ones come
// last. The "i" leaves room on both sides.
function timeKey(ms) {
  var text = Math.max(0, Math.floor(ms)).toString(36)
  while (text.length < 9) text = "0" + text
  return text + "i"
}

function orderKey(task) {
  return task.order || timeKey(task.createdAt)
}

// A text between a and b. a: "" for the start; b: null for the end.
function between(a, b) {
  if (b !== null && a >= b) b = null
  if (b !== null) {
    var same = 0
    while (same < b.length && (a.charAt(same) || "0") === b.charAt(same)) same++
    if (same > 0) return b.substring(0, same) + between(a.substring(same), b.substring(same))
  }
  var low = a ? DIGITS.indexOf(a.charAt(0)) : 0
  var high = b !== null ? DIGITS.indexOf(b.charAt(0)) : 36
  if (high - low > 1) return DIGITS.charAt(Math.floor((low + high) / 2))
  if (b !== null && b.length > 1) return b.charAt(0)
  return DIGITS.charAt(low) + between(a.substring(1), null)
}

function compare(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

function byOrder(a, b) {
  return compare(orderKey(a), orderKey(b)) || compare(a.id, b.id)
}

// The key for a place between two neighbours, either null at an end. At the
// end it is the time, so tasks made later still come after it.
function keyBetween(before, after, now) {
  var low = before ? orderKey(before) : ""
  if (after) return between(low, orderKey(after))
  return timeKey(now) > low ? timeKey(now) : between(low, null)
}

// ---- areas, projects, and headings ----------------------------------------------

function byId(tasks) {
  var out = {}
  for (var i = 0; i < tasks.length; i++) out[tasks[i].id] = tasks[i]
  return out
}

// The areas, projects, and headings by id: what parentOf and placeOf need.
// Made once for a list (Tasks.once): every row on the screen asks.
var lastContainers = {}

function containers(tasks) {
  return Tasks.once(lastContainers, tasks, "", function() { return byId(tasks.filter(function(t) { return t.kind !== null })) })
}

// What a task or container is in, or null.
function parentOf(ids, t) {
  var parent = t.parent !== null && Object.prototype.hasOwnProperty.call(ids, t.parent) ? ids[t.parent] : null
  if (!parent || parent.kind === null) return null
  if (t.kind === null) return parent
  return (t.kind === "project" && parent.kind === "area") || (t.kind === "heading" && parent.kind === "project") ? parent : null
}

// The area or project a task is in, past its heading, or null.
// ids: containers, or all tasks by id.
function placeOf(ids, t) {
  var parent = parentOf(ids, t)
  return parent && parent.kind === "heading" ? parentOf(ids, parent) : parent
}

function ofKind(tasks, kind) {
  return tasks.filter(function(t) { return t.kind === kind && t.doneAt === null }).sort(byOrder)
}

// The areas and open projects as the sidebar shows them: first the projects
// without an area, then each area with its projects.
//   [{ task, inArea: whether it is a project in an area }]
function places(tasks) {
  return Tasks.once(lastPlaces, tasks, "", function() { return makePlaces(tasks) })
}

var lastPlaces = {}

function makePlaces(tasks) {
  var ids = containers(tasks)
  var projects = ofKind(tasks, "project")
  var within = function(area) {
    return projects.filter(function(p) { return parentOf(ids, p) === area }).map(function(p) { return { task: p, inArea: area !== null } })
  }
  return ofKind(tasks, "area").reduce(function(out, area) { return out.concat([{ task: area, inArea: false }], within(area)) }, within(null))
}

// { done, total } of the tasks in a project.
function progressOf(tasks, id) {
  // What a day changes does not matter here: any day's will do.
  var all = lastSorted.tasks === tasks ? lastSorted.made : sorted(tasks, "")
  return all.progress[id] || { done: 0, total: 0 }
}

// Open tasks in a project, also under its headings.
function openIn(tasks, id) {
  var progress = progressOf(tasks, id)
  return progress.total - progress.done
}

// ---- lists ----------------------------------------------------------------------

// The list of VIEWS a task is in, or "" for areas, headings, and open projects.
function viewOf(ids, t, today) {
  if (t.doneAt !== null) return t.kind === null || t.kind === "project" ? "done" : ""
  if (t.kind !== null) return ""
  if (Tasks.inFocus(t, today)) return "focus"
  if (Tasks.startOf(t) === Tasks.SOMEDAY) return "someday"
  if (Tasks.plannedDay(t) !== null) return "upcoming"
  return placeOf(ids, t) ? "anytime" : "inbox"
}

// Every task put where it belongs, in one go: after a change the sidebar asks
// for all of it, and the list shown for its part.
//   views     the tasks in each of VIEWS
//   progress  { done, total } by the id of the area or project
function sorted(tasks, today) {
  return Tasks.once(lastSorted, tasks, today, function() {
    var ids = containers(tasks)
    var out = { views: { "": [] }, progress: Object.create(null) }
    VIEWS.forEach(function(v) { out.views[v] = [] })
    for (var i = 0; i < tasks.length; i++) {
      var t = tasks[i]
      out.views[viewOf(ids, t, today)].push(t)
      var place = t.kind === null && t.parent !== null ? placeOf(ids, t) : null
      if (!place) continue
      var progress = out.progress[place.id] || (out.progress[place.id] = { done: 0, total: 0 })
      progress.total++
      if (t.doneAt !== null) progress.done++
    }
    return out
  })
}

var lastSorted = {}

// How many tasks are in each of VIEWS and, by id, in each area and project.
function counts(tasks, today) {
  var all = sorted(tasks, today)
  var out = {}
  VIEWS.forEach(function(v) { out[v] = all.views[v].length })
  for (var id in all.progress) {
    var open = all.progress[id].total - all.progress[id].done
    if (open > 0) out[id] = open
  }
  return out
}

// Focus: what nobody has moved first, starred ones before the others by day,
// then the order made by hand.
function focusOrder(today) {
  var byDay = Tasks.inOrder(today)
  return function(a, b) {
    if (a.focusOrder === null || b.focusOrder === null) {
      if (a.focusOrder !== b.focusOrder) return a.focusOrder === null ? -1 : 1
      return a.starred === b.starred ? byDay(a, b) : a.starred ? -1 : 1
    }
    return compare(a.focusOrder, b.focusOrder) || compare(a.id, b.id)
  }
}

// The sections of a list: [{ key, title, tasks }], for a day in Upcoming also
// day, for a heading or a place also place: its id. title is "" where there is
// nothing to say. Only Upcoming and headings have empty sections.
function sections(tasks, view, today) {
  var ids = containers(tasks)
  var inView = function() { return sorted(tasks, today).views[view].slice() }
  var one = function(list) { return list.length > 0 ? [{ key: view, title: "", tasks: list }] : [] }
  if (view === "done") return Tasks.doneSections(tasks, today)
  if (view === "focus") return one(inView().sort(focusOrder(today)))
  if (view === "inbox" || view === "someday") return one(inView().sort(byOrder))
  if (view === "upcoming") return upcoming(inView(), today)
  if (view === "anytime") return anytime(ids, tasks, inView())
  var place = Object.prototype.hasOwnProperty.call(ids, view) ? ids[view] : null
  if (!place) return []
  var under = Object.create(null)
  tasks.forEach(function(t) {
    if (t.doneAt !== null || t.parent === null) return
    if (under[t.parent]) under[t.parent].push(t)
    else under[t.parent] = [t]
  })
  var within = function(parent, kind) {
    return (under[parent.id] || []).filter(function(t) { return t.kind === kind && parentOf(ids, t) === parent }).sort(byOrder)
  }
  if (place.kind === "area") {
    var projects = within(place, "project")
    return (projects.length > 0 ? [{ key: "projects", title: "Projects", tasks: projects }] : []).concat(one(within(place, null)))
  }
  return one(within(place, null)).concat(within(place, "heading").map(function(h) { return { key: h.id, title: h.text, tasks: within(h, null), place: h.id } }))
}

// The next seven days, also empty ones, then the months.
function upcoming(list, today) {
  list.sort(Tasks.inOrder(today))
  var out = []
  var days = {}
  for (var n = 1; n <= 7; n++) {
    var day = Tasks.addDays(today, n)
    days[day] = { key: day, title: n === 1 ? "Tomorrow" : Tasks.WEEKDAYS_LONG[Tasks.parseDateKey(day).getDay()], day: day, tasks: [] }
    out.push(days[day])
  }
  var last = Tasks.addDays(today, 7)
  list.forEach(function(t) {
    var planned = Tasks.plannedDay(t)
    if (planned <= last) {
      if (days[planned]) days[planned].tasks.push(t)
      return
    }
    var month = planned.substring(0, 7)
    if (out[out.length - 1].key !== month) {
      var title = Tasks.MONTHS_LONG[Number(month.substring(5)) - 1] + (month.substring(0, 4) === today.substring(0, 4) ? "" : " " + month.substring(0, 4))
      out.push({ key: month, title: title, tasks: [] })
    }
    out[out.length - 1].tasks.push(t)
  })
  return out
}

// By area and project, in the order of the sidebar, a project's headings one
// after the other. Tasks in a project that is done come last.
function anytime(ids, tasks, list) {
  var all = places(tasks).map(function(p) { return p.task }).concat(tasks.filter(function(t) { return t.kind === "project" && t.doneAt !== null }))
  // What is in each place without a heading, then heading by heading.
  var within = Object.create(null)
  var add = function(t) {
    var place = placeOf(ids, t).id
    if (within[place]) within[place].push(t)
    else within[place] = [t]
  }
  var under = Object.create(null)
  var headings = ofKind(tasks, "heading")
  headings.forEach(function(h) { under[h.id] = [] })
  list.sort(byOrder).forEach(function(t) {
    var heading = under[parentOf(ids, t).id]
    if (heading) heading.push(t)
    else add(t)
  })
  headings.forEach(function(h) { under[h.id].forEach(add) })
  return all.map(function(place) {
    return { key: place.id, title: place.text, tasks: within[place.id] || [], place: place.id }
  }).filter(function(s) { return s.tasks.length > 0 })
}

// ---- moving -----------------------------------------------------------------------

// Tasks made in the same moment have the same place. Nothing fits between them
// until first and those after it get places of their own.
function spread(tasks, first) {
  var same = orderKey(first)
  var next = tasks.map(orderKey).filter(function(key) { return key > same }).sort()[0] || null
  var keys = {}
  var low = same
  tasks.filter(function(t) { return orderKey(t) === same && t.id >= first.id }).sort(byOrder).forEach(function(t) { keys[t.id] = low = between(low, next) })
  return tasks.map(function(t) { return keys[t.id] ? Tasks.update([t], t.id, { order: keys[t.id] })[0] : t })
}

// Puts a task, project, area, or heading between two others, either null at an
// end, into parent (an id or null). undefined: it stays in its parent.
function move(tasks, id, before, after, now, parent) {
  var t = Tasks.findTask(tasks, id)
  if (!t || before === id || after === id) return tasks
  var low = before && Tasks.findTask(tasks, before)
  var high = after && Tasks.findTask(tasks, after)
  var apart = low && high && orderKey(low) === orderKey(high) ? spread(tasks, high) : tasks
  var key = keyBetween(low, after && Tasks.findTask(apart, after), now)
  if (!Tasks.isOrder(key)) return tasks
  return Tasks.update(apart, id, parent === undefined ? { order: key } : { order: key, parent: parent })
}

// Moves a task to a place in the Focus list, from 0. Tasks after it that
// nobody has moved yet get their places too: they stay after it.
function moveInFocus(tasks, id, index, today) {
  var section = sections(tasks, "focus", today)[0]
  var list = section ? section.tasks : []
  var from = list.findIndex(function(t) { return t.id === id })
  if (from < 0) return tasks
  var t = list.splice(from, 1)[0]
  var to = Math.max(0, Math.min(index, list.length))
  if (to === from) return tasks
  var low = to > 0 ? list[to - 1].focusOrder || "" : ""
  var next = null
  var keys = {}
  for (var i = list.length - 1; i >= to; i--) {
    if (list[i].focusOrder !== null) next = list[i].focusOrder
    else keys[list[i].id] = next = between(low, next)
  }
  keys[id] = between(low, next)
  for (var k in keys) if (!Tasks.isOrder(keys[k])) return tasks
  return tasks.map(function(o) { return keys[o.id] ? Tasks.update([o], o.id, { focusOrder: keys[o.id] })[0] : o })
}

// ---- rows let go at another place ---------------------------------------------------

// The areas and projects of the sidebar, as a list for the functions below.
var SIDEBAR = "sidebar"

// Whether a list is in an order made by hand.
function ordered(tasks, list) {
  if (VIEWS.indexOf(list) >= 0) return list === "inbox" || list === "focus" || list === "someday"
  var place = Tasks.findTask(tasks, list)
  return list === SIDEBAR || (!!place && (place.kind === "area" || place.kind === "project") && place.doneAt === null)
}

// Whether a row may change places with another one: a task also with a
// heading, a project also with an area. It is then in the one above it.
function mayPass(t, other) {
  return t.kind === other.kind || (t.kind === null && other.kind === "heading") || (t.kind === "project" && other.kind === "area")
}

// The rows a task, project, area, or heading can be moved among, itself too.
function rowsAround(tasks, list, t, today) {
  if (!ordered(tasks, list)) return []
  var rows = list === SIDEBAR ? places(tasks).map(function(p) { return p.task })
    : sections(tasks, list, today).reduce(function(out, s) { return out.concat(s.place ? [Tasks.findTask(tasks, s.place)] : [], s.tasks) }, [])
  return rows.filter(function(r) { return mayPass(t, r) })
}

// Puts a row where it was let go. shown: the ids of the rows as they were on
// the screen then, with this one in its new place; what is no id is ignored.
// The list may have changed since, also on another device: the row goes below
// the same row, or the next one above that is still there. When that is the
// one it is below already, it stays. folded: the ids of the areas folded up in
// the sidebar; below one is after the projects it hides.
function drop(tasks, list, shown, id, today, now, folded) {
  var t = Tasks.findTask(tasks, id)
  var rows = t ? rowsAround(tasks, list, t, today) : []
  var from = rows.indexOf(t)
  if (from < 0) return tasks
  var others = rows.filter(function(r) { return r !== t })
  var to = 0
  for (var i = shown.indexOf(id) - 1; i >= 0 && to === 0; i--) to = others.findIndex(function(r) { return r.id === shown[i] }) + 1
  var was = from
  while (was > 0 && shown.indexOf(others[was - 1].id) < 0) was--
  if (to === was) return tasks
  if (to > 0 && folded && folded.indexOf(others[to - 1].id) >= 0)
    while (to < others.length && others[to].kind === "project" && shown.indexOf(others[to].id) < 0) to++
  if (list === "focus") return moveInFocus(tasks, id, to, today)
  var alike = function(r) { return r && r.kind === t.kind ? r.id : null }
  var above = others.slice(0, to).filter(function(r) { return r.kind !== t.kind }).pop()
  var parent = above ? above.id : list === SIDEBAR ? null : VIEWS.indexOf(list) >= 0 ? undefined : list
  return move(tasks, id, alike(others[to - 1]), alike(others[to]), now, parent)
}

// The rows to drop it with for one step up (-1) or down (1), or null at the end.
function stepped(tasks, list, id, delta, today) {
  var t = Tasks.findTask(tasks, id)
  var shown = t ? rowsAround(tasks, list, t, today).map(function(r) { return r.id }) : []
  var from = shown.indexOf(id)
  if (from < 0 || from + delta < 0 || from + delta >= shown.length) return null
  shown.splice(from + delta, 0, shown.splice(from, 1)[0])
  return shown
}

// Puts a task into an area, a project, or a heading, after what is there, or
// with null into none. The same for a project and an area.
function setParent(tasks, id, parent, now) {
  var t = Tasks.findTask(tasks, id)
  if (!t || t.id === parent || t.parent === parent) return tasks
  return Tasks.update(tasks, id, { parent: parent, order: timeKey(now) })
}

// ---- planning -----------------------------------------------------------------------

// Plans a task for a day, SOMEDAY, or null for no day: it is then in the list
// of that day. So an earlier due date moves along, a star goes when the day is
// not today, and no day takes the due date too.
function plan(tasks, id, day, today) {
  var t = Tasks.findTask(tasks, id)
  if (!t || t.doneAt !== null || t.kind !== null) return tasks
  if (day === Tasks.SOMEDAY) return Tasks.setStart(tasks, id, day)
  var moves = Tasks.isDateKey(day)
  if (!moves && day !== null) return tasks
  var start = Tasks.notSomeday(t.start)
  var due = moves && t.due !== null ? (t.due < day ? day : t.due) : null
  // A due date on the day says enough.
  var next = moves && (start !== null || due !== day) ? day : null
  var schedule = t.due !== null && moves ? due !== t.due : next !== t.start || due !== t.due
  return Tasks.update(tasks, id, {
    start: next, due: due, starred: t.starred && moves && day <= today, focusOrder: null,
    repeat: schedule ? Tasks.withoutDay(t.repeat) : t.repeat
  })
}

// ---- done, deleted, and back ----------------------------------------------------------

// Finishes a project with the open tasks in it. They don't repeat any more:
// the next ones would be in a project that is done.
function finishProject(tasks, id, now) {
  var ids = containers(tasks)
  if (!ids[id] || ids[id].kind !== "project" || ids[id].doneAt !== null) return tasks
  return tasks.map(function(t) {
    var place = t.kind === null && t.doneAt === null ? placeOf(ids, t) : null
    return t.id === id || (place && place.id === id) ? Tasks.update([t], t.id, { doneAt: Math.floor(now), repeat: null })[0] : t
  })
}

// Deletes a task; a project with its headings and tasks; a heading or an area
// without what is in it: that moves up to the project, or out of the area.
function remove(tasks, id) {
  var ids = containers(tasks)
  var gone = Tasks.findTask(tasks, id)
  if (!gone) return tasks
  if (gone.kind === "project") {
    return tasks.filter(function(t) {
      if (t.id === id) return false
      var place = t.kind === null ? placeOf(ids, t) : t.kind === "heading" ? parentOf(ids, t) : null
      return !place || place.id !== id
    })
  }
  var up = gone.kind === "heading" ? gone.parent : null
  return tasks.filter(function(t) { return t.id !== id })
    .map(function(t) { return gone.kind !== null && t.parent === id ? Tasks.update([t], t.id, { parent: up })[0] : t })
}

// Deletes the done tasks and projects, and the headings of those projects.
function clearDone(tasks) {
  var ids = containers(tasks)
  return tasks.filter(function(t) {
    var project = t.kind === "heading" ? parentOf(ids, t) : null
    return t.doneAt === null && (!project || project.doneAt === null)
  })
}

// Takes back the change from before to after, where nothing was changed since.
// A deleted task stays deleted: other devices may know already.
function undo(tasks, before, after) {
  var was = byId(before)
  var became = byId(after)
  return tasks.filter(function(t) {
    // Added by the change, such as the next task of a repeating one.
    return !(became[t.id] && !was[t.id] && same(t, became[t.id]))
  }).map(function(t) {
    var old = was[t.id]
    var changed = became[t.id]
    if (!old || !changed || old === changed) return t
    var back = {}
    var any = false
    Tasks.TASK_FIELDS.forEach(function(f) {
      if (f === "checklist" ? Tasks.sameChecklist(old[f], changed[f]) || !Tasks.sameChecklist(t[f], changed[f]) : old[f] === changed[f] || t[f] !== changed[f]) return
      back[f] = old[f]
      any = true
    })
    return any ? Tasks.update([t], t.id, back)[0] : t
  })
}

function same(a, b) {
  return Tasks.TASK_FIELDS.every(function(f) { return f === "checklist" ? Tasks.sameChecklist(a[f], b[f]) : a[f] === b[f] })
}

// ---- typing ---------------------------------------------------------------------------

// A day at the end of a typed title: { text: the title without it, day }, or
// null. Only offered, never taken by itself: "Enjoy the sun" is not a date.
function dayAtEnd(text, today) {
  var words = Tasks.cleanText(text).split(" ")
  for (var n = Math.min(3, words.length - 1); n > 0; n--) {
    var end = words.slice(-n).join(" ")
    if (n === 1 && !/^[^\d]{3,}|\d\D/.test(end)) continue
    var day = Tasks.parseStart(end, today)
    var rest = words.slice(0, -n).join(" ").replace(/ (on|by|until|am|bis|zum)$/i, "")
    if (day !== null && rest) return { text: rest, day: day }
  }
  return null
}
