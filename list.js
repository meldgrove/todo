.pragma library
.import "tasks.js" as Tasks

// The task list's keyboard and selection rules, without QML: which task a
// key acts on (the selected task, or the typed task while none is), what
// Esc, Enter, and the arrow keys do, and what adding a task does to the tab
// and the typed task. TaskView.qml keeps the state, sends events, and
// applies the effects; the node tests in test/ load this file directly.
//
// Surfaces: "window" (all tabs), "dropdown" (only Focus), "add" (quick add:
// only the typed task's field, no list).
//
// State (initial):
//   tab             "focus", "open" (To do), or "done"
//   selectedId      the selected task, "" when none
//   searching       a search field and what it finds are shown instead of the
//                   tab and the typed task, which stays as it is
//   shortcutsShown  the keyboard shortcuts box is open
//   describing      the typed task's description field is open
//   newStart        the typed task's start date, "" for none
//   newDue          its due date, "" for none
//   newRepeat       how often it repeats (tasks.js), "" for not
//   newStarred      whether the typed task is starred
//   pickerTarget    what the date picker sets: "" the typed task, else a task id
//   pickerField     and what of it: "start", "due", or "repeat"
//
// step(state, event, ctx) returns { state, effects }, or null when the event
// does nothing (a key that is no shortcut then goes on to the field).
//
// ctx:
//   surface      as above
//   rows         the rows of the tab shown, or found (Tasks.rows)
//   typed        the title field's text
//   description  the typed task's description
//   taskOpen     a task opened from the list is shown instead of the list
//   store        TaskStore: tasks, today, add, setDone, toggleStar, setStart,
//                setDue, setRepeat
//
// Events: { type: ... }
//   key           name ("Escape", "Enter", "Up", "Down", "Ctrl+S", "Ctrl+D",
//                 "Ctrl+R", "Ctrl+F", "Ctrl+K", "Ctrl+Enter", "Alt+1" to
//                 "Alt+3", "Ctrl+?"), from: "title" (the title field, before
//                 it handles the key), "description" (the typed task's
//                 description, likewise), "search" (the search field,
//                 likewise), or "other" (anything else, also what the title
//                 field passes on)
//   typed         the typed task's title or description, or the search, was
//                 typed in
//   search        the search button
//   reset         the drop-down opens: back to the list, without a search
//   describe      Tab in the title field
//   descriptionLeft  empty: whether the description left was empty
//   submit        add the typed task
//   starNew       the typed task's star button
//   tab           tab: a tab button
//   shortcuts     the keyboard shortcuts button
//   open          id: a click on a task's row
//   pickDate      field: "start", "due", or "repeat", id: its button ("" the
//                 typed task's)
//   picked        date: the date picker's choice
//   back          back to the list, ready to type a task
//   taskClosed    the opened task closed (deleted elsewhere, or Back)
//
// Effects, which TaskView applies in this order:
//   hideTask      close the opened task, which saves it
//   focus         "new" (the typed task: its description while open, else
//                 the title field), "title", "description", "search", or
//                 "shortcuts"
//   clearTyped    empty the typed task's title and description
//   clearSearch   empty the search field
//   scrollTop     show the top of the list
//   picker        { target, field, current }: open the date picker
//   openTask      id: open this task
//   reveal        id: scroll to this task once the rows show it
//   close         nothing to go back from: the view asks to close
//   added         id: a task was added (last: quick add closes on it)

function initial(surface) {
  return {
    tab: surface === "window" ? "open" : "focus",
    selectedId: "",
    searching: false,
    shortcutsShown: false,
    describing: false,
    newStart: "",
    newDue: "",
    newRepeat: "",
    newStarred: false,
    pickerTarget: "",
    pickerField: "due"
  }
}

// The selected task while it is in the rows shown, else null. Quick add
// shows no list, so nothing is selected there.
function selectedTask(state, ctx) {
  if (ctx.surface === "add" || state.selectedId === "") return null
  for (var i = 0; i < ctx.rows.length; i++)
    if (ctx.rows[i].kind === "task" && ctx.rows[i].key === state.selectedId) return ctx.rows[i].task
  return null
}

function step(state, event, ctx) {
  var state2 = {}
  for (var k in state) state2[k] = state[k]
  var r = { state: state2, effects: {} }
  return handle(r, event, ctx) ? r : null
}

