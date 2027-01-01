import QtQuick
import Quickshell
import Quickshell.Hyprland
import Quickshell.Io

// Brings the window, and what was being typed, back when the shell loads To Do
// anew. It does that after a restart, such as the one that installs an update,
// and whenever the files of any plugin change. Kept in the runtime directory
// under the name of the desktop session, so logging out forgets it.
Item {
  id: session
  visible: false

  // TaskStore: nothing comes back before it has read the tasks.
  property var store: null
  property var window: null
  // The window for Hyprland (HyprlandToplevel); null until it shows.
  property var placed: null
  // The views by name (TaskView), each with kept and restore(kept).
  property var views: ({})

  readonly property string runtime: Quickshell.env("XDG_RUNTIME_DIR") || ""
  readonly property string desktop: Quickshell.env("HYPRLAND_INSTANCE_SIGNATURE") || ""

  property bool restored: false
  // How often the window came back without staying open for a while. If it
  // brings the shell down, it must not do so again and again: after a few
  // crashes, Omarchy gives up, and the bar is gone too.
  property int tries: 0
  readonly property int maxTries: 3

  // The workspace of the window, as Hyprland's commands name it.
  readonly property string workspace: {
    var at = placed ? placed.workspace : null
    if (!at) return ""
    return at.id > 0 ? String(at.id) : at.name.indexOf("special") === 0 ? at.name : "name:" + at.name
  }
  // Where the window goes back to; "" once it is there.
  property string goal: ""
  onWorkspaceChanged: goBack()

  // It opens on the workspace shown now, which may be another one.
  function goBack() {
    if (goal === "" || workspace === "") return
    if (workspace !== goal) {
      Hyprland.dispatch("hl.dsp.window.move({ workspace = " + JSON.stringify(goal)
        + ", follow = false, window = \"address:0x" + String(placed.address).replace(/^0x/, "") + "\" })")
    }
    goal = ""
  }

  readonly property string now: {
    if (!restored) return ""
    var kept = {}
    for (var name in views) kept[name] = views[name].kept
    return JSON.stringify({ window: window.visible, workspace: goal || workspace, tries: tries, views: kept })
  }
  // Typing is saved every 300 ms, not only once it pauses.
  onNowChanged: if (restored) saving.start()
  // Later, so that the window closing with the shell does not count.
  Connections {
    target: session.window
    function onVisibleChanged() { if (session.restored) saving.restart() }
  }

  readonly property bool ready: store !== null && store.ready
  // Later: the store is ready just before it shows the tasks.
  onReadyChanged: if (ready) Qt.callLater(restore)

  // Somebody opened the window: what happened before does not count.
  function opened() {
    tries = 0
    goal = ""
  }

  function restore() {
    if (restored) return
    var was = {}
    try { was = JSON.parse(file.text()) || {} } catch (e) {}
    for (var name in views) if (was.views && was.views[name]) views[name].restore(was.views[name])
    tries = Number(was.tries) || 0
    var reopen = was.window === true && tries < maxTries
    if (reopen) tries++
    restored = true
    if (!reopen) return
    // First: showing the window may bring the shell down.
    save()
    file.waitForJob()
    goal = String(was.workspace || "")
    window.visible = true
    save()
    file.waitForJob()
  }

  function save() {
    saving.stop()
    if (file.path !== "") file.setText(now)
  }

  Timer {
    id: saving
    interval: 300
    onTriggered: session.save()
  }

  Timer {
    id: settled
    interval: 10000
    running: session.tries > 0 && session.window.visible
    onTriggered: session.tries = 0
  }

  FileView {
    id: file
    path: session.runtime && session.desktop ? session.runtime + "/meldgrove-todo-" + session.desktop + ".json" : ""
    blockLoading: true
    atomicWrites: true
    printErrors: false
  }
}
