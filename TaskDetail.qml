import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks

// One task opened from the list: its dates, how often it repeats, and its
// title, checklist, and plain-text description, all edited in place. Changes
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

  // Typed in since the last save. Only these fields are saved, so a field
  // nobody typed in never overwrites a change from elsewhere.
  property bool titleEdited: false
  property bool descriptionEdited: false

  // What was stored when the fields last showed or saved it: anything else
  // comes from elsewhere, such as another device.
  property string storedTitle: ""
  property string storedDescription: ""

  // Gets the fields' keys before they do, so a shortcut never edits the text.
  property Item shortcutTarget: null

  signal backRequested()
  // field: "start", "due", or "repeat". anchor: the button the date picker hangs from.
  signal dateRequested(string field, Item anchor)

  implicitHeight: layout.implicitHeight

  // Shows the task with this id, with the cursor at the start of its description.
  function show(id) {
    save()
    forgetTyping()
    taskId = id
    titleField.text = task ? task.text : ""
    descriptionField.text = task ? task.description : ""
    remember()
    descriptionField.cursorPosition = 0
    descriptionField.forceActiveFocus()
  }

  function focusDescription() {
    descriptionField.forceActiveFocus()
  }

  // Also what waits for its field to be left.
  function saveAll() {
    checklist.save(true)
    save()
  }

  function hide() {
    saveAll()
    forgetTyping()
    taskId = ""
  }

  // Saves now instead of after the typing pause. While the store refuses
  // changes (it shows an error), the typed fields stay marked: leaving one
  // keeps what was typed, and a later save writes it once the store can.
  function save() {
    saveTimer.stop()
    checklist.save()
    if (!task || !(titleEdited || descriptionEdited)) return
    store.edit(taskId, titleEdited ? titleField.text : task.text,
               descriptionEdited ? descriptionField.text : task.description)
    if (store.error === "") forgetTyping()
    remember()
  }

  function remember() {
    storedTitle = task ? task.text : ""
    storedDescription = task ? task.description : ""
  }

  // Leaving the task drops typing the store refused.
  function forgetTyping() {
    titleEdited = false
    descriptionEdited = false
  }

  // Shows what is stored in the fields not waiting to be saved. The field
  // with the cursor only follows changes from elsewhere: the store trims what
  // is typed, and that would take away the space before the next word.
  function refresh() {
    if (!task) return
    if (!titleEdited && (!titleField.activeFocus || task.text !== storedTitle)) follow(titleField, task.text)
    if (!descriptionEdited && (!descriptionField.activeFocus || task.description !== storedDescription))
      follow(descriptionField, task.description)
    remember()
  }

  function follow(field, text) {
    if (field.text === text) return
    var cursor = field.cursorPosition
    field.text = text
    field.cursorPosition = Math.min(cursor, text.length)
  }

  function leaveField() {
    save()
    refresh()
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

      Ui.Button {
        iconText: ""
        text: "Back"
        foreground: detail.foreground
        fontFamily: detail.fontFamily
        tooltipText: "Esc"
        onClicked: detail.backRequested()
      }
      Item { Layout.fillWidth: true }
      Ui.Button {
        id: startButton
        iconText: "\uf251"
        text: detail.task && Tasks.startOf(detail.task) ? Tasks.startLabel(Tasks.startOf(detail.task), detail.store.today) : "Start"
        bordered: true
        enabled: !detail.done
        foreground: detail.done ? detail.dim : detail.foreground
        fontFamily: detail.fontFamily
        onClicked: detail.dateRequested("start", startButton)
      }
      Ui.Button {
        id: dueButton
        iconText: "\uf073"
        text: detail.task && detail.task.due ? Tasks.dueInfo(detail.task.due, detail.store.today).label : "Due"
        bordered: true
        enabled: !detail.done
        foreground: detail.done ? detail.dim : detail.foreground
        fontFamily: detail.fontFamily
        onClicked: detail.dateRequested("due", dueButton)
      }
      Ui.Button {
        id: repeatButton
        iconText: "\udb81\udc56"
        text: detail.task && Tasks.repeatLabel(detail.task.repeat) || "Repeat"
        bordered: true
        enabled: !detail.done
        foreground: detail.done ? detail.dim : detail.foreground
        fontFamily: detail.fontFamily
        onClicked: detail.dateRequested("repeat", repeatButton)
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
      Keys.onReturnPressed: descriptionField.forceActiveFocus()
      Keys.onEnterPressed: descriptionField.forceActiveFocus()
      Keys.onTabPressed: checklist.focusAdd()
      onTextChanged: if (activeFocus) {
        detail.titleEdited = true
        saveTimer.restart()
      }
      onActiveFocusChanged: if (!activeFocus) detail.leaveField()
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
      onLeftDown: descriptionField.forceActiveFocus()
      onTyped: saveTimer.restart()
    }

    ScrollView {
      Layout.fillWidth: true
      Layout.fillHeight: true
      Layout.preferredHeight: Math.max(Style.space(180), descriptionField.implicitHeight)
      Layout.minimumHeight: Style.space(80)

      TextBox {
        id: descriptionField
        placeholderText: "Add a description"
        maximumLength: Tasks.MAX_DESCRIPTION_LENGTH
        foreground: detail.foreground
        accent: detail.accent
        font.family: detail.fontFamily
        Keys.forwardTo: [detail.shortcutTarget]
        Keys.onBacktabPressed: checklist.focusAdd()
        onTextChanged: if (activeFocus) {
          detail.descriptionEdited = true
          saveTimer.restart()
        }
        onActiveFocusChanged: if (!activeFocus) detail.leaveField()
      }
    }
  }
}
