.pragma library

// Task logic without QML dependencies: storage format, operations, sorting,
// and date helpers. The node tests in test/ load this file directly.
//
// Stored file (version 5):
//   { "version": 5, "tasks": [ { "id", "text", "description", "start", "due", "starred", "createdAt", "doneAt", ... } ],
//     "sync": the state of sync (sync.js), once it has been turned on }
// text is one line. description is Markdown over any number of lines, ""
// when there is none. start and due are local calendar days "YYYY-MM-DD" or
// null; createdAt and doneAt are epoch milliseconds, doneAt null while the
// task is open. Versions 1 to 4 are the same with fewer fields; they are read
// and saved as version 5, which older versions refuse instead of dropping
// what they do not know. For the same reason, a file with a field this
// version does not know is refused.
//
// Areas, projects, and headings are in the same list, told apart by kind:
// "area", "project", or "heading"; null for a task. parent is the id of the
// one it is in, or null. order and focusOrder are its place in a list and in
// Focus, null until somebody moves it. places.js has the rules for these.

var FORMAT_VERSION = 5
var TASK_FIELDS = ["id", "text", "description", "checklist", "start", "due", "repeat", "starred", "createdAt", "doneAt", "kind", "parent", "order", "focusOrder"]
var KINDS = ["area", "project", "heading"]
// Letters and digits that compare as text. Never ends in 0: nothing would fit
// before it.
var ORDER = /^[0-9a-z]{0,199}[1-9a-z]$/
var ID = /^[A-Za-z0-9_-]{1,64}$/
// A start date without a day: not now, but not forgotten.
var SOMEDAY = "someday"
var MAX_TEXT_LENGTH = 1000
var MAX_DESCRIPTION_LENGTH = 10000
// With these, a task stays well below what the hub takes (MAX_BLOB there).
var MAX_ITEM_LENGTH = 200
var MAX_ITEMS = 100
// Items that sync knows of one task, with the removed ones.
var MAX_KNOWN_ITEMS = 400
var MAX_TASKS = 10000
// Sync joins the lists of several devices, so a file may hold more than can
// be added on one.
var MAX_STORED_TASKS = 50000

var WEEKDAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"]
var WEEKDAYS_LONG = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"]
var MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"]
var MONTHS_LONG = ["January", "February", "March", "April", "May", "June", "July",
  "August", "September", "October", "November", "December"]

function pad2(n) {
  return n < 10 ? "0" + n : String(n)
}

// ---- dates ------------------------------------------------------------------

function dateKey(date) {
  return date.getFullYear() + "-" + pad2(date.getMonth() + 1) + "-" + pad2(date.getDate())
}

function isStart(value) {
  return value === SOMEDAY || isDateKey(value)
}

function isDateKey(value) {
  if (typeof value !== "string") return false
  if (knownDays[value] === true) return true
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  var d = parseDateKey(value)
  if (d === null || dateKey(d) !== value) return false
  knownDays[value] = true
  return true
}

// The days seen so far: many tasks have the same.
var knownDays = Object.create(null)

// Local midnight of a "YYYY-MM-DD" key, or null.
function parseDateKey(key) {
  if (typeof key !== "string") return null
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(key)
  if (!m) return null
  var d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]))
  return isNaN(d.getTime()) ? null : d
}

function addDays(key, days) {
  var d = parseDateKey(key)
  if (!d) return null
  d.setDate(d.getDate() + days)
  return dateKey(d)
}

// Same day n months later, clamped to the month's last day (31 Jan -> 28 Feb).
function addMonths(key, months) {
  var d = parseDateKey(key)
  if (!d) return null
  var target = new Date(d.getFullYear(), d.getMonth() + months, 1)
  var lastDay = new Date(target.getFullYear(), target.getMonth() + 1, 0).getDate()
  target.setDate(Math.min(d.getDate(), lastDay))
  return dateKey(target)
}

// Whole calendar days from a to b (b - a), immune to daylight saving shifts.
function daysBetween(a, b) {
  var da = parseDateKey(a)
  var db = parseDateKey(b)
  if (!da || !db) return 0
  var ua = Date.UTC(da.getFullYear(), da.getMonth(), da.getDate())
  var ub = Date.UTC(db.getFullYear(), db.getMonth(), db.getDate())
  return Math.round((ub - ua) / 86400000)
}

// The next given weekday (0 = Sunday) strictly after today.
function nextWeekday(today, weekday) {
  var d = parseDateKey(today)
  if (!d) return null
  var delta = (weekday - d.getDay() + 7) % 7
  return addDays(today, delta === 0 ? 7 : delta)
}

// A word means a name when it is the start of it: "fri" and "Freitag", "jan"
// and "Januar". Sunday is first, so "so" is Sonntag, not Sonnabend.
var WEEKDAY_NAMES = [["sunday", "sonntag"], ["monday", "montag"], ["tuesday", "dienstag"], ["wednesday", "mittwoch"],
  ["thursday", "donnerstag"], ["friday", "freitag"], ["saturday", "samstag", "sonnabend"]]
var MONTH_NAMES = [["january", "januar"], ["february", "februar"], ["march", "märz", "maerz", "mrz"], ["april"], ["may", "mai"],
  ["june", "juni"], ["july", "juli"], ["august"], ["september"], ["october", "oktober"], ["november"], ["december", "dezember"]]
var DAY_NAMES = [["today", "heute"], ["tomorrow", "morgen"], ["übermorgen", "uebermorgen"]]

