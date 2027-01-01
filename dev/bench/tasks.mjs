// Prints a tasks file with this many entries, always the same for one day:
//   node dev/bench/tasks.mjs 2000 [sync]
// 5 areas, a project for every 50 entries with two headings, 60 % done, a
// quarter of the open ones in Focus. sync: with the state of sync.
import { Sync, Tasks, TasksFile } from "../../sync/engine.mjs"

const size = Number(process.argv[2] || 2000)
const DAY = 86_400_000
const now = new Date().setHours(12, 0, 0, 0)
const today = Tasks.dateKey(new Date(now))

// A small generator (mulberry32), so every run has the same list.
let seed = 42
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296
}
const pick = (list) => list[Math.floor(random() * list.length)]
const words = "call write review the garden invoice about train tickets möbel kitchen report plan meeting with Anna fix bicycle order paint read chapter book send draft budget clean attic water plants repair lamp".split(" ")
const say = (count) => Array.from({ length: count }, () => pick(words)).join(" ")

const list = []
const add = (over) => {
  const task = Tasks.normalizeTask({ id: `b${list.length}`, text: say(2 + Math.floor(random() * 7)), createdAt: now - 700 * DAY + list.length * 60_000, ...over })
  list.push(task)
  return task.id
}
const areas = Array.from({ length: 5 }, () => add({ kind: "area" }))
const places = [...areas]
for (let n = 0; n < Math.max(2, Math.floor(size / 50)); n++) {
  const project = add({ kind: "project", parent: random() < 0.8 ? pick(areas) : null, due: random() < 0.3 ? Tasks.addDays(today, Math.floor(random() * 90) - 10) : null, description: say(30) })
  places.push(project, add({ kind: "heading", parent: project }), add({ kind: "heading", parent: project }))
}
while (list.length < size) {
  const done = random() < 0.6
  const kind = random()
  add({
    parent: random() < 0.7 ? pick(places) : null,
    description: random() < 0.3 ? `${say(20)}\n\n- ${say(5)}\n- **${say(3)}**` : "",
    checklist: random() < 0.1 ? Object.fromEntries(Array.from({ length: 5 }, (_, n) => [`i${n}`, `${random() < 0.5 ? "x" : "-"}${(n + 1) * 1024} ${say(3)}`])) : {},
    starred: kind < 0.05,
    due: kind < 0.25 ? Tasks.addDays(today, -Math.floor(random() * 30)) : kind < 0.5 ? Tasks.addDays(today, 1 + Math.floor(random() * 120)) : null,
    start: kind > 0.9 ? "someday" : null,
    doneAt: done ? now - Math.floor(random() * 600 * DAY) : null,
  })
}
const tasks = list.reverse()
const sync = process.argv[3] === "sync" ? { ...Sync.start(tasks, "bench000"), epoch: "bench", cursor: tasks.length, seen: Object.fromEntries(tasks.map((t, n) => [t.id, n + 1])), pending: {} } : null
process.stdout.write(TasksFile.write({ tasks, sync }))