function handle(r, event, ctx) {
  var s = r.state
  switch (event.type) {
  case "key": return key(r, event, ctx)
  case "typed":
    s.selectedId = ""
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
  case "tab":
    setTab(r, event.tab)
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
    open(r, event.id)
    return true
  case "pickDate":
    pickDate(r, event.field, event.id, ctx)
    return true
  case "picked": return picked(r, event.date, ctx)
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
    if (s.shortcutsShown || ctx.taskOpen) back(r)
    else if (selected) s.selectedId = ""
    else if (s.searching) toggleSearch(r, ctx)
    else r.effects.close = true
    return true
  }
  // While searching, there is no typed task to act on.
  if (s.searching && !selected && ["Ctrl+S", "Ctrl+D", "Ctrl+R", "Ctrl+F"].indexOf(name) >= 0) return true
  if (name === "Ctrl+S" || name === "Ctrl+D" || name === "Ctrl+R") {
    back(r)
    pickDate(r, name === "Ctrl+S" ? "start" : name === "Ctrl+D" ? "due" : "repeat", selected ? selected.id : "", ctx)
    return true
  }
  if (name === "Ctrl+F") {
    back(r)
    if (!selected) starNew(s)
    else if (ctx.store.toggleStar(selected.id)) r.effects.reveal = selected.id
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
  if (name === "Alt+1" || ((name === "Alt+2" || name === "Alt+3") && ctx.surface === "window")) {
    back(r)
    setTab(r, name === "Alt+1" ? "focus" : name === "Alt+2" ? "open" : "done")
    return true
  }
  // In the description, the arrow keys stay with the text.
  if ((name === "Up" || name === "Down") && !s.shortcutsShown && !ctx.taskOpen && event.from !== "description") {
    move(r, name === "Down" ? 1 : -1, selected, ctx)
    return true
  }
  // Only the title field opens the selected task: after adding a typed
  // task, the field passes its Enter on.
  if (name === "Enter" && event.from === "title" && selected && !s.shortcutsShown && !ctx.taskOpen
      && ctx.typed.trim() === "") {
    open(r, selected.id)
    return true
  }
  // In a search, the first one found when none is selected.
  if (name === "Enter" && event.from === "search") {
    var id = selected ? selected.id : taskIds(ctx.rows)[0]
    if (id) open(r, id)
    return true
  }
  return false
}

// Back to the list, ready to type a task, or to the search.
function back(r) {
  r.state.shortcutsShown = false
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

function setTab(r, tab) {
  if (r.state.searching) {
    endSearch(r)
    back(r)
  }
  if (r.state.tab === tab) return
  r.state.tab = tab
  r.state.selectedId = ""
  r.effects.scrollTop = true
}

function toggleShortcuts(r) {
  if (r.state.shortcutsShown) {
    back(r)
  } else {
    r.state.shortcutsShown = true
    r.effects.focus = "shortcuts"
  }
}

function open(r, id) {
  r.state.selectedId = id
  r.effects.openTask = id
}

// Finishes the selected task, or opens it again under Done. It leaves the
// list, so the one below it is selected next, or above it when it was last.
function finish(r, selected, ctx) {
  var ids = taskIds(ctx.rows)
  var index = ids.indexOf(selected.id)
  if (!ctx.store.setDone(selected.id, selected.doneAt === null)) return false
  back(r)
  r.state.selectedId = ids[index + 1] || ids[index - 1] || ""
  if (r.state.selectedId !== "") r.effects.reveal = r.state.selectedId
  return true
}

function taskIds(rows) {
  var ids = []
  for (var i = 0; i < rows.length; i++)
    if (rows[i].kind === "task") ids.push(rows[i].key)
  return ids
}

// Up and Down select the task below or above. Up from the first task goes
// back to the typed task.
function move(r, delta, selected, ctx) {
  var ids = taskIds(ctx.rows)
  var index = selected ? ids.indexOf(selected.id) + delta : (delta > 0 ? 0 : -1)
  if (index < 0) {
    r.state.selectedId = ""
  } else if (index < ids.length) {
    r.state.selectedId = ids[index]
    r.effects.reveal = ids[index]
  }
}

// Where the state has what the picker sets for the typed task.
var NEW = { start: "newStart", due: "newDue", repeat: "newRepeat" }

// The date picker for a task, or for the typed task (id ""). A done task
// keeps its dates, so the picker does not open for it.
function pickDate(r, field, id, ctx) {
  r.state.shortcutsShown = false
  if (id === "") {
    r.state.pickerTarget = ""
    r.state.pickerField = field
    r.effects.picker = { target: "", field: field, current: r.state[NEW[field]] }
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
  } else {
    if (field === "start") ctx.store.setStart(target, date)
    else if (field === "due") ctx.store.setDue(target, date)
    else ctx.store.setRepeat(target, date)
    // The task may move to another section; keep the selection in view.
    if (target === r.state.selectedId) r.effects.reveal = target
  }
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
  var id = ctx.store.add({ text: ctx.typed, description: ctx.description, start: s.newStart, due: s.newDue, repeat: s.newRepeat, starred: s.newStarred })
  if (id === "") return false
  s.describing = false
  s.newStart = ""
  s.newDue = ""
  s.newRepeat = ""
  s.newStarred = false
  r.effects.focus = "title"
  r.effects.clearTyped = true
  if (ctx.surface !== "add") {
    // Show the new task: in Focus when it belongs there, else in To do.
    // The drop-down shows only Focus, so it stays there.
    if (ctx.surface === "window"
        && !(s.tab === "focus" && Tasks.inFocus(Tasks.findTask(ctx.store.tasks, id), ctx.store.today)))
      setTab(r, "open")
    r.effects.reveal = id
  }
  r.effects.added = id
  return true
}