// The number of the names word starts, or -1.
function named(names, word, least) {
  if (word.length < least) return -1
  for (var i = 0; i < names.length; i++)
    if (names[i].some(function(name) { return name.indexOf(word) === 0 })) return i
  return -1
}

// The day a typed date means, in English or German, or null: "tomorrow",
// "fri", "next week", "in 3 days", "2w", "15 jan", "jan 15 2028", "15.1.",
// "15th", or "2028-01-15". Without a year or month, it is the next such day,
// which may be today; a weekday is always after today.
function parseDate(text, today) {
  var t = text.toLowerCase().replace(/[\s,]+/g, " ").trim()
  var m = /^(\d{4})-(\d{1,2})-(\d{1,2})$/.exec(t)
  if (m) return dayOf(Number(m[1]), Number(m[2]), Number(m[3]))
  m = /^(\d{1,2})\. ?(\d{1,2})(?:\.? ?(\d{4}|\d{2}))?\.?$/.exec(t)
  if (m) return nextDay(Number(m[1]), Number(m[2]), m[3], today)
  m = /^(\d{1,2})(?:\.|st|nd|rd|th)? ?([a-zä]+)\.?(?: (\d{4}|\d{2}))?$/.exec(t)
  var month = m ? named(MONTH_NAMES, m[2], 3) : -1
  if (month >= 0) return nextDay(Number(m[1]), month + 1, m[3], today)
  m = /^([a-zä]+)\.? (\d{1,2})(?:\.|st|nd|rd|th)?(?: (\d{4}))?$/.exec(t)
  month = m ? named(MONTH_NAMES, m[1], 3) : -1
  if (month >= 0) return nextDay(Number(m[2]), month + 1, m[3], today)
  m = /^(\d{1,2})(?:\.|st|nd|rd|th)$/.exec(t)
  if (m) return nextDayOfMonth(Number(m[1]), today)
  m = /^(?:in )?(\d{1,3}|an?|one|ein(?:e[mnr]?)?) ?(?:(d|days?|t|tage?n?)|(w|wks?|weeks?|wochen?)|(m|mon|months?|monate?n?)|(y|years?|j|jahre?n?))$/.exec(t)
  if (m) {
    var n = /^\d/.test(m[1]) ? Number(m[1]) : 1
    return m[2] ? addDays(today, n) : m[3] ? addDays(today, 7 * n) : addMonths(today, m[4] ? n : 12 * n)
  }
  t = t.replace(/^(next|nächste[nrs]?|naechste[nrs]?|kommende[nrs]?) /, "")
  if (t === "week" || t === "woche") return addDays(today, 7)
  if (t === "month" || t === "monat") return addMonths(today, 1)
  var days = named(DAY_NAMES, t, 3)
  if (days >= 0) return addDays(today, days)
  var weekday = named(WEEKDAY_NAMES, t.replace(/\.$/, ""), 2)
  return weekday < 0 ? null : nextWeekday(today, weekday)
}

function dayOf(year, month, day) {
  var key = year + "-" + pad2(month) + "-" + pad2(day)
  return isDateKey(key) ? key : null
}

// year: as typed, two digits mean 20xx. Without one, the next such day.
function nextDay(day, month, year, today) {
  if (year) return dayOf(Number(year) + (year.length === 2 ? 2000 : 0), month, day)
  var first = Number(today.substring(0, 4))
  // 29 February is up to eight years away.
  for (var y = first; y <= first + 8; y++) {
    var key = dayOf(y, month, day)
    if (key && key >= today) return key
  }
  return null
}

function nextDayOfMonth(day, today) {
  for (var i = 0; i < 3; i++) {
    var key = dayOf.apply(null, addMonths(today.substring(0, 8) + "01", i).split("-").slice(0, 2).map(Number).concat([day]))
    if (key && key >= today) return key
  }
  return null
}

function shortDate(key, today) {
  var d = parseDateKey(key)
  if (!d) return ""
  var label = d.getDate() + " " + MONTHS[d.getMonth()]
  var t = parseDateKey(today)
  if (!t || t.getFullYear() !== d.getFullYear()) label += " " + d.getFullYear()
  return label
}

// Label and state of a due date relative to today.
// state: "overdue" | "today" | "soon" (within 6 days) | "later"
function dueInfo(due, today) {
  if (!isDateKey(due)) return { label: "", state: "" }
  var diff = daysBetween(today, due)
  if (diff < 0) {
    return { label: diff === -1 ? "Yesterday" : shortDate(due, today), state: "overdue" }
  }
  if (diff === 0) return { label: "Today", state: "today" }
  if (diff === 1) return { label: "Tomorrow", state: "soon" }
  if (diff < 7) return { label: WEEKDAYS[parseDateKey(due).getDay()], state: "soon" }
  return { label: shortDate(due, today), state: "later" }
}

function dayHeading(key, today) {
  var diff = daysBetween(today, key)
  if (diff === 0) return "Today"
  if (diff === -1) return "Yesterday"
  var d = parseDateKey(key)
  return WEEKDAYS[d.getDay()] + ", " + shortDate(key, today)
}

function monthTitle(year, month) {
  return MONTHS_LONG[month] + " " + year
}

// 42 calendar cells (6 weeks) for a month view.
// firstDayOfWeek: 0 = Sunday ... 6 = Saturday (Qt.locale().firstDayOfWeek uses
// 7 for Sunday; pass value % 7).
function monthGrid(year, month, firstDayOfWeek) {
  var first = new Date(year, month, 1)
  var offset = (first.getDay() - firstDayOfWeek + 7) % 7
  var start = new Date(year, month, 1 - offset)
  var cells = []
  for (var i = 0; i < 42; i++) {
    var d = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i)
    cells.push({ key: dateKey(d), day: d.getDate(), inMonth: d.getMonth() === month })
  }
  return cells
}

