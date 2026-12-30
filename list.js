.pragma library
.import "tasks.js" as Tasks
.import "places.js" as Places

// The task list's keyboard and selection rules, without QML: which task a
// key acts on (the selected task, or the typed task while none is), what
// Esc, Enter, and the arrow keys do, where a new task goes, and what may be
// done with an area, a project, or a heading. TaskView.qml keeps the state,
// sends events, and applies the effects; the node tests in test/ load this
// file directly.
//
// Surfaces: "window" (the sidebar and all lists), "dropdown" (only Focus),
// "add" (quick add: only the typed task's field, no list).
//
// State (initial):
//   list            the list shown: one of Places.VIEWS, or the id of an area
//                   or a project
//   folded          the ids of the areas folded up in the sidebar
//   sidebarShown    in a narrow window, the sidebar is open over the list
//   selectedId      the selected task, project, or heading, "" when none
//   searching       a search field and what it finds are shown instead of the
//                   list and the typed task, which stays as it is
//   shortcutsShown  the keyboard shortcuts box is open
//   describing      the typed task's description field is open
//   newStart        the start date chosen for the typed task, "" for none;
//                   null while it goes by the list shown (typedTask)
//   newParent       likewise the area, project, or heading it goes into
//   newDue          its due date, "" for none
//   newRepeat       how often it repeats (tasks.js), "" for not
//   newStarred      whether the typed task is starred
//   pickerTarget    what the date picker sets: "" the typed task, else an id
//   pickerField     and what of it: "start", "due", or "repeat"
//   chooser         what the chooser is open for, or null:
//     { mode: "move", target, none }  another place for this id, "" the typed
//                                 task, for which none names having no place
//     { mode: "menu", target }    what to do with this area, project, or heading
//     { mode: "new" }             what to add besides a task
//     { mode: "name", target }    a new name for this id
//     { mode: "name", kind, parent }  the name of a new one of this kind
//   asking          { action, target, text, confirm } to answer first, or null
//
// step(state, event, ctx) returns { state, effects }, or null when the event
// does nothing (a key that is no shortcut then goes on to the field).
//
// ctx:
//   surface      as above
//   narrow       the window has no room for the sidebar next to the list
//   rows         the rows shown (shownRows)
//   query        the search field's text
//   typed        the title field's text
//   description  the typed task's description
//   taskOpen     a task opened from the list is shown instead of the list
//   store        TaskStore: tasks, today, and its changes
//
// Events: { type: ... }
//   key           name ("Escape", "Enter", "Up", "Down", "Ctrl+S", "Ctrl+D",
//                 "Ctrl+R", "Ctrl+F", "Ctrl+L", "Ctrl+K", "Ctrl+M", "Ctrl+N",
//                 "Ctrl+B", "Ctrl+Enter", "Alt+1" to "Alt+6", "Alt+Up",
//                 "Alt+Down", "Alt+Shift+Up", "Alt+Shift+Down", "Ctrl+?"),
//                 from: "title" (the title field, before it handles the key),
//                 "description" (the typed task's description, likewise),
//                 "search" (the search field, likewise), "notes" (the
//                 description of the project shown), or "other" (anything
//                 else, also what the title field passes on)
//   typed         the typed task's title or description, or the search, was
//                 typed in
//   search        the search button
//   reset         the drop-down opens: back to the list, without a search
//   describe      Tab in the title field
//   descriptionLeft  empty: whether the description left was empty
//   submit        add the typed task
//   starNew       the typed task's star button
//   list          list: a list in the sidebar or a header in the list
//   sidebar       the button for the sidebar in a narrow window
//   fold          id: the arrow of an area in the sidebar
//   shortcuts     the keyboard shortcuts button
//   open          id: a click on a row
//   drop          id, to: a row dragged to this place among the other rows
//   dropPlace     id, to: a project dragged among the areas and projects
//                 shown in the sidebar
//   pickDate      field: "start", "due", or "repeat", id: its button ("" the
//                 typed task's)
//   picked        date: the date picker's choice
//   choose        chooser: as in the state, a button for it
//   chosen        key: the choice, text: what was typed
//   chooserClosed nothing was chosen
//   act           action, id: as in the menu (choices)
//   answer        yes: whether to do what asking says
//   show          list, id: go to a task that a notice is about
//   back          back to the list, ready to type a task
//   taskClosed    the opened task closed (deleted elsewhere, or Back)
//
// Effects, which TaskView applies in this order:
//   hideTask      close the opened task, which saves it
//   focus         "new" (the typed task: its description while open, else
//                 the title field), "title", "description", "search",
//                 "notes", "shortcuts", or "question"
//   clearTyped    empty the typed task's title and description
//   clearSearch   empty the search field
//   scrollTop     show the top of the list
//   picker        { target, field, current }: open the date picker
//   chooser       open the chooser for the state's chooser
//   openTask      id: open this task
//   reveal        id: scroll to this row once the rows show it
//   notice        { text, list, id }: say this for a moment; list and id are
//                 for a "show" event, "" where there is nothing to show
//   close         nothing to go back from: the view asks to close
//   added         id: a task was added (last: quick add closes on it)

