import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "list.js" as List

// The task list UI, shown in the window, the drop-down, and quick add
// (surface). The window has the sidebar with all lists, the drop-down only
// Focus, and quick add is just the field for a new task: no list. Which task
// a key acts on, where a new one goes, and what may be done with areas and
// projects are the list rules in list.js: this view keeps their state, sends
// them events, and applies the effects.
FocusScope {
  id: view

  property var store: null
  property var updater: null
  // SyncClient; null hides the sync button.
  property var syncClient: null
  // "window", "dropdown", or "add" (quick add).
  property string surface: "window"
  readonly property bool inWindow: surface === "window"
  readonly property bool quickAdd: surface === "add"
  // Whether somebody sees the view. One that nobody sees shows changes only once
  // they pause, or when it opens, so it does not slow them down.
  property bool live: true
  // The tasks as the view shows them: the store's.
  property var tasks: []
  // The list rules' state (list.js).
  property var ui: List.initial()
  // Where popups may open. Unset, it is the whole window.
  property Item popupBounds: null

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color urgent: Commons.Color.urgent
  property color border: Commons.Color.menu.border
  property color hoverFill: Commons.Color.menu.selectedBackground
  property string fontFamily: Style.font.family
  readonly property color dim: Util.alpha(foreground, 0.55)

  readonly property var icons: ({
    inbox: "\uf01c", focus: "\uf140", upcoming: "\uf073", anytime: "\uf03a", someday: "\uf187", done: "\uf00c",
    area: "\uf1b2", project: "\uf10c", heading: "\uf1dc", place: "\uf07b", none: "\uf05e", menu: "\uf141",
    rename: "\uf040", notes: "\uf036", due: "\uf073", fold: "\uf078", up: "\uf062", down: "\uf063",
    finish: "\uf00c", reopen: "\uf0e2", "delete": "\uf1f8"
  })

  // The list shown: one of Places.VIEWS, or the id of an area or a project,
  // which is then place.
  readonly property string list: store ? List.shownList(ui.list, tasks) : "focus"
  readonly property var place: store && !List.isView(list) ? List.placeAt(tasks, list) : null
  readonly property bool searching: ui.searching
  readonly property string query: searchInput.text
  // What the rows are of (List.shownRows).
  readonly property var shown: ({ surface: surface, list: list, searching: searching, query: query })
  readonly property var rows: store && !quickAdd ? List.shownRows(shown, tasks, store.today) : []
  // A task opened from the list replaces the list until Back or Esc.
  readonly property bool taskOpen: detail.task !== null

  // The sidebar has no room next to the list: it opens over it.
  readonly property bool narrow: inWindow && width < Style.space(660)
  readonly property bool sidebarBeside: inWindow && !narrow && !ui.sidebarHidden

  readonly property string syncStatus: syncClient ? syncClient.status : "off"
  readonly property string syncTip: syncStatus === "off" ? "Sync with other devices"
    : syncStatus === "refused" ? "Sync stopped: this device was removed from the hub"
    : syncStatus === "outdated" ? "Sync waits: this device and the hub have different versions"
    : syncClient.broken ? "Sync stopped: it needs Node.js 22 or newer"
    : syncStatus !== "online" ? "Offline. Changes are sent later."
    : syncClient.waiting > 0 ? "Sending changes" : "Synced"

  // The update button (Updater.qml); null hides it.
  readonly property var updateButton: updater ? updater.buttonFor(inWindow) : null

  readonly property string emptyText: {
    if (searching) return query.trim() !== "" ? "Nothing found."
      : inWindow ? "Finds areas, projects, and words in titles, descriptions, and checklists." : "Finds words in titles, descriptions, and checklists."
    if (place) return place.doneAt !== null ? "Its tasks are in Done." : place.kind === "area" ? "No projects or tasks in this area yet." : ""
    return { inbox: "Everything is sorted.", focus: "Nothing starred, due, or started.", anytime: "No tasks without a day in your areas and projects.",
      someday: "Nothing put off.", done: "Nothing done yet." }[list] || ""
  }

  signal closeRequested()
  signal added(string id)

  // The drop-down grows to fit the shortcuts box when the list or task is shorter.
  implicitHeight: Math.max(taskOpen ? detail.implicitHeight : layout.implicitHeight,
                           ui.shortcutsShown ? shortcuts.implicitHeight : 0)
  // Also when the open task is deleted elsewhere.
  onTaskOpenChanged: if (!taskOpen) send({ type: "taskClosed" })

  onStoreChanged: follow()
  // Closed with a task open, the view keeps it, but what is typed in it is
  // saved: the shell may end before anyone sees it again.
  onLiveChanged: if (live) follow()
    else detail.saveAll()

  function follow() {
    later.stop()
    if (store && tasks !== store.tasks) tasks = store.tasks
  }

  Connections {
    target: view.store
    function onTasksChanged() {
      if (view.live) view.follow()
      else later.restart()
    }
  }
  Timer {
    id: later
    interval: 500
    onTriggered: view.follow()
  }

  // Back to the list, ready to type a new task.
  function focusInput() {
    syncBox.close()
    send({ type: "back" })
  }

  // The drop-down opens: as focusInput, without the last search.
  function reset() {
    syncBox.close()
    notice.hide()
    send({ type: "reset" })
  }

  function submit() {
    send({ type: "submit" })
  }

  // What comes back when the shell loads To Do anew (Session.qml).
  readonly property var kept: ({ ui: List.kept(ui), title: newTask.input.text, description: newTask.description.text, task: detail.taskId })

  function restore(was) {
    ui = List.restored(was.ui)
    newTask.input.text = String(was.title || "")
    newTask.description.text = String(was.description || "")
    if (inWindow && was.task) send({ type: "open", id: String(was.task) })
  }

  // Sends an event to the list rules and applies what they return. anchor:
  // the item that a popup the event opens hangs from. Returns whether the
  // event did anything.
  function send(event, anchor) {
    if (!store) return false
    // A repeating task hands on what is typed when it is finished.
    if (taskOpen && event.name === "Ctrl+Enter") detail.saveAll()
    var result = List.step(ui, event, {
      surface: surface, narrow: narrow, rows: rows, query: query, typed: newTask.input.text, description: newTask.description.text,
      taskOpen: taskOpen, store: store
    })
    if (!result) return false
    ui = result.state
    var effects = result.effects
    // The next step of a menu opens where the menu was.
    if (event.type === "chosen") anchor = chooser.anchorItem
    if (effects.hideTask) detail.hide()
    if (effects.focus) focusOn(effects.focus)
    if (effects.clearTyped) {
      newTask.input.text = ""
      newTask.description.text = ""
    }
    if (effects.clearSearch) searchInput.text = ""
    if (effects.scrollTop) taskList.toTop()
    if (effects.picker) openPicker(effects.picker, anchor)
    if (effects.chooser) openChooser(anchor)
    if (effects.openTask) detail.show(effects.openTask)
    if (effects.reveal) Qt.callLater(taskList.reveal, effects.reveal)
    if (effects.notice) notice.show(effects.notice)
    if (effects.close) closeRequested()
    // Last: quick add closes on it.
    if (effects.added) added(effects.added)
    return true
  }

  function focusOn(name) {
    if (name === "new") (ui.describing ? newTask.description : newTask.input).forceActiveFocus()
    else if (name === "title") newTask.input.forceActiveFocus()
    else if (name === "description") newTask.description.forceActiveFocus()
    else if (name === "search") searchInput.forceActiveFocus()
    else if (name === "shortcuts") shortcuts.forceActiveFocus()
    else if (name === "notes") {
      taskList.toTop()
      taskList.head.notes.focusText()
    } else if (name === "question") {
      // Finishing can be taken back, deleting can't.
      question.selectedIndex = ui.asking.action === "delete" ? 0 : 1
      question.forceActiveFocus()
    }
  }

  // A key in the title field (from "title", before the field handles it) or
  // passed on to the view. Returns whether it was a shortcut.
  function key(event, from) {
    if (ui.asking) return question.handleKey(event) || true
    var name = keyName(event)
    if (name === "") return false
    // Text fields type the digit of Alt+1 to Alt+6, so no field gets them,
    // also where they do nothing.
    return send({ type: "key", name: name, from: from }) || /^Alt\+\d$/.test(name)
  }

  // The key as list.js names it; "" for a key that is no shortcut.
  function keyName(event) {
    var mods = event.modifiers & (Qt.ControlModifier | Qt.ShiftModifier | Qt.AltModifier | Qt.MetaModifier)
    var key = event.key
    if (key === Qt.Key_Escape) return "Escape"
    if (mods & Qt.ControlModifier) {
      if (key === Qt.Key_S) return "Ctrl+S"
      if (key === Qt.Key_D) return "Ctrl+D"
      if (key === Qt.Key_R) return "Ctrl+R"
      if (key === Qt.Key_F) return "Ctrl+F"
      if (key === Qt.Key_L) return "Ctrl+L"
      if (key === Qt.Key_K) return "Ctrl+K"
      if (key === Qt.Key_M) return "Ctrl+M"
      if (key === Qt.Key_N) return "Ctrl+N"
      if (key === Qt.Key_B) return "Ctrl+B"
      if (key === Qt.Key_Return || key === Qt.Key_Enter) return "Ctrl+Enter"
      if (key === Qt.Key_Question || (key === Qt.Key_Slash && (mods & Qt.ShiftModifier))) return "Ctrl+?"
      return ""
    }
    var arrow = key === Qt.Key_Up ? "Up" : key === Qt.Key_Down ? "Down" : ""
    if (mods === Qt.AltModifier) {
      if (key >= Qt.Key_1 && key <= Qt.Key_6) return "Alt+" + (key - Qt.Key_0)
      return arrow && "Alt+" + arrow
    }
    if (mods === (Qt.AltModifier | Qt.ShiftModifier)) return arrow && "Alt+Shift+" + arrow
    if (mods !== 0) return ""
    if (key === Qt.Key_Return || key === Qt.Key_Enter) return "Enter"
    return arrow
  }

  // What a popup about this task, area, project, or heading hangs from. what:
  // "start", "due", "repeat", or "move".
  function anchorFor(id, what) {
    if (taskOpen && id === detail.taskId) return detail.buttons[what]
    if (id === list) return menuButton
    return taskList.rowFor(id) || (sidebar.visible ? sidebar.rowFor(id) : null) || titleRow
  }

  // An item of a list is used for another task, area, project, or heading. A
  // press on it was not meant for that one, nor was a popup that hangs from it:
  // the popup stays where it is.
  function reused(item) {
    item.enabled = false
    item.enabled = true
    ;[picker, chooser].forEach(function(popup) {
      for (var i = popup.anchorItem; i; i = i.parent) {
        if (i !== item) continue
        popup.anchorItem = null
        return
      }
    })
  }

  // request: { target, field, current } from list.js.
  function openPicker(request, anchor) {
    picker.today = store.today
    picker.field = request.field
    // The project shown has its own button for it, at the top of the list.
    if (request.target === list) {
      taskList.toTop()
      anchor = taskList.head.dueButton
    }
    picker.anchorItem = anchor || (request.target === "" ? newTask.buttons[request.field] : anchorFor(request.target, request.field))
    picker.openFor(request.current)
  }

  function openChooser(anchor) {
    var open = ui.chooser
    var target = open.target ? Tasks.findTask(store.tasks, open.target) : null
    chooser.anchorItem = anchor || (open.mode === "move" && !target ? newTask.buttons.move
      : target ? anchorFor(open.target, open.mode) : sidebar.visible ? sidebar.newButton : titleRow)
    // By the name it changes, beside the sidebar, and by the title; else at
    // the list's right edge, where the menu button of a row is.
    chooser.alignLeft = open.mode === "name" || [sidebar.newButton, titleRow, menuButton].indexOf(chooser.anchorItem) >= 0 || chooser.anchorItem.parent === sidebar
    chooser.current = target ? target.parent || "" : newTask.draft.parent
    chooser.openFor(ui, open.mode === "name" && target ? target.text : "")
  }

  function dueColor(state) {
    if (state === "overdue") return view.urgent
    if (state === "today") return view.accent
    return view.dim
  }

  Keys.onPressed: function(event) {
    if (syncBox.visible) return
    var from = newTask.description.activeFocus ? "description" : taskList.head.notes.activeFocus ? "notes" : "other"
    if (view.key(event, from)) event.accepted = true
  }

  Item {
    id: main
    anchors.fill: parent
    anchors.leftMargin: (view.sidebarBeside ? sidebar.width : 0) + (view.inWindow ? Style.spacing.panelPadding : 0)
    anchors.topMargin: view.inWindow ? Style.spacing.panelPadding : 0
    anchors.rightMargin: anchors.topMargin
    anchors.bottomMargin: anchors.topMargin

    ColumnLayout {
      id: layout
      anchors.top: parent.top
      anchors.bottom: parent.bottom
      anchors.horizontalCenter: parent.horizontalCenter
      // Wider, the dates would be far from their tasks.
      width: Math.min(parent.width, Style.space(900))
      visible: !view.taskOpen
      spacing: Style.spacing.lg

      RowLayout {
        Layout.fillWidth: true
        visible: !view.quickAdd
        spacing: Style.spacing.sm

        Ui.Button {
          id: sidebarButton
          visible: view.inWindow && !view.sidebarBeside
          Layout.alignment: Qt.AlignTop
          iconText: "\uf0c9"
          foreground: view.foreground
          fontFamily: view.fontFamily
          tooltipText: "Show the sidebar (Ctrl+B)"
          onClicked: view.send({ type: "sidebar" })
        }

        RowLayout {
          id: titleRow
          Layout.fillWidth: true
          Layout.leftMargin: sidebarButton.visible ? 0 : Style.spacing.rowPaddingX
          spacing: Style.spacing.lg

          // In line with the check boxes of the list, and with the first line
          // of a long title.
          Item {
            Layout.alignment: Qt.AlignTop
            Layout.topMargin: Math.round((titleLine.height - height) / 2) + title.topPadding
            implicitWidth: Style.space(18)
            implicitHeight: Style.space(18)

            Text {
              anchors.centerIn: parent
              visible: !titleRing.visible
              textFormat: Text.PlainText
              text: view.searching ? "\uf002" : view.icons[view.place ? view.place.kind : view.list]
              color: view.accent
              font.family: view.fontFamily
              font.pixelSize: Style.font.iconLarge
            }
            ProgressRing {
              id: titleRing
              anchors.fill: parent
              visible: taskList.head.project !== null
              progress: taskList.head.share
              done: taskList.head.done
              color: view.accent
              background: view.background
              fontFamily: view.fontFamily
            }
          }
          Text {
            id: title
            Layout.fillWidth: true
            Layout.preferredWidth: Math.ceil(implicitWidth)
            Layout.maximumWidth: Layout.preferredWidth
            topPadding: Style.spacing.controlPaddingY
            bottomPadding: Style.spacing.controlPaddingY
            textFormat: Text.PlainText
            text: view.searching ? "Search" : view.store ? List.listTitle(view.list, view.tasks) : ""
            wrapMode: Text.Wrap
            maximumLineCount: 3
            elide: Text.ElideRight
            color: view.foreground
            font.family: view.fontFamily
            font.pixelSize: Style.font.heading
            font.bold: true

            MouseArea {
              anchors.fill: parent
              enabled: view.place !== null && !view.searching
              cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
              onClicked: view.send({ type: "act", action: "rename", id: view.list }, titleRow)
            }
            FontMetrics { id: titleLine; font: title.font }
          }
          Ui.Button {
            id: menuButton
            visible: view.place !== null && !view.searching
            Layout.alignment: Qt.AlignTop
            iconText: view.icons.menu
            foreground: view.dim
            fontFamily: view.fontFamily
            tooltipText: "Rename, move, finish, and more (Ctrl+M)"
            onClicked: view.send({ type: "choose", chooser: { mode: "menu", target: view.list } }, menuButton)
          }
          Text {
            visible: view.list === "focus" && !view.searching && !!view.store
            Layout.alignment: Qt.AlignVCenter
            textFormat: Text.PlainText
            text: visible ? Tasks.WEEKDAYS[Tasks.parseDateKey(view.store.today).getDay()] + ", " + Tasks.shortDate(view.store.today, view.store.today) : ""
            color: view.dim
            font.family: view.fontFamily
            font.pixelSize: Style.font.bodySmall
          }
          Item {
            Layout.fillWidth: true
            Layout.preferredWidth: 0
          }
        }

        Ui.Button {
          visible: view.updateButton !== null
          Layout.alignment: Qt.AlignTop
          iconText: view.updateButton ? view.updateButton.icon : ""
          iconSpinning: !!view.updateButton && view.updateButton.busy === true
          text: view.updateButton ? view.updateButton.text : ""
          foreground: !view.updateButton ? view.foreground
            : view.updateButton.color === "accent" ? view.accent
            : view.updateButton.color === "urgent" ? view.urgent : view.foreground
          fontFamily: view.fontFamily
          tooltipText: view.updateButton ? view.updateButton.tip : ""
          onClicked: view.updater.act()
        }
        Ui.Button {
          visible: view.list === "done" && !view.searching && view.store && view.store.counts.done > 0
          Layout.alignment: Qt.AlignTop
          iconText: "\uf1f8"
          text: "Clear done"
          foreground: view.foreground
          fontFamily: view.fontFamily
          onClicked: view.store.clearDone()
        }
        Ui.Button {
          Layout.alignment: Qt.AlignTop
          iconText: "\uf002"
          selected: view.searching
          foreground: view.foreground
          fontFamily: view.fontFamily
          tooltipText: "Search everything (Ctrl+K)"
          onClicked: view.send({ type: "search" })
        }
        Ui.Button {
          visible: view.syncClient !== null
          Layout.alignment: Qt.AlignTop
          // A cloud, crossed out while there is no connection.
          iconText: view.syncStatus === "off" || view.syncStatus === "online" ? "\uf0c2" : "\udb80\udd64"
          foreground: view.syncStatus === "refused" || (view.syncClient && view.syncClient.broken && view.syncStatus !== "off") ? view.urgent
            : view.syncStatus === "online" ? view.accent : view.foreground
          fontFamily: view.fontFamily
          tooltipText: view.syncTip
          onClicked: syncBox.open()
        }
        Ui.Button {
          Layout.alignment: Qt.AlignTop
          iconText: "\uf11c"
          foreground: view.foreground
          fontFamily: view.fontFamily
          tooltipText: "Keyboard shortcuts (Ctrl+?)"
          onClicked: view.send({ type: "shortcuts" })
        }
        Ui.Button {
          visible: !view.inWindow
          Layout.alignment: Qt.AlignTop
          iconText: "\uf00d"
          text: "Esc"
          foreground: view.foreground
          fontFamily: view.fontFamily
          onClicked: view.closeRequested()
        }
      }

      Ui.TextField {
        id: searchInput
        Layout.fillWidth: true
        visible: view.searching
        placeholderText: view.inWindow ? "Search areas, projects, and all tasks, also done ones" : "Search all tasks, also done ones"
        foreground: view.foreground
        accent: view.accent
        font.family: view.fontFamily
        font.pixelSize: Style.font.body
        onTextEdited: {
          view.send({ type: "typed" })
          taskList.toTop()
        }
        // Before the field's own keys, so a shortcut never edits the text.
        Keys.onPressed: function(event) {
          if (view.key(event, "search")) event.accepted = true
        }
      }

      NewTask {
        id: newTask
        Layout.fillWidth: true
        visible: !view.searching
        view: view
      }

      Text {
        Layout.fillWidth: true
        visible: !!view.store && view.store.error !== ""
        textFormat: Text.PlainText
        text: view.store ? view.store.error : ""
        wrapMode: Text.Wrap
        color: view.urgent
        font.family: view.fontFamily
        font.pixelSize: Style.font.bodySmall
      }

      TaskList {
        id: taskList
        visible: !view.quickAdd
        Layout.fillWidth: true
        Layout.fillHeight: true
        Layout.preferredHeight: implicitHeight
        Layout.minimumHeight: Style.space(80)
        view: view
        emptyText: view.emptyText
      }
    }

    TaskDetail {
      id: detail
      anchors.fill: layout
      visible: view.taskOpen
      store: view.store
      tall: view.inWindow
      foreground: view.foreground
      background: view.background
      accent: view.accent
      urgent: view.urgent
      fontFamily: view.fontFamily
      shortcutTarget: view
      onBackRequested: view.focusInput()
      onDateRequested: function(field, anchor) {
        view.send({ type: "pickDate", field: field, id: detail.taskId }, anchor)
      }
      onMoveRequested: function(anchor) {
        view.send({ type: "choose", chooser: { mode: "move", target: detail.taskId } }, anchor)
      }
    }

    // Says for a moment where a task went that is not in the list shown.
    Rectangle {
      id: notice
      property var about: null

      function show(what) {
        about = what
        noticeTimer.restart()
      }

      function hide() {
        about = null
      }

      anchors.horizontalCenter: parent.horizontalCenter
      anchors.bottom: parent.bottom
      visible: about !== null
      width: Math.min(parent.width, noticeRow.implicitWidth + Style.spacing.xxl * 2)
      height: noticeRow.implicitHeight + Style.spacing.md * 2
      color: view.background
      border.color: view.border
      border.width: Math.max(1, Style.normalBorderWidth)
      radius: Style.cornerRadius

      Timer {
        id: noticeTimer
        interval: 5000
        onTriggered: notice.hide()
      }

      RowLayout {
        id: noticeRow
        anchors.fill: parent
        anchors.leftMargin: Style.spacing.xxl
        anchors.rightMargin: Style.spacing.xxl
        spacing: Style.spacing.lg

        Text {
          Layout.fillWidth: true
          textFormat: Text.PlainText
          text: notice.about ? notice.about.text : ""
          elide: Text.ElideRight
          color: view.foreground
          font.family: view.fontFamily
          font.pixelSize: Style.font.body
        }
        Ui.Button {
          visible: !!notice.about && notice.about.list !== ""
          text: "Show"
          foreground: view.accent
          fontFamily: view.fontFamily
          onClicked: {
            var about = notice.about
            notice.hide()
            view.send({ type: "show", list: about.list, id: about.id })
          }
        }
      }
    }
  }

  // Dims the list while the sidebar is open over it.
  Rectangle {
    anchors.fill: parent
    visible: view.narrow && view.ui.sidebarShown
    color: Util.alpha(view.background, 0.8)

    MouseArea {
      anchors.fill: parent
      onClicked: view.send({ type: "sidebar" })
    }
  }

  Rectangle {
    anchors.top: parent.top
    anchors.bottom: parent.bottom
    anchors.left: parent.left
    visible: view.sidebarBeside || (view.narrow && view.ui.sidebarShown)
    width: sidebar.width
    color: view.background

    // Keep clicks between the lists from closing it.
    MouseArea { anchors.fill: parent }

    Rectangle {
      anchors.fill: parent
      color: Util.alpha(view.foreground, 0.04)
    }
    Rectangle {
      anchors.top: parent.top
      anchors.bottom: parent.bottom
      anchors.right: parent.right
      width: Math.max(1, Style.normalBorderWidth)
      color: Util.alpha(view.foreground, 0.15)
    }

    Sidebar {
      id: sidebar
      anchors.top: parent.top
      anchors.bottom: parent.bottom
      width: Style.space(view.width < Style.space(900) ? 210 : 240)
      view: view
    }
  }

  Shortcuts {
    id: shortcuts
    anchors.fill: parent
    z: 1
    visible: view.ui.shortcutsShown
    surface: view.surface
    foreground: view.foreground
    background: view.background
    accent: view.accent
    border: view.border
    fontFamily: view.fontFamily
    onCloseRequested: view.focusInput()
  }

  SyncBox {
    id: syncBox
    anchors.fill: parent
    z: 1
    client: view.syncClient
    foreground: view.foreground
    background: view.background
    accent: view.accent
    urgent: view.urgent
    border: view.border
    fontFamily: view.fontFamily
    onCloseRequested: view.focusInput()
  }

  Ui.ConfirmDialog {
    id: question
    anchors.fill: parent
    z: 2
    opened: view.ui.asking !== null
    message: view.ui.asking ? view.ui.asking.text : ""
    cancelText: "Cancel"
    confirmText: view.ui.asking ? view.ui.asking.confirm : ""
    background: view.background
    foreground: view.foreground
    fontFamily: view.fontFamily
    onCanceled: view.send({ type: "answer", yes: false })
    onConfirmed: view.send({ type: "answer", yes: true })
  }

  Chooser {
    id: chooser
    parent: view
    boundsItem: view.popupBounds
    tasks: view.tasks
    icons: view.icons
    foreground: view.foreground
    surface: view.background
    accent: view.accent
    border: view.border
    hoverFill: view.hoverFill
    fontFamily: view.fontFamily
    onChosen: function(key, text) { view.send({ type: "chosen", key: key, text: text }) }
    onClosed: view.popupClosed()
  }

  DatePicker {
    id: picker
    parent: view
    boundsItem: view.popupBounds
    foreground: view.foreground
    surface: view.background
    accent: view.accent
    border: view.border
    hoverFill: view.hoverFill
    fontFamily: view.fontFamily
    onPicked: function(date) {
      view.send({ type: "picked", date: date })
    }
    onClosed: view.popupClosed()
  }

  // An opened task stays open.
  function popupClosed() {
    if (taskOpen) detail.focusDescription()
    else focusInput()
  }
}
