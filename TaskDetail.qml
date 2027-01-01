import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "places.js" as Places
import "list.js" as List

// One task opened from the list: its place, dates, how often it repeats, and
// its title, checklist, and description, all edited in place. Changes
// save shortly after typing stops and when a field loses focus. An emptied
// title is not saved; it comes back on leaving the field.
FocusScope {
  id: detail

  property var store: null
  property string taskId: ""
  readonly property var task: store && taskId !== "" ? Tasks.findTask(store.tasks, taskId) : null
  readonly property bool done: !!task && task.doneAt !== null

  // Whether the height is given (the window), not made to fit (the drop-down).
  property bool tall: false

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color urgent: Commons.Color.urgent
  property string fontFamily: Style.font.family
  readonly property color dim: Util.alpha(foreground, 0.55)

  // As edited and stored in Description, for the title.
  property bool titleEdited: false
  property string storedTitle: ""

  // Gets the fields' keys before they do, so a shortcut never edits the text.
  property Item shortcutTarget: null

  signal backRequested()
  // field: "start", "due", or "repeat". anchor: the button the date picker hangs from.
  signal dateRequested(string field, Item anchor)
  // anchor: the button the list of places hangs from.
  signal moveRequested(Item anchor)

  readonly property var buttons: ({ start: startButton, due: dueButton, repeat: repeatButton, move: placeButton })

  readonly property bool placed: task !== null && Places.parentOf(Places.containers(store.tasks), task) !== null

  implicitHeight: layout.implicitHeight

  component Choice: Ui.Button {
    bordered: true
    enabled: !detail.done
    foreground: detail.done ? detail.dim : detail.foreground
    fontFamily: detail.fontFamily
    width: Math.min(implicitWidth, choices.width)
  }

  // Shows the task with this id. An empty description has the cursor.
  function show(id) {
    save()
    titleEdited = false
    taskId = id
    storedTitle = task ? task.text : ""
    titleField.text = storedTitle
    descriptionField.focusText()
  }

  function focusDescription() {
    descriptionField.focusText()
  }

  // Also what waits for its field to be left.
  function saveAll() {
    checklist.save(true)
    save()
  }

  function hide() {
    saveAll()
    // Leaving the task drops typing the store refused.
    titleEdited = false
    taskId = ""
  }

  // Saves now instead of after the typing pause, as in Description.
  function save() {
    saveTimer.stop()
    checklist.save()
    descriptionField.save()
    if (!task || !titleEdited) return
    store.edit(taskId, titleField.text, null)
    if (store.error === "") titleEdited = false
    storedTitle = task ? task.text : ""
  }

  function refresh() {
    if (!task) return
    if (!titleEdited && titleField.text !== task.text && (!titleField.activeFocus || task.text !== storedTitle)) {
      var cursor = titleField.cursorPosition
      titleField.text = task.text
      titleField.cursorPosition = Math.min(cursor, titleField.length)
    }
    storedTitle = task.text
  }

  // A task deleted elsewhere closes here. Changes from elsewhere (the other
  // view, the file) show in the fields not being edited.
  onTaskChanged: {
    if (task) refresh()
    else Qt.callLater(forgetDeleted)
  }

  // Not in onTaskChanged: changing taskId there would be a binding loop.
  function forgetDeleted() {
    if (!task) taskId = ""
  }

  Timer {
    id: saveTimer
    interval: 500
    onTriggered: detail.save()
  }

  ColumnLayout {
    id: layout
    anchors.fill: parent
    spacing: Style.spacing.lg

    RowLayout {
      Layout.fillWidth: true
      spacing: Style.spacing.lg

      Ui.Button {
        Layout.alignment: Qt.AlignTop
        iconText: "\uf053"
        text: "Back"
        foreground: detail.foreground
        fontFamily: detail.fontFamily
        tooltipText: "Esc"
        onClicked: detail.backRequested()
      }
      // From the right; what does not fit goes on in the next line.
      Flow {
        id: choices
        Layout.fillWidth: true
        layoutDirection: Qt.RightToLeft
        spacing: Style.spacing.sm

        Choice {
          id: repeatButton
          iconText: "\udb81\udc56"
          text: detail.task && Tasks.repeatLabel(detail.task.repeat) || "Repeat"
          onClicked: detail.dateRequested("repeat", repeatButton)
        }
        Choice {
          id: dueButton
          iconText: "\uf073"
          text: detail.task && detail.task.due ? Tasks.dueInfo(detail.task.due, detail.store.today).label : "Due"
          onClicked: detail.dateRequested("due", dueButton)
        }
        Choice {
          id: startButton
          iconText: "\uf251"
          text: detail.task && Tasks.startOf(detail.task) ? Tasks.startLabel(Tasks.startOf(detail.task), detail.store.today) : "Start"
          onClicked: detail.dateRequested("start", startButton)
        }
        Choice {
          id: placeButton
          iconText: "\uf07b"
          text: detail.placed ? List.placeLabel(detail.store.tasks, detail.task.parent) : detail.task ? List.noPlace(detail.task) : ""
          tooltipText: detail.placed ? List.pathOf(detail.store.tasks, detail.task.parent) + " (Ctrl+L)" : "The area or project it is in (Ctrl+L)"
          onClicked: detail.moveRequested(placeButton)
        }
      }
    }

    // The title is one line: Enter goes on to the description, Tab to the
    // checklist.
    TextBox {
      id: titleField
      Layout.fillWidth: true
      quiet: true
      placeholderText: "Title"
      maximumLength: Tasks.MAX_TEXT_LENGTH
      foreground: detail.done ? detail.dim : detail.foreground
      accent: detail.accent
      font.family: detail.fontFamily
      font.pixelSize: Style.font.heading
      font.bold: true
      font.strikeout: detail.done
      Keys.forwardTo: [detail.shortcutTarget]
      Keys.onReturnPressed: descriptionField.focusText()
      Keys.onEnterPressed: descriptionField.focusText()
      Keys.onTabPressed: checklist.focusAdd()
      onTextChanged: if (activeFocus) {
        detail.titleEdited = true
        saveTimer.restart()
      }
      onActiveFocusChanged: if (!activeFocus) {
        detail.save()
        detail.refresh()
      }
    }

    Text {
      Layout.fillWidth: true
      visible: !!detail.store && detail.store.error !== ""
      textFormat: Text.PlainText
      text: detail.store ? detail.store.error : ""
      wrapMode: Text.Wrap
      color: detail.urgent
      font.family: detail.fontFamily
      font.pixelSize: Style.font.bodySmall
    }

    Checklist {
      id: checklist
      Layout.fillWidth: true
      Layout.fillHeight: true
      store: detail.store
      taskId: detail.taskId
      task: detail.task
      maximumHeight: detail.tall ? detail.height / 2 : Style.space(280)
      foreground: detail.foreground
      background: detail.background
      accent: detail.accent
      urgent: detail.urgent
      fontFamily: detail.fontFamily
      shortcutTarget: detail.shortcutTarget
      onLeftUp: titleField.forceActiveFocus()
      onLeftDown: descriptionField.focusText()
      onTyped: saveTimer.restart()
    }

    Description {
      id: descriptionField
      Layout.fillWidth: true
      Layout.fillHeight: true
      Layout.preferredHeight: Math.max(Style.space(180), implicitHeight)
      Layout.minimumHeight: Style.space(80)
      store: detail.store
      taskId: detail.taskId
      foreground: detail.foreground
      background: detail.background
      accent: detail.accent
      fontFamily: detail.fontFamily
      shortcutTarget: detail.shortcutTarget
      onLeftUp: checklist.focusAdd()
    }
  }
}