var TITLES = { inbox: "Inbox", focus: "Focus", upcoming: "Upcoming", anytime: "Anytime", someday: "Someday", done: "Done" }

function initial() {
  return {
    list: "focus",
    folded: [],
    sidebarShown: false,
    selectedId: "",
    searching: false,
    shortcutsShown: false,
    describing: false,
    newStart: null,
    newParent: null,
    newDue: "",
    newRepeat: "",
    newStarred: false,
    pickerTarget: "",
    pickerField: "due",
    chooser: null,
    asking: null
  }
}

// ---- what is shown --------------------------------------------------------------

function isView(list) {
  return Places.VIEWS.indexOf(list) >= 0
}

// The area or project with this id, or null.
function placeAt(tasks, id) {
  var t = Tasks.findTask(tasks, id)
  return t && (t.kind === "area" || t.kind === "project") ? t : null
}

// The list to show for the state's: Focus when its area or project is gone.
function shownList(list, tasks) {
  return isView(list) || placeAt(tasks, list) ? list : "focus"
}

function listTitle(list, tasks) {
  return isView(list) ? TITLES[list] : placeAt(tasks, list).text
}

// The rows of what is shown. shown: { surface, list, searching, query }.
//   { kind: "header", key, title, count } and, in Upcoming, day, in Anytime
//     place: the id of the area or project
//   { kind: "heading", key: its id, task, count }
//   { kind: "task", key: its id, task }, also for areas and projects
function shownRows(shown, tasks, today) {
  var sections
  if (shown.searching) {
    sections = Tasks.searchSections(tasks, today, shown.query)
    // The drop-down has no lists to go to.
    if (shown.surface !== "window") sections = onlyTasks(sections)
  } else {
    var list = shownList(shown.list, tasks)
    sections = Places.sections(tasks, list, today)
    var place = isView(list) ? null : placeAt(tasks, list)
    if (place && place.doneAt !== null) sections = sections.filter(function(s) { return s.tasks.length > 0 })
  }
  var out = []
  sections.forEach(function(s) {
    var heading = s.place ? Tasks.findTask(tasks, s.place) : null
    if (heading && heading.kind === "heading") {
      out.push({ kind: "heading", key: heading.id, task: heading, count: s.tasks.length })
    } else if (s.title !== "" || out.length > 0) {
      // The tasks of an area, after its projects.
      out.push({ kind: "header", key: "header " + s.key, title: s.title || "Tasks", count: s.tasks.length, day: s.day || "", place: s.place || "" })
    }
    s.tasks.forEach(function(t) { out.push({ kind: "task", key: t.id, task: t }) })
  })
  return out
}

function onlyTasks(sections) {
  return sections.map(function(s) {
    return { key: s.key, title: s.title, tasks: s.tasks.filter(function(t) { return t.kind === null }) }
  }).filter(function(s) { return s.tasks.length > 0 })
}

// The areas and projects the sidebar shows: [{ task, inArea, folded }]. A
// folded area hides its projects, but never the one that is shown.
function sidebarPlaces(tasks, folded, list) {
  var hidden = false
  return Places.places(tasks).map(function(p) {
    if (p.task.kind === "area") hidden = folded.indexOf(p.task.id) >= 0
    return { task: p.task, inArea: p.inArea, folded: hidden }
  }).filter(function(p) { return p.task.kind === "area" || !p.inArea || !p.folded || p.task.id === list })
}

// Which of the sidebar's lists is marked: a project that is done is in Done.
function markedList(list, tasks) {
  if (isView(list)) return list
  return placeAt(tasks, list).doneAt !== null ? "done" : list
}

// A place and what it is in, the outermost first.
function pathTo(tasks, id) {
  var ids = Places.byId(tasks)
  var path = []
  for (var t = Object.prototype.hasOwnProperty.call(ids, id) ? ids[id] : null; t; t = Places.parentOf(ids, t)) path.unshift(t)
  return path
}

// The name of a place with what it is in: "Garden › Spring › Seeds".
function pathOf(tasks, id) {
  return pathTo(tasks, id).map(function(t) { return t.text }).join(" › ")
}

// The same for a button: without the area of a project, and long names cut.
function placeLabel(tasks, id) {
  var path = pathTo(tasks, id)
  return path.filter(function(t) { return t.kind !== "area" || path.length === 1 }).map(function(t) {
    return t.text.length > 28 ? t.text.slice(0, 27).trim() + "…" : t.text
  }).join(" › ")
}

// The area or project to name next to a row, or "" where the list says it.
function placeNote(row, shown, tasks) {
  if (!shown.searching && (!isView(shown.list) || shown.list === "anytime")) return ""
  var place = Places.placeOf(Places.byId(tasks), row.task)
  return place ? place.text : ""
}

// ---- the typed task --------------------------------------------------------------

