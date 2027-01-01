import QtQuick
import Quickshell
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

  readonly property string now: {
    if (!restored) return ""
    var kept = {}
    for (var name in views) kept[name] = views[name].kept
    return JSON.stringify({ window: window.visible, tries: tries, views: kept })
  }
  // Later, so that the window closing with the shell does not count.
  onNowChanged: if (restored) saving.restart()

  readonly property bool ready: store !== null && store.ready
  // Later: the store is ready just before it shows the tasks.
  onReadyChanged: if (ready) Qt.callLater(restore)

  // Somebody opened the window: what happened before does not count.
  function opened() {
    tries = 0
  }

  function restore() {
    if (restored) return
    var was = {}
    try { was = JSON.parse(file.text()) || {} } catch (e) {}
    for (var name in views) if (was.views && was.views[name]) views[name].restore(was.views[name])
    tries = Number(was.tries) || 0
    if (was.window === true && tries < maxTries) {
      tries++
      window.visible = true
    }
    restored = true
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