function weekdayHeaders(firstDayOfWeek) {
  var out = []
  for (var i = 0; i < 7; i++) out.push(WEEKDAYS[(firstDayOfWeek + i) % 7].substring(0, 2))
  return out
}

// The day or "someday" a typed start date means, or null.
function parseStart(text, today) {
  return named([["someday", "irgendwann"]], text.trim().toLowerCase(), 4) === 0 ? SOMEDAY : parseDate(text, today)
}

// "from Fri" while a start date is ahead, "since 3 Jan" after it, "" for none.
function startLabel(start, today) {
  if (start === SOMEDAY) return "Someday"
  var info = dueInfo(start, today)
  if (info.label === "") return ""
  // Today, Tomorrow, Yesterday; weekdays and months keep their capital.
  var label = /day$|^Tomorrow$/.test(info.label) ? info.label.toLowerCase() : info.label
  return (info.state === "overdue" ? "since " : "from ") + label
}

// ---- repeating ----------------------------------------------------------------

// How often a task repeats, as text: "2w" every 2 weeks, "2w+" 2 weeks after
// it was done, "1m@31" every month on the 31st, though its date is on an
// earlier day because this month is shorter. d, w, m, y: days to years.
var REPEAT = /^([1-9]\d{0,2})([dwmy])(\+|@(?:29|30|31))?$/
var UNITS = { d: "day", w: "week", m: "month", y: "year" }

function isRepeat(value) {
  return typeof value === "string" && REPEAT.test(value) && !/[dw]@/.test(value)
}

// Without the day of the month: a new date sets its own.
function withoutDay(repeat) {
  return repeat === null ? null : repeat.replace(/@.*/, "")
}

// "every week", "every 2 weeks", "2 weeks after done", "" for none.
function repeatLabel(repeat) {
  var m = REPEAT.exec(repeat || "")
  if (!m) return ""
  var often = m[1] === "1" ? UNITS[m[2]] : m[1] + " " + UNITS[m[2]] + "s"
  return m[3] === "+" ? (m[1] === "1" ? "1 " : "") + often + " after done" : "every " + often
}

// What a typed repeat means, in English or German: "2 weeks", "every month",
// "täglich", "3 days after done", "2w+". "" for "never", null for
// anything else.
function parseRepeat(text) {
  var t = text.toLowerCase().replace(/\s+/g, " ").trim()
  if (/^(never|no|none|nie|nein)$/.test(t)) return ""
  var after = / ?\+$| (after|nach) .+$/
  var end = after.test(t) ? "+" : ""
  t = t.replace(after, "").replace(/^(every|each|alle|jede[nrs]?) /, "")
  var words = [/^(daily|täglich|taeglich)$/, /^(weekly|wöchentlich|woechentlich)$/, /^(monthly|monatlich)$/, /^(yearly|annually|jährlich|jaehrlich)$/]
  for (var i = 0; i < words.length; i++) if (words[i].test(t)) return "1" + "dwmy".charAt(i) + end
  var m = /^(?:(\d{1,3}) ?)?(?:(d|days?|t|tage?n?)|(w|wks?|weeks?|wochen?)|(m|mon|months?|monate?n?)|(y|years?|j|jahre?n?))$/.exec(t)
  var repeat = m ? Number(m[1] || 1) + (m[2] ? "d" : m[3] ? "w" : m[4] ? "m" : "y") + end : ""
  return isRepeat(repeat) ? repeat : null
}

// The day n months after key, on this day of the month or its last. null
// after the year 9999.
function monthsLater(key, n, day) {
  var first = addMonths(key.substring(0, 8) + "01", n)
  if (!isDateKey(first)) return null
  var last = new Date(Number(first.substring(0, 4)), Number(first.substring(5, 7)), 0).getDate()
  return first.substring(0, 8) + pad2(Math.min(day, last))
}

// The first day after today on the schedule that has a turn on base.
function nextTurn(base, n, unit, day, today) {
  if (unit === "d" || unit === "w") {
    var days = unit === "w" ? 7 * n : n
    return addDays(base, days * Math.max(1, Math.floor(daysBetween(base, today) / days) + 1))
  }
  var months = unit === "y" ? 12 * n : n
  var past = 12 * (Number(today.substring(0, 4)) - Number(base.substring(0, 4))) + Number(today.substring(5, 7)) - Number(base.substring(5, 7))
  var turn = Math.max(1, Math.floor(past / months))
  while (monthsLater(base, months * turn, day) <= today) turn++
  return monthsLater(base, months * turn, day)
}