// The typed task's dates, star, and place, with what the list shown sets
// while nothing else is chosen: { start, due, repeat, starred, parent }.
function typedTask(state, surface, tasks, today) {
  var list = surface === "add" ? "inbox" : shownList(state.list, tasks)
  var place = isView(list) ? null : placeAt(tasks, list)
  var start = state.newStart
  if (start === null) {
    start = list === "focus" ? today : list === "upcoming" ? Tasks.addDays(today, 1) : list === "someday" ? Tasks.SOMEDAY : ""
    // As in tasks.js, a star or a due date and Someday exclude each other.
    if (start === Tasks.SOMEDAY && (state.newDue !== "" || state.newStarred)) start = ""
  }
  var parent = state.newParent
  if (parent === null) parent = place && place.doneAt === null ? place.id : ""
  else if (parent !== "" && !Tasks.findTask(tasks, parent)) parent = ""
  return { start: start, due: state.newDue, repeat: state.newRepeat, starred: state.newStarred, parent: parent }
}

// Where a task without a place is: its list, "Inbox" when it has no day and
// no star either.
function noPlace(task) {
  return task.start || task.due || task.starred ? "No list" : "Inbox"
}

// ---- order by hand ----------------------------------------------------------------

// How the rows can be ordered: "focus", "order", or "" for not at all.
function orderedBy(shown, tasks) {
  var list = shownList(shown.list, tasks)
  if (shown.searching) return ""
  if (list === "focus") return "focus"
  if (isView(list)) return list === "inbox" || list === "someday" ? "order" : ""
  return placeAt(tasks, list).doneAt === null ? "order" : ""
}

// Where the row with this id lands when it is put before the others' row at
// to: { to, before, after, parent }, to being the nearest place it may have.
// A project stays among the projects of its area. A task may go under every
// heading, which then is its parent; undefined keeps the one it has.
function slot(rows, id, to, list) {
  var from = rows.findIndex(function(r) { return r.key === id })
  var kind = rows[from].task.kind
  var others = rows.filter(function(r) { return r.key !== id })
  var alike = function(r) { return !!r && r.kind === "task" && r.task.kind === kind }
  var passes = function(r) { return alike(r) || (!!r && r.kind === "heading" && kind === null) }
  var low = from
  var high = from
  while (passes(others[low - 1])) low--
  while (passes(others[high])) high++
  to = Math.max(low, Math.min(to, high))
  var parent = isView(list) ? undefined : list
  for (var i = to - 1; i >= 0 && parent !== undefined; i--)
    if (others[i].kind === "heading") {
      parent = others[i].key
      break
    }
  return {
    to: to,
    before: alike(others[to - 1]) ? others[to - 1].key : null,
    after: alike(others[to]) ? others[to].key : null,
    parent: parent
  }
}

// The same for a project among the sidebar's areas and projects
// (sidebarPlaces, Places.places): below an area it is in that area.
function placeSlot(places, id, to) {
  var others = places.filter(function(p) { return p.task.id !== id })
  to = Math.max(0, Math.min(to, others.length))
  var project = function(p) { return p && p.task.kind === "project" ? p.task.id : null }
  var parent = null
  for (var i = to - 1; i >= 0 && parent === null; i--) if (others[i].task.kind === "area") parent = others[i].task.id
  return { to: to, before: project(others[to - 1]), after: project(others[to]), parent: parent }
}

// Where an area, project, or heading goes with Move up (-1) or Move down (1),
// or null at the end.
function placeStep(tasks, id, delta) {
  var t = Tasks.findTask(tasks, id)
  if (t.kind === "project") {
    var places = Places.places(tasks)
    var to = places.findIndex(function(p) { return p.task.id === id }) + delta
    return to < 0 || to >= places.length ? null : placeSlot(places, id, to)
  }
  var ids = Places.byId(tasks)
  var parent = Places.parentOf(ids, t)
  var all = Places.ofKind(tasks, t.kind).filter(function(o) { return Places.parentOf(ids, o) === parent })
  var next = all.indexOf(t) + delta
  if (next < 0 || next >= all.length) return null
  var others = all.filter(function(o) { return o !== t })
  return { before: others[next - 1] ? others[next - 1].id : null, after: others[next] ? others[next].id : null, parent: undefined }
}

// ---- the chooser --------------------------------------------------------------------

// What the chooser offers: [{ key, text, icon, depth, urgent }]. query: what
// was typed to find one; every word has to be in its name or in what it is in.
function choices(chooser, state, tasks, query) {
  if (!chooser || chooser.mode === "name") return []
  if (chooser.mode === "new") return newChoices(shownList(state.list, tasks), tasks)
  if (chooser.mode === "menu") return menu(chooser.target, state, tasks)
  var words = Tasks.searchWords(query)
  return moveChoices(chooser, tasks).filter(function(c) {
    var path = Tasks.fold(c.path)
    return words.every(function(w) { return path.indexOf(w) >= 0 })
  })
}

// The choice to mark first: the first whose own name has a typed word, not
// only what it is in.
function firstChoice(found, query) {
  var words = Tasks.searchWords(query)
  var own = found.findIndex(function(c) {
    var name = Tasks.fold(c.text)
    return words.some(function(w) { return name.indexOf(w) >= 0 })
  })
  return Math.max(0, own)
}

