# To Do: terms

The words the code, the tests, and the README use for To Do's parts.

- **Task**: one to-do: a one-line title (`text`), a description (Markdown),
  an optional start date and due date (local days), a star, and when it was
  done (`doneAt`). A done task keeps its dates and star.
- **Start date**: the day a task is meant to begin. Until then it is not in
  Focus. **Planned day** (`plannedDay`): the earlier of the start and due
  dates, which sorts the task into Upcoming.
- **Area**, **project**, **heading**: entries in the same list as the tasks,
  told apart by `kind`. An area goes on and holds projects and tasks. A
  project can be finished and holds headings and tasks; its description and
  due date are a task's. A heading divides a project.
- **Place**: the area or project a task is in, itself or through a heading
  (`placeOf`). `parent` is what it is in directly. The sidebar shows the
  places in the order of `Places.places`.
- **List**: what the window shows, one at a time (`list`): a **view**
  (`Places.VIEWS`), or an area or project by its id. The views:
  - **Inbox**: open tasks without a place, a planned day, or a star.
  - **Focus**: open tasks that are starred, overdue, due today, or started.
  - **Upcoming**: open tasks with a later planned day.
  - **Anytime**: open tasks in a place, without a planned day or a star.
  - **Someday**: a start date without a day (`start` is `"someday"`), for a
    task with neither a star nor a due date.
  - **Done**: finished tasks and projects.
- **Order**: the order made by hand (`order`; in Focus `focusOrder`). An entry
  nobody moved has none and goes by when it was added.
- **Formatted**: how a description shows while nobody edits it. `markdown.js`
  and `Markdown.kt` say what counts as Markdown.
- **Checklist**: the **items** inside a task (`checklist`), each with a text,
  a place, and a tick. An item is one text, stored under its id: `x2048 Buy
  milk`, with `-` in place of `x` while it is open.
- **Repeat**: how often a task comes back (`repeat`), on its date or after it
  is done. **Next task** (`nextTask`): the one that finishing it adds.
- **Tasks file**: `tasks.json` in `$XDG_STATE_HOME/omarchy-todo/`, loaded and
  saved by `TaskStore.qml`. The store never writes over a file it cannot
  read; while it shows an error, it refuses changes. Its **content** is the
  tasks with the state of sync; `tasksfile.js` says how it changes.
- **Surface**: where the list shows: the **window** (all lists), the
  **drop-down** (only Focus), or **quick add** (only the field for a new
  task, no list). The drop-down and quick add are one view.
- **Search**: shown in place of the list and the typed task (`searching`). It
  finds open and done tasks, and places in the window (`searchSections`); the
  **excerpt** is the line with a word that the title does not have.
- **Typed task**: the task being written in the field at the top, with its
  own dates, star, place, and description, until it is added. What nobody
  chose follows the list shown (`typedTask`).
- **Selected task**: the task picked in the list with Up and Down. Ctrl+S,
  Ctrl+D, Ctrl+R, Ctrl+F, and Ctrl+L act on it, or on the typed task while
  none is selected. Ctrl+Enter finishes it. Typing unselects it. Projects and
  headings can be selected too, to move them or open their menu (Ctrl+M).
- **Chooser**: the popup for menus, names, and where to move something
  (`Chooser.qml`). `list.js` says what it offers (`choices`).
- **Opened task**: a task shown in place of the list (Enter on the selected
  task, or a click), its title, checklist, and description edited in place.
- **List rules**: `list.js`, which decides what keys, clicks, and adding a
  task do to the list shown, the selection, and the typed task. `TaskView.qml` sends
  it events and applies the effects it returns.
- **Hub**: the program in `hub/` that passes encrypted changes between the
  devices of one person. Everyone runs their own.
- **Device**: one copy of the list that syncs: the Omarchy app, the `todo`
  command, or a phone.
- **Stamp**: when and on which device a field was last changed. The latest
  stamp wins.
- **Record**: what devices exchange about one task: its fields with their
  stamps, or that it was deleted.
- **List key**: the secret all devices share and the hub never gets. Records
  are encrypted with it.
- **Setup key**: the hub's password. It adds the first device.
- **Link**: adds one more device, once, within 10 minutes. Holds a code for
  the hub and the list key; also shown as a QR code.