// The task that follows a repeating one when it is done, or null. It depends
// only on that task, so every device makes the same one. The due date moves,
// or the start date of a task without one; both keep their distance. A task
// without dates starts again on the next turn. The star stays behind: it is
// for now. The checklist starts over.
function nextTask(task, id) {
  var m = REPEAT.exec(task.repeat || "")
  if (!m || task.doneAt === null || id.length > 64) return null
  var today = dateKey(new Date(task.doneAt))
  var start = notSomeday(task.start)
  var base = task.due || start || today
  var n = Number(m[1])
  var day = m[3] && m[3] !== "+" ? Number(m[3].substring(1)) : Number(base.substring(8))
  var date = m[3] !== "+" ? nextTurn(base, n, m[2], day, today)
    : m[2] === "d" || m[2] === "w" ? addDays(today, m[2] === "w" ? 7 * n : n)
    : addMonths(today, m[2] === "y" ? 12 * n : n)
  var early = task.due && start ? addDays(date, -daysBetween(start, task.due)) : null
  if (!isDateKey(date) || (early !== null && !isDateKey(early))) return null
  var short = m[3] !== "+" && (m[2] === "m" || m[2] === "y") && Number(date.substring(8)) !== day
  return {
    id: id,
    text: task.text,
    description: task.description,
    checklist: unticked(task.checklist),
    start: task.due ? early : date,
    due: task.due ? date : null,
    repeat: m[3] === "+" ? task.repeat : m[1] + m[2] + (short ? "@" + day : ""),
    starred: false,
    createdAt: task.doneAt,
    doneAt: null,
    kind: null,
    parent: task.parent,
    order: task.order,
    focusOrder: null
  }
}

// The id of the task after this one: "t1", "t1-r2", "t1-r3". A deleted one is
// skipped, since it would be deleted again.
// deleted: ids that sync has seen deleted, as keys.
function nextId(task, deleted) {
  var m = /^(.*)-r(\d+)$/.exec(task.id)
  var root = m ? m[1] : task.id
  var n = m ? Number(m[2]) + 1 : 2
  while (deleted && Object.prototype.hasOwnProperty.call(deleted, root + "-r" + n)) n++
  return root + "-r" + n
}

// Whether a new task with this id follows a repeating one.
function isNext(id) {
  return /-r\d+$/.test(id)
}

// ---- checklist ----------------------------------------------------------------

// A task's checklist is a map { id: item }. An item is one text, so that sync
// can treat each like a field: "-" or "x" when done, its place (a number;
// items with the same go by id), a space, and what it says: "x2048 Buy milk".
var ITEM = /^([x-])([1-9]\d{0,14}) ([\s\S]+)$/
var ITEM_ID = /^[a-z0-9]{1,16}$/
var ITEM_GAP = 1024

function isItem(value) {
  var m = typeof value === "string" ? ITEM.exec(value) : null
  return m !== null && cleanText(m[3], MAX_ITEM_LENGTH) === m[3]
}

function item(done, order, text) {
  return (done ? "x" : "-") + order + " " + text
}

// The items in their order: [{ id, done, order, text }].
function itemsOf(task) {
  return Object.keys(task.checklist).map(function(id) {
    var m = ITEM.exec(task.checklist[id])
    return { id: id, done: m[1] === "x", order: Number(m[2]), text: m[3] }
  }).sort(function(a, b) { return a.order - b.order || (a.id < b.id ? -1 : 1) })
}

// "2/5", or "" without a checklist.
function progress(task) {
  var items = itemsOf(task)
  return items.length > 0 ? items.filter(function(i) { return i.done }).length + "/" + items.length : ""
}

function sameChecklist(a, b) {
  var ids = Object.keys(a)
  return ids.length === Object.keys(b).length && ids.every(function(id) { return a[id] === b[id] })
}

function unticked(checklist) {
  var out = {}
  for (var id in checklist) out[id] = "-" + checklist[id].substring(1)
  return out
}

// change(copy of the checklist) changes it. The same list when nothing did.
function changeChecklist(tasks, id, change) {
  var task = findTask(tasks, id)
  if (!task) return tasks
  var checklist = {}
  for (var i in task.checklist) checklist[i] = task.checklist[i]
  change(checklist, itemsOf(task))
  return sameChecklist(task.checklist, checklist) ? tasks : update(tasks, id, { checklist: checklist })
}

// Adds each line of the text as an item at the end, without the marks of a
// Markdown list. removed: ids of removed items that sync still knows. Past
// MAX_KNOWN_ITEMS, those are used again, from a random one on: two devices
// then hardly ever take the same.
function addItems(tasks, id, text, now, random, removed) {
  return changeChecklist(tasks, id, function(checklist, items) {
    var order = items.length > 0 ? items[items.length - 1].order : 0
    var known = items.length + (removed ? removed.length : 0)
    text.split(/[\r\n]+/).forEach(function(line, n) {
      var m = /^\s*(?:[-*+]\s+)?(?:\[([ xX])\]\s+)?([\s\S]*)$/.exec(line)
      var says = cleanText(m[2], MAX_ITEM_LENGTH)
      if (!says || items.length >= MAX_ITEMS) return
      var next = known < MAX_KNOWN_ITEMS || !removed.length ? newId(now, random).substring(1) + n.toString(36)
        : removed[(Math.floor(random * removed.length) + n) % removed.length]
      if (checklist[next] !== undefined) return
      order += ITEM_GAP
      known++
      items.push(next)
      checklist[next] = item(/x/i.test(m[1] || ""), order, says)
    })
  })
}

// An emptied item is removed.
function editItem(tasks, id, itemId, text) {
  var says = cleanText(text, MAX_ITEM_LENGTH)
  return changeChecklist(tasks, id, function(checklist) {
    var m = ITEM.exec(checklist[itemId] || "")
    if (m && says) checklist[itemId] = item(m[1] === "x", m[2], says)
    else delete checklist[itemId]
  })
}

function tickItem(tasks, id, itemId, done) {
  return changeChecklist(tasks, id, function(checklist) {
    if (checklist[itemId]) checklist[itemId] = (done ? "x" : "-") + checklist[itemId].substring(1)
  })
}