function moveChoices(chooser, tasks) {
  var t = chooser.target === "" ? null : Tasks.findTask(tasks, chooser.target)
  var places = Places.places(tasks)
  if (t && t.kind === "project") {
    return [{ key: "", text: "No area", icon: "none", depth: 0, path: "No area" }]
      .concat(places.filter(function(p) { return p.task.kind === "area" }).map(function(p) { return choice(p.task, 0, tasks) }))
  }
  var none = t ? noPlace(t) : chooser.none
  var ids = Places.byId(tasks)
  var headings = Places.ofKind(tasks, "heading")
  return places.reduce(function(out, p) {
    var depth = p.inArea ? 1 : 0
    return out.concat([choice(p.task, depth, tasks)],
      headings.filter(function(h) { return Places.parentOf(ids, h) === p.task }).map(function(h) { return choice(h, depth + 1, tasks) }))
  }, [{ key: "", text: none, icon: none === "Inbox" ? "inbox" : "none", depth: 0, path: none }])
}

function choice(t, depth, tasks) {
  return { key: t.id, text: t.text, icon: t.kind, depth: depth, path: pathOf(tasks, t.id) }
}

function newChoices(list, tasks) {
  var place = isView(list) ? null : placeAt(tasks, list)
  return [
    { key: "project", text: "New project", icon: "project", depth: 0 },
    { key: "area", text: "New area", icon: "area", depth: 0 }
  ].concat(place && place.kind === "project" && place.doneAt === null ? [{ key: "heading", text: "New heading", icon: "heading", depth: 0 }] : [])
}

// The actions for an area, project, or heading; act does them.
function menu(id, state, tasks) {
  var t = Tasks.findTask(tasks, id)
  if (!t || t.kind === null) return []
  var out = []
  var add = function(key, text, icon) { out.push({ key: key, text: text, icon: icon, depth: 0, urgent: key === "delete" }) }
  add("rename", "Rename", "rename")
  if (t.kind === "project" && t.doneAt === null) {
    add("heading", "New heading", "heading")
    add("notes", "Description", "notes")
    add("due", "Due date", "due")
    if (Places.ofKind(tasks, "area").length > 0) add("move", "Move to an area", "area")
  }
  if (t.kind === "area") {
    add("project", "New project", "project")
    if (Places.places(tasks).some(function(p) { return p.task.parent === id && p.inArea }))
      add("fold", state.folded.indexOf(id) >= 0 ? "Unfold" : "Fold up", "fold")
  }
  if (t.doneAt === null && placeStep(tasks, id, -1)) add("up", "Move up", "up")
  if (t.doneAt === null && placeStep(tasks, id, 1)) add("down", "Move down", "down")
  if (t.kind === "project") {
    if (t.doneAt === null) add("finish", "Finish", "finish")
    else add("reopen", "Open again", "reopen")
  }
  add("delete", "Delete", "delete")
  return out
}

// What the chooser says above its field: what the name is for.
function chooserTitle(chooser, tasks) {
  if (!chooser) return ""
  var target = chooser.target ? Tasks.findTask(tasks, chooser.target) : null
  if (chooser.mode === "move") return target ? "Move to" : "Add to"
  if (chooser.mode === "menu") return target ? target.text : ""
  if (chooser.mode === "new") return ""
  if (target) return "Rename " + target.kind
  var parent = chooser.parent ? Tasks.findTask(tasks, chooser.parent) : null
  return "New " + chooser.kind + (parent ? " in " + parent.text : "")
}

// ---- events ---------------------------------------------------------------------------

// The selected task, project, or heading while it is in the rows shown, else
// null. An opened task counts also when a change took it out of the list.
// Quick add shows no list, so nothing is selected there.
function selectedTask(state, ctx) {
  if (ctx.surface === "add" || state.selectedId === "") return null
  if (ctx.taskOpen) return Tasks.findTask(ctx.store.tasks, state.selectedId)
  for (var i = 0; i < ctx.rows.length; i++)
    if (ctx.rows[i].kind !== "header" && ctx.rows[i].key === state.selectedId) return ctx.rows[i].task
  return null
}

function step(state, event, ctx) {
  var state2 = {}
  for (var k in state) state2[k] = state[k]
  state2.list = shownList(state.list, ctx.store.tasks)
  var r = { state: state2, effects: {} }
  return handle(r, event, ctx) ? r : null
}

