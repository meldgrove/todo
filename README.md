# To Do

A to-do list for [Omarchy](https://omarchy.org/) and
[Android](#android), with [areas and projects](#areas-and-projects), start
dates, due dates, and starred tasks. On Omarchy it is a
drop-down panel, a quick add field, and an app window over one list. Tasks
stay in one file on the device. [Sync](#sync) between your devices is
optional: encrypted, through a small hub of your own.

![Drop-down panel: the Focus list](docs/dropdown.png)

## Install

This section is about Omarchy; for the phone, see [Android](#android).
Tested with Omarchy 4.5.0:

```bash
omarchy plugin add https://github.com/meldgrove/todo.git --enable
~/.config/omarchy/plugins/meldgrove.todo/setup
```

`omarchy plugin add` copies this repository to
`~/.config/omarchy/plugins/meldgrove.todo/` and asks before it installs.
`setup` adds the three keyboard shortcuts to `~/.config/hypr/bindings.lua` and
puts To Do in the app launcher.

### Coming from omarchy-todo

To Do was the plugin `simonmcschubert.todo` from
`simonmcschubert/omarchy-todo` before. Install it as above: `setup` takes over
the old plugin's shortcuts and launcher entry, and To Do opens the same tasks
file. Then remove the old plugin:

```bash
omarchy plugin remove simonmcschubert.todo
```

## Use

| | |
| --- | --- |
| `Super+Alt+T` | Drop-down on and off: the Focus list. `Esc` or a click outside closes it. |
| `Super+Alt+N` | Quick add on and off: only the field for a new task, no list. It closes once the task is added. `Ctrl+S`, `Ctrl+D`, `Ctrl+R`, `Ctrl+F`, and `Ctrl+L` work there too. |
| `Super+Shift+Alt+T` | App window (also "To Do" in the app launcher), or back to it when it is open on another workspace. `Super+W` closes it. |
| `Enter` | Adds the typed task to the [list you see](#new-tasks). The buttons below the field show its star, dates, and list, and change them first. |
| `Tab` | Adds a description to the new task. `Enter` starts a new line there, `Ctrl+Enter` adds the task. |
| `Up` / `Down` | Selects a task in the list. `Enter` with nothing typed opens it. Typing or `Esc` unselects it. |
| `Ctrl+D` | Due date of the selected task, or of the typed task when none is selected. In the date picker, [type a date](#typed-dates) or move the highlighted day with the arrow keys and the month with `PgUp` / `PgDn`; `Enter` picks it. `1` to `6` and `Enter` pick Today, Tomorrow, Next Mon, In a week, In a month, and No date, and for a start date `7` picks Someday. |
| `Ctrl+S` | [Start date](#start-dates) of the selected task, or of the typed task when none is selected. Same date picker. |
| `Ctrl+R` | [Repeats](#repeating-tasks) the selected task, or the typed task when none is selected. |
| `Ctrl+F` | Stars or unstars the selected task, or the typed task when none is selected. |
| `Ctrl+L` | Moves the selected or opened task to an [area, a project](#areas-and-projects), or a heading, or chooses one for the typed task. Type to find it. |
| `Alt+Up` / `Alt+Down` | Moves the selected task [up or down](#order-by-hand). |
| `Ctrl+Enter` | Finishes the selected or opened task and selects the next one. Under Done, it opens the task again. |
| `Ctrl+K` | [Searches](#search) all tasks. Also the magnifying glass at the top. |
| `Alt+1` to `Alt+6` | Inbox, Focus, Upcoming, Anytime, Someday, and Done, in the window. |
| `Alt+Shift+Up` / `Alt+Shift+Down` | The list above or below in the sidebar, also areas and projects. |
| `Ctrl+N` | New project, area, or heading. |
| `Ctrl+M` | Menu of the area or project shown, or of the selected project or heading. |
| `Ctrl+B` | Shows and hides the sidebar. In a narrow window, it opens over the list. Also the arrows at the bottom of the sidebar and the menu icon at the top. |
| `Tab` / `Shift+Tab` in a task | Goes from the title to the [checklist](#checklists), the description, and back. |
| `Ctrl+?` | All keyboard shortcuts (also the keyboard icon at the top). `Esc` closes them. |

![Quick add](docs/quick-add.png)

![Keyboard shortcuts](docs/shortcuts.png)

- Click a task to open it, then click its title or [description](#descriptions)
  to change it. Changes save as you type. `Esc` or **Back** returns to the list, which shows titles only. The
  task stays selected, so `Ctrl+S`, `Ctrl+D`, `Ctrl+R`, `Ctrl+F`, `Ctrl+L`,
  and `Ctrl+Enter` act on it. The buttons at the top of an opened task set its
  list, its dates, and how often it repeats.
- Click the box to finish a task. Untick it under Done to bring it back.
- Click the star to make a task a priority. It is in Focus until it is done.
- Click a task's date to change or remove it. On hover, the hourglass sets a
  start date and the calendar a due date.
- The bin icon on hover deletes a task. **Clear done** empties the Done list.

The calendar's first weekday follows Omarchy's language setting.

### Lists

The window has a sidebar with all lists and opens on Focus. The drop-down
shows only Focus.

- **Inbox**: tasks without a day, a star, or a project, to sort later.
- **Focus**: starred, overdue, due today, or started. A missed task stays
  there until it is done or gets a new date.
- **Upcoming**: the next seven days, then the months, by start or due date.
- **Anytime**: tasks without a day in your areas and projects.
- **[Someday](#someday)**: what you put off.
- **[Areas and projects](#areas-and-projects)**: everything in them, with or
  without a day.
- **Done**: finished tasks and projects, the latest first.

### New tasks

A new task goes into the list you see: in Focus it starts today, in Upcoming
tomorrow, in Someday it waits there, and in an area or project it belongs to
that. The buttons below the field show this before you add it, and you can
change it. When the task went to another list than the one you see, a note
says so and leads there. Quick add sets nothing, so a task without a day or
a star goes to the Inbox.

### Areas and projects

A **project** is something you finish, with a due date and a description if
you like. **Headings** divide its tasks. An **area** is a part of your life
that goes on, such as Home, and holds projects and tasks. **New…** in the
sidebar (`Ctrl+N`) adds them.

![A project with headings](docs/areas-and-projects.png)

- The ring shows how much of a project is done. Its day shows in the sidebar
  when it is due today or late.
- The **⋯** next to the name (`Ctrl+M`), or a right click, has the rest:
  rename, new heading, due date, move to an area, finish, and delete.
- Finishing a project also finishes its open tasks; To Do asks first. Open it
  again under Done: the tasks stay done.
- Deleting a project deletes its tasks. What is in an area or under a heading
  stays.

### Order by hand

Drag a row by the grip that shows on its left, or move the selected one with
`Alt+Up` and `Alt+Down`: in the Inbox, Focus, Someday, areas, and projects.
In a project, this also takes a task from one heading to another. Projects
can be dragged in the sidebar, also into another area. Focus has its own
order, the same in the drop-down and the window.

### Search

`Ctrl+K` searches open and done tasks, in the window and in the drop-down: in
titles, descriptions, and checklists. A task has to have all the words, also
as parts of words; upper and lower case and accents don't matter. When a word
is not in the title, the line with it shows below. In the window, it also
finds areas and projects by name; `Enter` goes to them.

`Enter` opens the first task found, or the one selected with `Up` and `Down`.
The other keys act on the selected task as in the list. `Esc` goes back to the
search, and from there to the list.

![Search](docs/search.png)

### Start dates

A start date says when you want to begin, a due date when it has to be done. A
task can have both, either, or none. Until its start date it waits in
Upcoming, and in its project with a note like "from Mon", out of Focus. From
that day on it is in Focus until it is done. A task that is due before it
starts goes by its due date.

![Upcoming, by start and due dates](docs/start-dates.png)

### Someday

For what you don't want to do now, but not forget either: choose **Someday** as
the start date. The task moves to the Someday list and loses its due date and
star. It stays in its area or project. A due date, a star, or another start
date brings it back.

![The Someday list](docs/someday.png)

### Descriptions

A description can be as long as you like (up to 10,000 characters) and shows
[Markdown](https://commonmark.org/help/) formatted: headings, **bold**,
*italic*, ~~struck out~~, `code`, lists, quotes, and links, also bare ones. A
click on a link opens it. A click anywhere else, or `Enter`, shows the text as
you typed it, to change it; going on to another field formats it again.

![A formatted description](docs/markdown.png)

Every line stays a line, so plain text looks as you wrote it. Images and HTML
show as typed, and nothing is loaded from the internet. Titles and checklist
items stay plain.

### Checklists

An opened task has a checklist between its title and its description, for the
steps in it or the things to buy. The list shows how much is done, like
`2/5`. Ticking every item does not finish the task.

![A task with a checklist](docs/checklist.png)

- `Enter` adds the typed item, and the next can follow. Pasted lines become
  one item each, also from a Markdown list.
- Click an item to change it. `Up` and `Down` go through the items,
  `Ctrl+Space` ticks one, and `Alt+Up` and `Alt+Down` move it.
- `Backspace` in an emptied item removes it. On hover there are a grip to drag
  it by and a bin.

A task holds up to 100 items of 200 characters. The next task of a repeating
one starts with all of them unticked.

### Repeating tasks

A task can repeat every few days, weeks, months, or years. When you finish it,
the next one appears with new dates, so there is never more than one open:

- **On its date**: every Monday, or on the 31st (the last day of a shorter
  month). Turns you missed are skipped.
- **After it is done**: 10 days after you last watered the plants, whenever
  that was.

The next task gets the title, description, and checklist, not the star. Its due date
moves, and its start date with it. A task without dates gets a start date, so
it stays out of Focus until then. Opening a finished task again takes the next
one away, unless you changed that already. To end it, choose **Never** or
delete the open task.

![How often a task repeats](docs/repeat.png)

In the picker, choose an interval or type one: `3 weeks`, `every 2 months`,
`10 days after done`; `täglich`, `alle 3 Monate`, `2 Wochen nach Erledigung`.

### Typed dates

The date picker, the calendar on Android, and `todo --start` and `--due` understand dates in
English and German, also shortened:

- `tomorrow`, `fri`, `next week`; `morgen`, `Freitag`, `nächste Woche`
- `in 3 days`, `2w`, `3 months`; `in 3 Tagen`, `2 Wochen`
- `15 jan`, `jan 15 2028`, `15th`; `15. Januar`, `15.1.`, `15.1.2028`, `15.`

Without a year or month, it is the next such day. A start date can also be
`someday` or `irgendwann`.

From a terminal or script:

```bash
omarchy-shell shell toggle meldgrove.todo          # drop-down
omarchy-shell shell toggle meldgrove.todo add      # quick add
omarchy-shell shell summon meldgrove.todo window   # window
```

![Date picker](docs/date-picker.png)

## Android

![Focus, the sidebar, and a project on Android](docs/android.png)

For Android 12 and newer. The app has no ads, no tracking, no error reports,
and needs no Google services. Install it with
[Obtainium](https://obtainium.imranr.dev/), an app that installs apps from
GitHub and keeps them up to date:

1. In Obtainium, **Add App**, enter `https://github.com/meldgrove/todo`, and
   **Add**.
2. **Install**.

Or download the APK from the [latest release](https://github.com/meldgrove/todo/releases/latest).
Every release is signed with the same key. Its certificate has the SHA-256
digest:

    01cb29da9d169173559a2020357d388e3f6c5356b84240da14e6d13645847e46

The app opens on Focus, with everything you tap at the bottom. The sidebar
with the other lists, areas, and projects lies behind the list:

| | |
| --- | --- |
| Tap the menu button | Opens the sidebar. Back does too, from any list. |
| Hold the menu button and slide | Goes to the list you let go on, in one movement. |
| Swipe a task left | Plans it for today, or for tomorrow when it is already in Focus. |
| Swipe a task right | Picks any day: tap one or [type it](#typed-dates). |
| Hold a task | Selects it. Tap others to plan, move, finish, or delete them together. |
| Hold a task and move | Drags it to another place, in a project also to another heading. |
| Tap a task | Opens it in its place in the list. A tap beside it or Back closes it. |
| Tap a day under Upcoming | Adds a task for that day. |
| **+** | Adds a task to the list you are in. When the title ends with a day, as in "Buy milk friday", a button offers it. |

A message says what a swipe did, with **Undo**. Planning a task for a day after its
due date moves the due date along, and only planning it for today keeps its star.
In the sidebar, hold a project to drag it to another place or area. On a wide
screen, the sidebar stays open. Text shared from another app becomes a new
task.

For [sync](#sync), open the sidebar and tap **Sync**. While the app is
open, changes arrive at once. While it is closed, it checks about every 15
minutes, as Android allows; there is no permanent connection.

## Sync

Off until you turn it on. Every device then has the whole list and works
offline; changes reach the others within a second while they are connected,
and later otherwise. Lists are joined, never replaced, and a copy of the list
from before stays next to the tasks file.

Devices meet at a hub that you run yourself, in a free Cloudflare account.
Tasks are encrypted on the devices, so neither the hub nor Cloudflare can read
them. [docs/sync.md](docs/sync.md) has the details.

### 1. Set up your hub, once

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/meldgrove/todo/tree/main/hub)

The button asks for a `SETUP_KEY`: a password of at least 16 characters that
you make up. Keep it: it adds the first device and can reset the hub.
It copies the hub into a repository of your GitHub account and deploys it from
there.
Afterwards Cloudflare shows the address, like `https://todo-hub.NAME.workers.dev`.
A new address can take a minute until it answers.

Or from a terminal, with Node.js 22 or newer:

```bash
git clone https://github.com/meldgrove/todo.git && cd todo/hub
npm ci
npx wrangler deploy
npx wrangler secret put SETUP_KEY
```

### 2. Add your devices

On Omarchy, sync needs Node.js: `omarchy install dev-env node`.

- **First device:** click the cloud at the top and enter the hub's address and
  the setup key.
- **Every other device:** click the cloud on a device that syncs, then **Add
  a device**. In To Do on the new one, click the cloud, then scan the code or
  paste the link. The code is only in To Do, not on the page the link opens.
  It works once, for 10 minutes. Whoever has it can read your tasks.

The cloud also lists your devices, removes one, and stops syncing. It is
crossed out while there is no connection.

When two devices change the same task offline, each field (title,
description, dates, repeat, star, done, project, place in the list) keeps its
latest change. A deleted task stays deleted.

All devices and the hub need versions that belong together. A device that the
hub does not understand stops syncing and says so; one with version 0.1 only
shows that the hub cannot be reached.

### Update the hub

The hub does not update itself. When a release needs a new hub, its notes say
so, and To Do says that the hub has another version. First let every device
sync once. Then, in a clone of this repository:

```bash
git pull && cd hub
npm ci
npx wrangler deploy
```

If the button made your hub, you can instead replace `src/index.js` in the
repository it made with [the new one](hub/src/index.js). Update To Do on all
devices too, in any order. Sync goes on by itself: the devices stay connected
to the hub and send their lists again.

### The todo command

For a server or scripts, `sync/todo` is the same list without a screen. It
needs only Node.js 22 or newer:

```bash
git clone https://github.com/meldgrove/todo.git ~/.local/share/todo
ln -s ~/.local/share/todo/sync/todo ~/.local/bin/todo
todo join        # asks for the link another device shows
todo add "Renew the certificate" --due tomorrow
todo add "Book the ferry" --in "Norway trip"
todo list --focus
```

Commands read and change the list on this device. `todo run` keeps it in sync
until stopped, `todo sync` exchanges changes once, and `todo help` lists the
rest. `todo places` lists areas and projects, `todo search WORDS` finds tasks, `todo show ID` numbers the items of a checklist, `todo check ID 1 2`
ticks them, and `--item TEXT` with `add` or `edit` adds one. To keep it in sync all the time, run it as a service: copy
`sync/todo.service` to `~/.config/systemd/user/`, then

```bash
systemctl --user enable --now todo
loginctl enable-linger    # also while you are not logged in
```

The list is in `~/.local/state/meldgrove-todo/`; `TODO_DIRECTORY` changes that.

## Update

To Do looks for a new release 15 seconds after the shell starts and every four
hours. The window always shows the update button, a circle of arrows next to
the shortcuts button: click it to check now, and hover it to see the installed
version. When there is a release, the button turns into a down arrow with
**Update**, in the window and in the drop-down (next to Esc). Click it to
download the release, then click **Restart to update** to install it and
restart the Omarchy shell. A notification confirms the update or says why it
failed. When the window was open, it opens again, on the workspace shown then,
with the same list and what you were typing.
Without a connection, To Do looks again after 15 minutes.
Like `omarchy plugin update --yes`, this does not show the changes first; the
release notes on GitHub list them. Updates never touch the tasks.

The same from a terminal:

```bash
~/.config/omarchy/plugins/meldgrove.todo/update check
~/.config/omarchy/plugins/meldgrove.todo/update install 0.2.0
```

`omarchy plugin update meldgrove.todo && omarchy restart shell` works
too. It shows the changes and asks first, but takes the newest commit on
`main`, released or not. The shell keeps loaded plugin code until it restarts,
so restart it after an update.

Run `setup` again after an update to get new shortcuts (such as `Super+Alt+N`
for quick add) and the current names in the app launcher.

## Tasks file

`~/.local/state/omarchy-todo/tasks.json`, in a directory only the owner can
open. The directory keeps the app's first name. Copy the file to back it up.
If the file cannot be read, To Do shows an error and saves nothing until the
file is fixed or moved away. If it cannot be saved, for example on a full disk,
To Do shows an error, takes no more changes, and tries again every 10 seconds.

Other programs may change the file while To Do runs; it shows the new content
a moment later. When a program empties a file that had tasks, To Do keeps
showing them, with an error, until the file has content again or is moved
away.

To Do saves the file in format version 5 since areas and projects were added.
It reads all older versions; older versions of To Do refuse a version 5 file
instead of dropping what they do not know. Turning sync on saves the file from
before as `tasks-before-sync.json`. The connection to the hub is in `sync.json`: it
holds keys, so do not share it. Restoring an old copy of `tasks.json` on a
device that syncs does not undo newer changes.

## Error reports

Only on Omarchy; the Android app sends none. When something goes wrong (the tasks file cannot be read, created, or saved,
or the code fails), To Do sends a report to the developer's
[Sentry](https://sentry.io) project: the error message, where in the code it
happened, the version, and the OS name. Paths in the home directory are
shortened to `~`. A report never contains task text, the user, or the host
name, and Sentry does not store the IP address. Each error is sent once per
shell session, at most ten per session.

To turn reports off, set `DO_NOT_TRACK=1` for the shell, for example with
`hl.env("DO_NOT_TRACK", "1")` in `~/.config/hypr/hyprland.lua`, and log out
and in again.

## Remove

```bash
~/.config/omarchy/plugins/meldgrove.todo/setup --remove
omarchy plugin remove meldgrove.todo
```

The tasks file stays.

## Development

Tests: `node --test test/*.test.mjs`, and in `hub/` after `npm ci`: `npm test`.

- `tasks.js`: task logic (storage format, sorting, dates).
- `places.js`: areas, projects, and headings: what each list shows, the order
  made by hand, moving, finishing, and deleting.
- `tasksfile.js`: what the tasks file holds, tasks and the state of sync
  together, and how a person, the hub, or another program changes it. The app
  and the `todo` command share it.
- `sync.js`, `sync/`, `hub/`: sync, see [docs/sync.md](docs/sync.md). In the
  app, `SyncClient.qml` keeps the store in sync and `SyncBox.qml` is the box
  behind the cloud. For a hub on this computer, copy `hub/.dev.vars.example`
  to `hub/.dev.vars` and run `npm run dev` in `hub/`; its address is
  `http://localhost:8787`.
- `Main.qml`: plugin entry: the drop-down, quick add, and the window.
- `list.js`: the rules of the view: which list shows, which task a key acts
  on, and what adding, moving, and deleting do. Terms:
  [CONTEXT.md](CONTEXT.md).
- `TaskView.qml`: the view in the window, the drop-down, or quick add. Its
  parts: `Sidebar.qml`; `NewTask.qml`, the field for a new task;
  `TaskList.qml` with `ProjectHead.qml`, `SectionRow.qml`, and `TaskRow.qml`;
  `TaskDetail.qml`, an opened task; `Shortcuts.qml`, the keyboard shortcuts
  box.
- `AnchoredPopup.qml`: the base of `DatePicker.qml` and `Chooser.qml` (menus,
  names, and where to move a task).
- `KeyedModel.qml`: keeps the rows of a list when it changes. `TaskList.qml`
  gives it only the rows in sight, so a list of thousands is as fast as a
  short one.
- A tasks list never changes, a change makes a new one, and so do its tasks.
  That is why `tasks.js`, `places.js`, and `list.js` keep what they worked out
  for a list (`once`) and the saved text of each task. Nobody may change a
  list or a task in place.
- `Session.qml`: brings the window and what was being typed back when the
  shell loads To Do anew: after a restart, and whenever the files of any plugin
  change. It keeps them in `$XDG_RUNTIME_DIR` until you log out.
- `TaskStore.qml`: loading and saving. `TextBox.qml`: the text field for
  titles and descriptions.
- `ErrorReports.qml`, `sentry.js`: error reports to Sentry (no SDK exists
  for QML; `sentry.js` builds the events, tested by `test/sentry.test.mjs`).
- `update`, `Updater.qml`, `updates.js`: finding, downloading, and installing
  releases. `updates.js` holds what a check found and which update button
  each state shows. Tests: `test/update.test.mjs` (against real git
  repositories) and `test/updates.test.mjs`.

- `android/`: the Android app, in Kotlin with Compose. `Tasks.kt`,
  `Places.kt`, and `Sync.kt` follow `tasks.js`, `places.js`, and `sync.js`; both are tested against
  `test/sync-vectors.json`, so after changing a rule, run
  `node dev/sync-vectors.mjs` and change the other side too. Build and test
  with JDK 21 and the Android SDK, in `android/`:
  `./gradlew testDebugUnitTest lintDebug assembleDebug`. The debug version
  installs next to the released one and reaches a hub on your computer at
  `http://localhost:8787` after `adb reverse tcp:8787 tcp:8787`.

`dev/` runs a headless Omarchy desktop in Docker: Hyprland nested in a
headless Mutter, the real Omarchy shell (release pinned in `dev/Dockerfile`),
and this plugin installed and set up. It needs no screen:

```bash
docker build -t todo-dev dev
docker run -d --name todo-dev -e DEMO=1 \
  --device /dev/dri/renderD128 --group-add "$(stat -c %g /dev/dri/renderD128)" \
  -v "$PWD:/plugin:ro" -v "$PWD/dev/out:/out" todo-dev
docker exec todo-dev act omarchy-shell shell toggle meldgrove.todo
docker exec todo-dev act click 1046 256
docker exec todo-dev act shot /out/screen.png
docker exec todo-dev act reload    # after a code change
```

`DEMO=1` starts with demo tasks. Error reports from the container go to
Sentry with environment `development`; add `-e DO_NOT_TRACK=1` to send none.
`dev/bench/run` times what people do in the app, with a list of any size:

```bash
node dev/bench/tasks.mjs 2000 sync > dev/out/2000.json
docker exec todo-dev act /plugin/dev/bench/run /plugin /out/2000.json
```

`dev/act` lists all commands. Hyprland ignores shortcuts from virtual
keyboards, so test a shortcut by running its command. The container installs
a copy without `.git`, so To Do offers no updates there, and the window's
update button says it can't check.

## Releases

Actions › Release › Run workflow, with patch, minor, or major; the first
release starts from 0.0.0, so minor gives 0.1.0. The workflow tags the `main`
commit that passed CI as `vX.Y.Z` and creates the GitHub Release with the
Android app and with notes from the merged pull requests. The tags hold the
version of the whole repository, and error reports name the installed one
(`update version`). Installed copies on Omarchy offer the release within four
hours, Obtainium when it next checks. "Release candidate" publishes
`vX.Y.Z-rc.N`, which they do not offer, and "Dry run" shows the version and
notes and builds the Android app without publishing.

The GitHub environment `release` holds the key that signs the Android app
(secrets `ANDROID_KEYSTORE`, base64 of a PKCS12 file with the alias `todo`,
and `ANDROID_KEYSTORE_PASSWORD`; variable `ANDROID_CERTIFICATE_SHA256`). Keep
a copy elsewhere: without the key, installed apps can't be updated. A fork
needs its own key and its own `applicationId`.

After a release, but not after a release candidate, the workflow also deploys
the maintainer's hub. When the release changes the version of the hub API, it
leaves the hub alone and says so in a warning: [update it by
hand](#update-the-hub) once every device has synced. The GitHub environment
`hub` holds the secrets for this: `CLOUDFLARE_API_TOKEN` (template "Edit
Cloudflare Workers"), `CLOUDFLARE_ACCOUNT_ID`, and `HUB_HOST`, the hub's
address without `https://`. Without the token, as in a fork, no hub is
deployed.

## License

Copyright 2026 Meldgrove

Licensed under the [Apache License 2.0](LICENSE).