function removeItem(tasks, id, itemId) {
  return editItem(tasks, id, itemId, "")
}

// Moves an item to this place in the list, from 0. Only its own place
// changes, unless there is no number left between its neighbours.
function moveItem(tasks, id, itemId, index) {
  return changeChecklist(tasks, id, function(checklist, items) {
    var from = items.findIndex(function(i) { return i.id === itemId })
    if (from < 0) return
    var moved = items.splice(from, 1)[0]
    var to = Math.max(0, Math.min(index, items.length))
    if (to === from) return
    var before = to > 0 ? items[to - 1].order : 0
    var place = to < items.length ? Math.floor((before + items[to].order) / 2) : before + ITEM_GAP
    items.splice(to, 0, moved)
    if (place > before) checklist[itemId] = item(moved.done, place, moved.text)
    else items.forEach(function(i, n) { checklist[i.id] = item(i.done, (n + 1) * ITEM_GAP, i.text) })
  })
}

// ---- storage ----------------------------------------------------------------

// At most max characters of trimmed text, without half an emoji at the cut or
// whitespace before it, so cutting a cut text changes nothing.
function cut(text, max) {
  if (text.length <= max) return text
  var end = max
  var last = text.charCodeAt(end - 1)
  if (last >= 0xD800 && last <= 0xDBFF) end--
  return text.substring(0, end).replace(/\s+$/, "")
}

// Cleaning clean text changes nothing, so a saved title or description
// always reads back.
function cleanText(value, max) {
  if (typeof value !== "string") return ""
  return cut(value.replace(/[\r\n\t]+/g, " ").trim(), max || MAX_TEXT_LENGTH)
}

// Line endings become "\n" and the ends are trimmed.
function cleanDescription(value) {
  if (typeof value !== "string") return ""
  return cut(value.replace(/\r\n?/g, "\n").trim(), MAX_DESCRIPTION_LENGTH)
}

function finiteOrNull(value) {
  return typeof value === "number" && isFinite(value) && value > 0 ? Math.floor(value) : null
}

// A clean task from untrusted input, or null when it cannot be one.
function normalizeTask(raw) {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null
  var text = cleanText(raw.text)
  if (!text) return null
  var id = isId(raw.id) ? raw.id : null
  if (!id) return null
  return {
    id: id,
    text: text,
    description: cleanDescription(raw.description),
    checklist: cleanChecklist(raw.checklist),
    start: isStart(raw.start) ? raw.start : null,
    due: isDateKey(raw.due) ? raw.due : null,
    repeat: isRepeat(raw.repeat) ? raw.repeat : null,
    starred: raw.starred === true,
    createdAt: finiteOrNull(raw.createdAt) || 0,
    doneAt: finiteOrNull(raw.doneAt),
    kind: KINDS.indexOf(raw.kind) >= 0 ? raw.kind : null,
    parent: isId(raw.parent) ? raw.parent : null,
    order: isOrder(raw.order) ? raw.order : null,
    focusOrder: isOrder(raw.focusOrder) ? raw.focusOrder : null
  }
}

function isId(value) {
  return typeof value === "string" && ID.test(value)
}

function isOrder(value) {
  return typeof value === "string" && ORDER.test(value)
}

function cleanChecklist(raw) {
  var out = {}
  if (raw && typeof raw === "object" && !Array.isArray(raw))
    for (var id in raw) if (ITEM_ID.test(id) && isItem(raw[id])) out[id] = raw[id]
  return out
}

// { ok, tasks, sync, error }. sync is the stored state of sync, not checked
// yet (sync.js, readState), or null for a file without it. An empty file is an
// empty list. Anything this version cannot read safely is an error, so the
// caller never overwrites it.
function parseStore(text) {
  if (typeof text !== "string" || text.trim() === "") return { ok: true, tasks: [], sync: null, error: "" }
  var data
  try {
    data = JSON.parse(text)
  } catch (e) {
    return { ok: false, tasks: [], error: "not valid JSON" }
  }
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    return { ok: false, tasks: [], error: "unexpected content" }
  }
  if ([1, 2, 3, 4, 5].indexOf(data.version) < 0) {
    // Errors are reported, so they never quote the file beyond a number.
    var version = typeof data.version === "number" ? " " + data.version : ""
    return { ok: false, tasks: [], error: "unsupported format version" + version }
  }
  if (!Array.isArray(data.tasks)) return { ok: false, tasks: [], error: "tasks is not a list" }
  if (data.tasks.length > MAX_STORED_TASKS) return { ok: false, tasks: [], error: "more than " + MAX_STORED_TASKS + " tasks" }
  if (data.version === 3 && !data.sync) return { ok: false, tasks: [], error: "no sync state" }
  // Saving writes back only what was read, so a task that does not read back
  // exactly would be lost or changed: refuse the whole file instead.
  var known = {}
  TASK_FIELDS.forEach(function(f) { known[f] = true })
  var tasks = []
  var seen = {}
  for (var i = 0; i < data.tasks.length; i++) {
    var raw = data.tasks[i]
    var task = normalizeTask(raw)
    if (task && data.version >= 4)
      for (var f in raw) if (known[f] !== true) return { ok: false, tasks: [], error: "made by a newer version of To Do" }
    if (!task || seen[task.id] || !readsBack(raw, task)) {
      return { ok: false, tasks: [], error: "task " + (i + 1) + " is not valid" }
    }
    seen[task.id] = true
    tasks.push(task)
  }
  return { ok: true, tasks: tasks, sync: data.version >= 3 && data.sync || null, error: "" }
}