function handle(r, event, ctx) {
  var s = r.state
  switch (event.type) {
  case "key": return key(r, event, ctx)
  case "typed":
    s.selectedId = ""
    s.sidebarShown = false
    return true
  case "describe":
    s.describing = true
    r.effects.focus = "description"
    return true
  case "descriptionLeft":
    if (!event.empty) return false
    s.describing = false
    return true
  case "submit": return submit(r, ctx)
  case "starNew":
    starNew(s)
    return true
  case "list":
    setList(r, event.list, ctx)
    return true
  case "sidebar":
    toggleSidebar(r)
    return true
  case "fold":
    fold(s, event.id)
    return true
  case "search":
    toggleSearch(r, ctx)
    return true
  case "reset":
    endSearch(r)
    back(r)
    return true
  case "shortcuts":
    toggleShortcuts(r)
    return true
  case "open":
    open(r, event.id, ctx)
    return true
  case "drop": return drop(r, event.id, event.to, ctx)
  case "dropPlace":
    var place = placeSlot(sidebarPlaces(ctx.store.tasks, s.folded, s.list), event.id, event.to)
    return ctx.store.move(event.id, place.before, place.after, place.parent)
  case "pickDate":
    pickDate(r, event.field, event.id, ctx)
    return true
  case "picked": return picked(r, event.date, ctx)
  case "choose":
    choose(r, event.chooser, ctx)
    return true
  case "chosen": return chosen(r, event.key, event.text, ctx)
  case "chooserClosed":
    s.chooser = null
    return true
  case "act": return act(r, event.action, event.id, ctx)
  case "answer": return answer(r, event.yes, ctx)
  case "show":
    setList(r, event.list, ctx)
    s.selectedId = event.id
    r.effects.reveal = event.id
    return true
  case "back":
    back(r)
    return true
  case "taskClosed":
    r.effects.focus = s.searching ? "search" : "new"
    return true
  }
  return false
}

// Shortcuts that work anywhere in the view, also while typing a task.
function key(r, event, ctx) {
  var s = r.state
  var name = event.name
  var selected = selectedTask(s, ctx)
  if (name === "Escape") {
    if (s.asking) answer(r, false, ctx)
    else if (s.shortcutsShown || s.sidebarShown || ctx.taskOpen || event.from === "notes") back(r)
    else if (selected) s.selectedId = ""
    else if (s.searching) toggleSearch(r, ctx)
    else r.effects.close = true
    return true
  }
  // A question waits for its answer.
  if (s.asking) return true
  // While searching, there is no typed task to act on.
  var onTask = ["Ctrl+S", "Ctrl+D", "Ctrl+R", "Ctrl+F", "Ctrl+L"].indexOf(name) >= 0
  if (onTask && s.searching && !selected) return true
  // Areas, projects, and headings have no star and no start date.
  if (onTask && selected && selected.kind !== null
      && !(selected.kind === "project" && (name === "Ctrl+D" || name === "Ctrl+L"))) return true
  // An opened task stays open: it has the buttons for these.
  if (name === "Ctrl+S" || name === "Ctrl+D" || name === "Ctrl+R") {
    if (!ctx.taskOpen || !selected) back(r)
    pickDate(r, name === "Ctrl+S" ? "start" : name === "Ctrl+D" ? "due" : "repeat", selected ? selected.id : "", ctx)
    return true
  }
  if (name === "Ctrl+L") {
    if (selected && selected.doneAt !== null) return true
    if (!ctx.taskOpen || !selected) back(r)
    choose(r, { mode: "move", target: selected ? selected.id : "" }, ctx)
    return true
  }
  if (name === "Ctrl+F") {
    back(r)
    if (!selected) starNew(s)
    else if (ctx.store.toggleStar(selected.id)) changed(r, selected.id, ctx)
    return true
  }
  // In the typed task's description, Ctrl+Enter adds that task.
  if (name === "Ctrl+Enter" && selected && !s.shortcutsShown && event.from !== "description")
    return finish(r, selected, ctx)
  // Quick add is only the field: the rest needs the list.
  if (ctx.surface === "add") return false
  if (name === "Ctrl+K") {
    toggleSearch(r, ctx)
    return true
  }
  if (name === "Ctrl+?") {
    toggleShortcuts(r)
    return true
  }
  var digit = /^Alt\+([1-6])$/.exec(name)
  if (digit) {
    var list = Places.VIEWS[digit[1] - 1]
    if (ctx.surface !== "window" && list !== "focus") return false
    setList(r, list, ctx)
    return true
  }
  if (ctx.surface === "window" && windowKey(r, name, selected, ctx)) return true
  // In a description, the arrow keys stay with the text.
  var listKeys = !s.shortcutsShown && !ctx.taskOpen && event.from !== "description" && event.from !== "notes"
  if ((name === "Alt+Up" || name === "Alt+Down") && listKeys && selected) {
    moveRow(r, selected, name === "Alt+Down" ? 1 : -1, ctx)
    return true
  }
  if ((name === "Up" || name === "Down") && listKeys) {
    if (s.sidebarShown) goToNext(r, name === "Down" ? 1 : -1, ctx)
    else select(r, name === "Down" ? 1 : -1, selected, ctx)
    return true
  }
  if (name === "Enter" && s.sidebarShown) {
    back(r)
    return true
  }
  // Only the title field opens the selected task: after adding a typed
  // task, the field passes its Enter on.
  if (name === "Enter" && event.from === "title" && selected && !s.shortcutsShown && !ctx.taskOpen
      && ctx.typed.trim() === "") {
    open(r, selected.id, ctx)
    return true
  }
  // In a search, the first one found when none is selected.
  if (name === "Enter" && event.from === "search") {
    var id = selected ? selected.id : rowIds(ctx.rows)[0]
    if (id) open(r, id, ctx)
    return true
  }
  return false
}

