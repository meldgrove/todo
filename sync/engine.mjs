// The rules without a screen, the same files the Omarchy app loads, for Node.
import { readFileSync } from "node:fs"
import vm from "node:vm"

function load(name, imports = {}) {
  const url = new URL(`../${name}`, import.meta.url)
  const source = readFileSync(url, "utf8").replace(/^\.(pragma|import) .*$/gm, "")
  const context = vm.createContext({ ...imports })
  vm.runInContext(source, context, { filename: name })
  return context
}

export const Tasks = load("tasks.js")
export const Places = load("places.js", { Tasks })
export const Sync = load("sync.js", { Tasks })
export const TasksFile = load("tasksfile.js", { Tasks, Places, Sync })
export const Markdown = load("markdown.js")