// Whether a stored task is exactly what normalizeTask made of it.
// All but the id, text, and createdAt may be left out.
function readsBack(raw, task) {
  return raw.text === task.text
    && (raw.description === undefined ? "" : raw.description) === task.description
    && (raw.checklist === undefined || (!!raw.checklist && typeof raw.checklist === "object" && !Array.isArray(raw.checklist)
      && sameChecklist(raw.checklist, task.checklist)))
    && (raw.start === undefined ? null : raw.start) === task.start
    && (raw.due === undefined ? null : raw.due) === task.due
    && (raw.repeat === undefined ? null : raw.repeat) === task.repeat
    && (raw.starred === undefined ? false : raw.starred) === task.starred
    && raw.createdAt === task.createdAt
    && ["doneAt", "kind", "parent", "order", "focusOrder"].every(function(f) { return (raw[f] === undefined ? null : raw[f]) === task[f] })
}

// sync: the state of sync, or null while it has never been turned on.
//
// The text is what JSON.stringify(file, null, 2) makes. But a save follows
// every change, which leaves nearly all tasks, stamps, and maps of the state the
// same objects: their texts are kept from the last time, and all are joined
// only once.
function serialize(tasks, sync) {
  var out = ["{\n  \"version\": " + FORMAT_VERSION + ",\n  \"tasks\": "]
  addTexts(out, "[]", "  ", written.tasks, tasks.map(function(t) { return t.id }), tasks)
  if (sync) {
    var stamps = ["\"stamps\": "]
    var ids = Object.keys(sync.stamps)
    addTexts(stamps, "{}", "    ", written.stamps, ids, ids.map(function(id) { return sync.stamps[id] }))
    out.push(",\n  \"sync\": ")
    var keys = Object.keys(sync).filter(function(key) { return sync[key] !== undefined })
    addTexts(out, "{}", "  ", written.sync, keys, keys.map(function(key) { return sync[key] }), { stamps: stamps })
  }
  out.push("\n}\n")
  return out.join("")
}

// The texts of the last save: { size, texts: { key: { of: the value, text } } }.
var written = { tasks: { size: 0, texts: null }, stamps: { size: 0, texts: null }, sync: { size: 0, texts: null } }

// Adds the texts of a list ("[]") or a map ("{}"), which begins after indent.
// Each is made only when the value is not the one from the last time.
// made: the texts of some keys, made already.
function addTexts(out, brackets, indent, kept, keys, values, made) {
  // Now and then without what is gone.
  if (kept.texts === null || kept.size > 2 * keys.length + 100) {
    kept.texts = Object.create(null)
    kept.size = 0
  }
  if (keys.length === 0) {
    out.push(brackets)
    return
  }
  var texts = kept.texts
  var line = "\n" + indent + "  "
  out.push(brackets.charAt(0))
  for (var i = 0; i < keys.length; i++) {
    var key = keys[i]
    if (made && made.hasOwnProperty(key)) {
      out.push((i > 0 ? "," : "") + line)
      made[key].forEach(function(text) { out.push(text) })
      continue
    }
    var last = texts[key]
    if (last === undefined || last.of !== values[i]) {
      if (last === undefined) kept.size++
      // With the comma and the new line before it.
      last = texts[key] = { of: values[i], text: "," + line + (brackets === "{}" ? JSON.stringify(key) + ": " : "") + JSON.stringify(values[i], null, 2).replace(/\n/g, line) }
    }
    out.push(i > 0 ? last.text : last.text.substring(1))
  }
  out.push("\n" + indent + brackets.charAt(1))
}

// ---- operations (each returns a new list) -----------------------------------

function newId(now, random) {
  return "t" + Math.floor(now).toString(36) + Math.floor(random * 1679616).toString(36)
}

// draft: the new task's text and, if set, description, start, due, repeat,
// starred, kind, and parent.
function addTask(tasks, draft, now, random) {
  var due = isDateKey(draft.due) ? draft.due : null
  var starred = draft.starred === true
  var clean = cleanText(draft.text)
  if (!clean || tasks.length >= MAX_TASKS) return tasks
  var id = newId(now, random)
  while (tasks.some(function(t) { return t.id === id })) id += "x"
  return [{
    id: id,
    text: clean,
    description: cleanDescription(draft.description),
    checklist: {},
    start: isStart(draft.start) && !(draft.start === SOMEDAY && (due || starred)) ? draft.start : null,
    due: due,
    repeat: isRepeat(draft.repeat) ? draft.repeat : null,
    starred: starred,
    createdAt: Math.floor(now),
    doneAt: null,
    kind: KINDS.indexOf(draft.kind) >= 0 ? draft.kind : null,
    parent: isId(draft.parent) ? draft.parent : null,
    order: null,
    focusOrder: null
  }].concat(tasks)
}

function findTask(tasks, id) {
  for (var i = 0; i < tasks.length; i++) if (tasks[i].id === id) return tasks[i]
  return null
}

function update(tasks, id, change) {
  return tasks.map(function(t) {
    if (t.id !== id) return t
    return Object.assign({}, t, change)
  })
}