// The keys for the sidebar, areas, and projects.
function windowKey(r, name, selected, ctx) {
  var s = r.state
  if (name === "Alt+Shift+Up" || name === "Alt+Shift+Down") {
    goToNext(r, name === "Alt+Shift+Down" ? 1 : -1, ctx)
    return true
  }
  if (name === "Ctrl+B") {
    if (ctx.narrow) toggleSidebar(r)
    return true
  }
  if (name === "Ctrl+N" || name === "Ctrl+M") {
    var target = selected && selected.kind !== null ? selected.id : isView(s.list) || s.searching ? "" : s.list
    back(r)
    choose(r, name === "Ctrl+N" || target === "" ? { mode: "new" } : { mode: "menu", target: target })
    return true
  }
  return false
}

// Back to the list, ready to type a task, or to the search.
function back(r) {
  r.state.shortcutsShown = false
  r.state.sidebarShown = false
  r.effects.hideTask = true
  r.effects.focus = r.state.searching ? "search" : "new"
}

// From an opened task or the shortcuts, back to the search instead of out of
// it.
function toggleSearch(r, ctx) {
  if (!r.state.searching) {
    r.state.searching = true
    r.state.selectedId = ""
    r.effects.scrollTop = true
  } else if (!ctx.taskOpen && !r.state.shortcutsShown) {
    endSearch(r)
  }
  back(r)
}

function endSearch(r) {
  if (!r.state.searching) return
  r.state.searching = false
  r.state.selectedId = ""
  r.effects.clearSearch = true
  r.effects.scrollTop = true
}

function setList(r, list, ctx) {
  endSearch(r)
  back(r)
  list = shownList(list, ctx.store.tasks)
  if (r.state.list === list) return
  r.state.list = list
  r.state.selectedId = ""
  r.effects.scrollTop = true
}

// The list above or below in the sidebar. The sidebar stays open.
function goToNext(r, delta, ctx) {
  var s = r.state
  var tasks = ctx.store.tasks
  var lists = Places.VIEWS.slice(0, -1).concat(sidebarPlaces(tasks, s.folded, s.list).map(function(p) { return p.task.id }), ["done"])
  var next = lists.indexOf(markedList(s.list, tasks)) + delta
  var shown = s.sidebarShown
  if (next >= 0 && next < lists.length) setList(r, lists[next], ctx)
  s.sidebarShown = shown
}

function toggleSidebar(r) {
  var shown = !r.state.sidebarShown
  back(r)
  r.state.sidebarShown = shown
}

function fold(s, id) {
  s.folded = s.folded.indexOf(id) >= 0 ? s.folded.filter(function(f) { return f !== id }) : s.folded.concat([id])
}

function toggleShortcuts(r) {
  if (r.state.shortcutsShown) {
    back(r)
  } else {
    r.state.shortcutsShown = true
    r.state.sidebarShown = false
    r.effects.focus = "shortcuts"
  }
}

// Opens a task in place of the list, goes to the list of an area or a
// project, and asks for the name of a heading.
function open(r, id, ctx) {
  var t = Tasks.findTask(ctx.store.tasks, id)
  if (!t) return
  if (t.kind === "area" || t.kind === "project") return setList(r, id, ctx)
  r.state.selectedId = id
  if (t.kind === "heading") choose(r, { mode: "name", target: id })
  else r.effects.openTask = id
}

// Finishes the selected task or project, or opens it again under Done. It
// leaves the list, so the one below it is selected next, or above it when it
// was last.
function finish(r, selected, ctx) {
  if (selected.kind === "project" && selected.doneAt === null) return act(r, "finish", selected.id, ctx)
  if (selected.kind === "area" || selected.kind === "heading") return false
  var next = neighbour(ctx.rows, selected.id)
  if (!ctx.store.setDone(selected.id, selected.doneAt === null)) return false
  back(r)
  selectNext(r, next)
  return true
}

function rowIds(rows) {
  return rows.filter(function(row) { return row.kind !== "header" }).map(function(row) { return row.key })
}

function neighbour(rows, id) {
  var ids = rowIds(rows)
  var index = ids.indexOf(id)
  return ids[index + 1] || ids[index - 1] || ""
}

function selectNext(r, id) {
  r.state.selectedId = id
  if (id !== "") r.effects.reveal = id
}

// Up and Down select the row below or above. Up from the first one goes back
// to the typed task.
function select(r, delta, selected, ctx) {
  var ids = rowIds(ctx.rows)
  var index = selected ? ids.indexOf(selected.id) + delta : (delta > 0 ? 0 : -1)
  if (index < 0) r.state.selectedId = ""
  else if (index < ids.length) selectNext(r, ids[index])
}

function moveRow(r, selected, delta, ctx) {
  if (selected.kind === "heading") {
    act(r, delta < 0 ? "up" : "down", selected.id, ctx)
    return
  }
  var from = ctx.rows.findIndex(function(row) { return row.key === selected.id })
  if (from >= 0) drop(r, selected.id, from + delta, ctx)
}

function shownBy(state, ctx) {
  return { surface: ctx.surface, list: state.list, searching: state.searching, query: ctx.query }
}

// Where a row dragged in the rows shown belongs in the rows there are now:
// below the same row, or the next one above that is still there.
function dropIndex(shown, now, key) {
  var rest = now.filter(function(k) { return k !== key })
  for (var i = shown.indexOf(key) - 1; i >= 0; i--) if (rest.indexOf(shown[i]) >= 0) return rest.indexOf(shown[i]) + 1
  return 0
}

function drop(r, id, to, ctx) {
  var by = orderedBy(shownBy(r.state, ctx), ctx.store.tasks)
  var from = ctx.rows.findIndex(function(row) { return row.key === id })
  if (by === "" || from < 0) return false
  var place = slot(ctx.rows, id, to, r.state.list)
  if (place.to === from) return false
  if (!(by === "focus" ? ctx.store.moveInFocus(id, place.to) : ctx.store.move(id, place.before, place.after, place.parent))) return false
  r.effects.reveal = id
  return true
}

// After a change to a task: keeps it in view, or, when it has left the list,
// says where it is now and selects the one that was next to it.
function changed(r, id, ctx) {
  var tasks = ctx.store.tasks
  var rows = shownRows(shownBy(r.state, ctx), tasks, ctx.store.today)
  if (rowIds(rows).indexOf(id) >= 0) {
    if (id === r.state.selectedId) r.effects.reveal = id
    return
  }
  r.effects.notice = whereabouts("Moved to ", id, ctx)
  if (id === r.state.selectedId && !ctx.taskOpen) selectNext(r, neighbour(ctx.rows, id))
}

// { text, list, id } about a task that is not in the list shown.
function whereabouts(verb, id, ctx) {
  var tasks = ctx.store.tasks
  var ids = Places.byId(tasks)
  var place = Places.placeOf(ids, ids[id])
  var list = place ? place.id : Places.viewOf(ids, ids[id], ctx.store.today)
  return { text: verb + listTitle(list, tasks), list: ctx.surface === "window" ? list : "", id: id }
}

// Where the state has what the picker sets for the typed task.
var NEW = { start: "newStart", due: "newDue", repeat: "newRepeat" }

// The date picker for a task, for the due date of a project, or for the typed
// task (id ""). A done one keeps its dates, so the picker does not open for it.
function pickDate(r, field, id, ctx) {
  r.state.shortcutsShown = false
  if (id === "") {
    r.state.pickerTarget = ""
    r.state.pickerField = field
    r.effects.picker = { target: "", field: field, current: typedTask(r.state, ctx.surface, ctx.store.tasks, ctx.store.today)[field] }
    return
  }
  var task = Tasks.findTask(ctx.store.tasks, id)
  if (!task || task.doneAt !== null) return
  r.state.pickerTarget = id
  r.state.pickerField = field
  r.effects.picker = { target: id, field: field, current: (field === "start" ? Tasks.startOf(task) : field === "due" ? task.due : Tasks.withoutDay(task.repeat)) || "" }
}

function picked(r, date, ctx) {
  var target = r.state.pickerTarget
  var field = r.state.pickerField
  if (target === "") {
    r.state[NEW[field]] = date
    if (field === "start" && date === Tasks.SOMEDAY) {
      r.state.newDue = ""
      r.state.newStarred = false
    } else if (field === "due" && date !== "") {
      leaveSomeday(r.state)
    }
    return true
  }
  var saved = field === "start" ? ctx.store.setStart(target, date) : field === "due" ? ctx.store.setDue(target, date) : ctx.store.setRepeat(target, date)
  var task = Tasks.findTask(ctx.store.tasks, target)
  if (saved && task && task.kind === null) changed(r, target, ctx)
  return true
}

// The typed task follows the same rules as tasks.js: a star or a due date
// brings it back from Someday.
function starNew(s) {
  s.newStarred = !s.newStarred
  if (s.newStarred) leaveSomeday(s)
}

function leaveSomeday(s) {
  if (s.newStart === Tasks.SOMEDAY) s.newStart = ""
}

function submit(r, ctx) {
  var s = r.state
  if (ctx.typed.trim() === "") return false
  var draft = typedTask(s, ctx.surface, ctx.store.tasks, ctx.store.today)
  draft.text = ctx.typed
  draft.description = ctx.description
  var id = ctx.store.add(draft)
  if (id === "") return false
  s.describing = false
  s.newStart = null
  s.newParent = null
  s.newDue = ""
  s.newRepeat = ""
  s.newStarred = false
  r.effects.focus = "title"
  r.effects.clearTyped = true
  if (ctx.surface !== "add") {
    var rows = shownRows(shownBy(s, ctx), ctx.store.tasks, ctx.store.today)
    if (rowIds(rows).indexOf(id) >= 0) r.effects.reveal = id
    else r.effects.notice = whereabouts("Added to ", id, ctx)
  }
  r.effects.added = id
  return true
}

// ---- areas, projects, and headings -------------------------------------------------------