// Finishing a repeating task adds the next one, and opening it again takes
// that one away unless it was changed since. deleted: as for nextId.
function setDone(tasks, id, done, now, deleted) {
  var task = findTask(tasks, id)
  if (!task || (task.doneAt !== null) === done) return tasks
  var after = update(tasks, id, { doneAt: done ? Math.floor(now) : null })
  var next = nextTask(done ? findTask(after, id) : task, nextId(task, deleted))
  if (!next) return after
  var there = findTask(tasks, next.id)
  if (done) return there ? after : [next].concat(after)
  // Finished on two devices, createdAt is from the one that was first.
  var same = function(f) { return f === "createdAt" || (f === "checklist" ? sameChecklist(there[f], next[f]) : there[f] === next[f]) }
  return there && TASK_FIELDS.every(same) ? removeTask(after, next.id) : after
}

// A done task keeps its star and dates: the same list. A star or a due date
// brings a task back from Someday, and Someday takes both away.
function toggleStar(tasks, id) {
  var task = findTask(tasks, id)
  if (!task || task.doneAt !== null) return tasks
  return update(tasks, id, task.starred ? { starred: false } : { starred: true, start: notSomeday(task.start) })
}

// A new title and description. An empty title keeps the old one. The same
// list when nothing changes.
function editTask(tasks, id, text, description) {
  var task = findTask(tasks, id)
  if (!task) return tasks
  var change = {}
  var title = cleanText(text)
  if (title && title !== task.text) change.text = title
  var notes = cleanDescription(description)
  if (notes !== task.description) change.description = notes
  return Object.keys(change).length > 0 ? update(tasks, id, change) : tasks
}

// A new day takes a task's place in Focus away: it may come back much later.
function setDue(tasks, id, due) {
  var task = findTask(tasks, id)
  if (!task || task.doneAt !== null) return tasks
  return update(tasks, id, isDateKey(due) ? { due: due, start: notSomeday(task.start), repeat: withoutDay(task.repeat), focusOrder: null }
    : { due: null, repeat: withoutDay(task.repeat), focusOrder: null })
}

function setStart(tasks, id, start) {
  var task = findTask(tasks, id)
  if (!task || task.doneAt !== null) return tasks
  if (start === SOMEDAY) return update(tasks, id, { start: SOMEDAY, due: null, repeat: withoutDay(task.repeat), starred: false, focusOrder: null })
  return update(tasks, id, { start: isDateKey(start) ? start : null, repeat: task.due === null ? withoutDay(task.repeat) : task.repeat, focusOrder: null })
}

function setRepeat(tasks, id, repeat) {
  var task = findTask(tasks, id)
  return task && task.doneAt === null ? update(tasks, id, { repeat: isRepeat(repeat) ? repeat : null }) : tasks
}

function notSomeday(start) {
  return start === SOMEDAY ? null : start
}

function removeTask(tasks, id) {
  return tasks.filter(function(t) { return t.id !== id })
}

// ---- views ------------------------------------------------------------------

// What the start date says: a day, SOMEDAY, or null. When one device chose
// Someday and another a star or a due date at the same time, those count.
function startOf(task) {
  return task.due !== null || task.starred ? notSomeday(task.start) : task.start
}

// Whether a task still waits for its start date.
function startsLater(task, today) {
  return isDateKey(task.start) && task.start > today
}

// The day a task comes up: when it starts or is due, whichever is first.
function plannedDay(task) {
  var start = notSomeday(task.start)
  return start !== null && (task.due === null || start < task.due) ? start : task.due
}

// By the day a task comes up, all that have by today alike, then by due date.
function inOrder(today) {
  var byDay = function(a, b) { return a === b ? 0 : a === null ? 1 : b === null ? -1 : a < b ? -1 : 1 }
  var next = function(t) {
    var day = plannedDay(t)
    return day !== null && day < today ? today : day
  }
  return function(a, b) {
    // The id last, so every device shows the same order.
    return byDay(next(a), next(b)) || byDay(a.due, b.due) || a.createdAt - b.createdAt || byDay(a.id, b.id)
  }
}

// The result of make for this list and day, made once while they stay the
// same: tasks lists never change, a change makes a new one. Nobody may change
// what comes back. last: one of these per use, to start with {}.
function once(last, tasks, today, make) {
  if (last.tasks !== tasks || last.today !== today) {
    last.made = make()
    last.tasks = tasks
    last.today = today
  }
  return last.made
}

// Open tasks in sections: Starred first (the priority list), then the rest by
// the day they come up: Overdue, Today (also what has started), Tomorrow,
// Upcoming, No date, and Someday. Empty sections are left out.
function openSections(tasks, today) {
  var starred = []
  var groups = { overdue: [], today: [], tomorrow: [], upcoming: [], none: [], someday: [] }
  tasks.forEach(function(t) {
    if (t.doneAt !== null || t.kind !== null) return
    if (t.starred) { starred.push(t); return }
    if (startOf(t) === SOMEDAY) { groups.someday.push(t); return }
    var day = plannedDay(t)
    if (day === null) { groups.none.push(t); return }
    var diff = daysBetween(today, day)
    if (t.due !== null && t.due < today) groups.overdue.push(t)
    else if (diff <= 0) groups.today.push(t)
    else if (diff === 1) groups.tomorrow.push(t)
    else groups.upcoming.push(t)
  })
  var sections = [
    { key: "starred", title: "Starred", tasks: starred },
    { key: "overdue", title: "Overdue", tasks: groups.overdue },
    { key: "today", title: "Today", tasks: groups.today },
    { key: "tomorrow", title: "Tomorrow", tasks: groups.tomorrow },
    { key: "upcoming", title: "Upcoming", tasks: groups.upcoming },
    { key: "none", title: "No date", tasks: groups.none },
    { key: "someday", title: "Someday", tasks: groups.someday }
  ]
  return sections.filter(function(s) {
    s.tasks.sort(inOrder(today))
    return s.tasks.length > 0
  })
}

// The Focus list: open tasks that are starred, overdue, due today, or have
// started, in those sections of openSections.
function focusSections(tasks, today) {
  return openSections(tasks, today).filter(function(s) {
    return s.key === "starred" || s.key === "overdue" || s.key === "today"
  })
}

// Whether a task is in the Focus list.
function inFocus(task, today) {
  if (!task || task.doneAt !== null || task.kind !== null) return false
  var day = plannedDay(task)
  return task.starred || (day !== null && day <= today)
}

// Done tasks and projects grouped by the day they were completed, newest first.
function doneSections(tasks, today) {
  var done = tasks.filter(function(t) { return t.doneAt !== null && (t.kind === null || t.kind === "project") })
  // A project comes before the tasks that were finished with it.
  done.sort(function(a, b) { return b.doneAt - a.doneAt || (b.kind === "project") - (a.kind === "project") })
  var sections = []
  var current = null
  var from = 0
  var until = 0
  done.forEach(function(t) {
    // The latest first: the same day while one is from the middle of it. Around
    // midnight, a clock set back can bring the same day once more.
    if (!current || t.doneAt < from || t.doneAt > until) {
      var key = dateKey(new Date(t.doneAt))
      var day = parseDateKey(key)
      from = day ? day.getTime() + 3 * 3600 * 1000 : t.doneAt
      until = day ? day.getTime() + 21 * 3600 * 1000 : t.doneAt
      if (!current || current.key !== key) {
        current = { key: key, title: dayHeading(key, today), tasks: [] }
        sections.push(current)
      }
    }
    current.tasks.push(t)
  })
  return sections
}

// ---- search -------------------------------------------------------------------

// Upper and lower case, accents, and "ß" for "ss" make no difference.
function fold(text) {
  if (/^[\x00-\x7f]*$/.test(text)) return text.toLowerCase()
  return text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/ß/g, "ss")
}

function searchWords(query) {
  return fold(query).split(/[ \t\r\n\u00a0]+/).filter(function(w) { return w !== "" })
}

function searchLines(task) {
  return task.description.split("\n").concat(itemsOf(task).map(function(i) { return i.text }))
}

// What a search compares, folded once per task: { task, title, all }, where all
// is null until the title alone was not enough. By id, for as long as the task
// is the same object.
var folded = Object.create(null)
var foldedCount = 0

function foldedOf(task) {
  var kept = folded[task.id]
  if (!kept) foldedCount++
  if (!kept || kept.task !== task) folded[task.id] = kept = { task: task, title: fold(task.text), all: null }
  return kept
}

function foldedAll(kept) {
  if (kept.all === null) kept.all = kept.title + "\n" + fold(searchLines(kept.task).join("\n"))
  return kept.all
}

var searchedOpen = {}
var searchedDone = {}

// Tasks with every word of the query, also as a part of a word, in the
// title, the description, or the checklist. Open ones in the order of To do,
// then done ones, the latest first; in both, those with all words in the
// title come first. Before them, the areas and projects with all the words in
// their name.
function searchSections(tasks, today, query) {
  var words = searchWords(query)
  if (words.length === 0) return []
  // Now and then without the tasks that are gone.
  if (foldedCount > 2 * tasks.length + 100) {
    folded = Object.create(null)
    foldedCount = 0
  }
  function found(text) {
    for (var n = 0; n < words.length; n++) if (text.indexOf(words[n]) < 0) return false
    return true
  }
  function pick(key, title, sections) {
    var first = []
    var others = []
    sections.forEach(function(s) {
      s.tasks.forEach(function(t) {
        var says = foldedOf(t)
        if (found(says.title)) first.push(t)
        else if (found(foldedAll(says))) others.push(t)
      })
    })
    return { key: key, title: title, tasks: first.concat(others) }
  }
  var places = tasks.filter(function(t) { return (t.kind === "area" || t.kind === "project") && t.doneAt === null && found(foldedOf(t).title) })
  var open = once(searchedOpen, tasks, today, function() { return openSections(tasks, today) })
  var done = once(searchedDone, tasks, today, function() { return doneSections(tasks, today) })
  return [{ key: "places", title: "Areas and projects", tasks: places }, pick("open", "To do", open), pick("done", "Done", done)]
    .filter(function(s) { return s.tasks.length > 0 })
}

// The line of the description or the checklist with the first word that the
// title does not have, or "". A long one starts shortly before the word.
// plain: takes the Markdown marks out of a line (markdown.js).
function searchExcerpt(task, query, plain) {
  var title = fold(task.text)
  var word = searchWords(query).find(function(w) { return title.indexOf(w) < 0 })
  if (word === undefined) return ""
  var line = searchLines(task).find(function(l) { return fold(l).indexOf(word) >= 0 })
  if (line === undefined) return ""
  // The word may be in the marks, such as in the address of a link.
  var says = fold(plain(line)).indexOf(word) >= 0 ? plain(line) : line
  var at = fold(says).indexOf(word)
  var start = at > 40 ? says.lastIndexOf(" ", at - 20) : -1
  return (start > 0 ? "…" + says.substring(start + 1) : says).trim()
}

function countOpen(tasks) {
  return tasks.filter(function(t) { return t.doneAt === null && t.kind === null }).length
}

function timeOfDay(ms) {
  var d = new Date(ms)
  return pad2(d.getHours()) + ":" + pad2(d.getMinutes())
}