function choose(r, chooser, ctx) {
  // What it says for no place depends on the typed task as it is shown.
  if (chooser.mode === "move" && chooser.target === "")
    chooser.none = noPlace(typedTask(r.state, ctx.surface, ctx.store.tasks, ctx.store.today))
  r.state.chooser = chooser
  r.state.shortcutsShown = false
  r.effects.chooser = true
}

function chosen(r, choice, text, ctx) {
  var s = r.state
  var chooser = s.chooser
  s.chooser = null
  if (!chooser) return false
  if (chooser.mode === "menu") return act(r, choice, chooser.target, ctx)
  if (chooser.mode === "new") {
    act(r, choice, s.list, ctx)
    return true
  }
  if (chooser.mode === "name") return named(r, chooser, text, ctx)
  if (chooser.target === "") {
    s.newParent = choice
    return true
  }
  if (!ctx.store.setParent(chooser.target, choice || null)) return false
  if (Tasks.findTask(ctx.store.tasks, chooser.target).kind === null) changed(r, chooser.target, ctx)
  return true
}

function named(r, chooser, text, ctx) {
  if (text.trim() === "") return false
  if (chooser.target) return ctx.store.edit(chooser.target, text, null)
  var id = ctx.store.add({ text: text, kind: chooser.kind, parent: chooser.parent })
  if (id === "") return false
  if (chooser.kind !== "heading") {
    setList(r, id, ctx)
  } else {
    if (r.state.list !== chooser.parent) setList(r, chooser.parent, ctx)
    selectNext(r, id)
  }
  return true
}

// One of the menu's actions on an area, project, or heading. id may also be
// the list shown, for a new project or heading in it.
function act(r, action, id, ctx) {
  var s = r.state
  var tasks = ctx.store.tasks
  var t = Tasks.findTask(tasks, id)
  if (action === "project" || action === "area" || action === "heading") {
    var area = t && action === "project" ? (t.kind === "area" ? t : Places.parentOf(Places.byId(tasks), t)) : null
    choose(r, { mode: "name", kind: action, parent: action === "heading" ? id : area ? area.id : "" })
    return true
  }
  if (!t) return false
  switch (action) {
  case "rename":
    choose(r, { mode: "name", target: id })
    return true
  case "move":
    choose(r, { mode: "move", target: id })
    return true
  case "notes":
    if (s.list !== id) setList(r, id, ctx)
    r.effects.focus = "notes"
    return true
  case "due":
    pickDate(r, "due", id, ctx)
    return true
  case "fold":
    fold(s, id)
    return true
  case "up":
  case "down":
    var place = placeStep(tasks, id, action === "up" ? -1 : 1)
    if (!place || !ctx.store.move(id, place.before, place.after, place.parent)) return false
    if (id === s.selectedId) r.effects.reveal = id
    return true
  case "reopen": return ctx.store.setDone(id, false)
  case "finish":
  case "delete":
    var question = questionFor(action, t, tasks)
    if (!question) return doNow(r, action, id, ctx)
    s.asking = { action: action, target: id, text: question, confirm: action === "finish" ? "Finish" : "Delete" }
    s.sidebarShown = false
    r.effects.focus = "question"
    return true
  }
  return false
}

// What to ask before finishing or deleting an area, project, or heading, or
// "" when nothing else is affected.
function questionFor(action, t, tasks) {
  var name = "“" + (t.text.length > 60 ? t.text.substring(0, 60).trim() + "…" : t.text) + "”"
  var count = function(n) { return n === 1 ? "1 task" : n + " tasks" }
  if (action === "finish") {
    var open = Places.openIn(tasks, t.id)
    return open === 0 ? "" : "Finish " + name + " with its " + (open === 1 ? "open task" : open + " open tasks") + "?"
  }
  var ids = Places.byId(tasks)
  var within = tasks.filter(function(o) { return Places.parentOf(ids, o) === t })
  if (within.length === 0) return ""
  if (t.kind === "area") return "Delete the area " + name + "? Its projects and tasks stay, without an area."
  if (t.kind === "heading") return "Delete the heading " + name + "? Its " + (within.length === 1 ? "task stays" : count(within.length) + " stay") + " in the project."
  var total = Places.progressOf(tasks, t.id).total
  return "Delete " + name + "? This also deletes its " + (total > 0 ? count(total) : "headings") + "."
}

function doNow(r, action, id, ctx) {
  var s = r.state
  var t = Tasks.findTask(ctx.store.tasks, id)
  var area = t ? Places.parentOf(Places.byId(ctx.store.tasks), t) : null
  var next = neighbour(ctx.rows, id)
  if (!(action === "finish" ? ctx.store.finishProject(id) : ctx.store.remove(id))) return false
  if (action === "delete" && s.list === id) setList(r, area ? area.id : "focus", ctx)
  else if (s.selectedId === id) selectNext(r, next)
  return true
}

function answer(r, yes, ctx) {
  var asked = r.state.asking
  r.state.asking = null
  back(r)
  if (asked && yes) doNow(r, asked.action, asked.target, ctx)
  return true
}
