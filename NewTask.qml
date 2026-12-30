import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "list.js" as List

// The typed task: the field for its title, its star, dates, and place, which
// already show what the list sets, and its description.
ColumnLayout {
  id: box

  // The TaskView it belongs to, which has the state, the store, and the colors.
  required property var view
  readonly property var tasks: view.store ? view.store.tasks : []
  readonly property string today: view.store ? view.store.today : ""
  // With what the list shown sets.
  readonly property var draft: List.typedTask(view.ui, view.surface, tasks, today)

  readonly property alias input: input
  readonly property alias description: newDescription
  // What the date picker and the chooser hang from.
  readonly property var buttons: ({ start: startButton, due: dueButton, repeat: repeatButton, move: placeButton })

  spacing: Style.spacing.md

  component Choice: Ui.Button {
    bordered: true
    foreground: box.view.foreground
    fontFamily: box.view.fontFamily
    fontSize: Style.font.bodySmall
    iconSize: Style.font.body
    verticalPadding: Style.spacing.sm
    width: Math.min(implicitWidth, choices.width)
  }

  RowLayout {
    Layout.fillWidth: true
    spacing: Style.spacing.controlGap

    Ui.TextField {
      id: input
      Layout.fillWidth: true
      focus: true
      placeholderText: "Add a task, press Enter. Tab adds a description."
      foreground: box.view.foreground
      accent: box.view.accent
      font.family: box.view.fontFamily
      font.pixelSize: Style.font.body
      maximumLength: Tasks.MAX_TEXT_LENGTH
      onAccepted: box.view.submit()
      onTextEdited: box.view.send({ type: "typed" })
      // Before the field's own keys, so a shortcut never edits the text.
      Keys.onPressed: function(event) {
        if (box.view.key(event, "title")) event.accepted = true
      }
      Keys.onTabPressed: box.view.send({ type: "describe" })
    }
    Ui.Button {
      iconText: "\uf067"
      text: "Add"
      bordered: true
      foreground: box.view.foreground
      fontFamily: box.view.fontFamily
      onClicked: box.view.submit()
    }
  }

  Flow {
    id: choices
    Layout.fillWidth: true
    spacing: Style.spacing.sm

    Choice {
      iconText: box.draft.starred ? "\uf005" : "\uf006"
      selected: box.draft.starred
      tooltipText: "Star (Ctrl+F)"
      onClicked: box.view.send({ type: "starNew" })
    }
    Choice {
      id: startButton
      iconText: "\uf251"
      text: box.draft.start ? Tasks.startLabel(box.draft.start, box.today) : "Start"
      selected: box.draft.start !== ""
      tooltipText: "Start date (Ctrl+S): not in Focus before"
      onClicked: box.view.send({ type: "pickDate", field: "start", id: "" }, startButton)
    }
    Choice {
      id: dueButton
      iconText: "\uf073"
      text: box.draft.due ? Tasks.dueInfo(box.draft.due, box.today).label : "Due"
      selected: box.draft.due !== ""
      tooltipText: "Due date (Ctrl+D)"
      onClicked: box.view.send({ type: "pickDate", field: "due", id: "" }, dueButton)
    }
    Choice {
      id: repeatButton
      iconText: "\udb81\udc56"
      text: Tasks.repeatLabel(box.draft.repeat)
      selected: box.draft.repeat !== ""
      tooltipText: "Repeat (Ctrl+R)"
      onClicked: box.view.send({ type: "pickDate", field: "repeat", id: "" }, repeatButton)
    }
    Choice {
      id: placeButton
      readonly property bool placed: box.draft.parent !== ""
      iconText: box.view.icons[!placed && text === "Inbox" ? "inbox" : "place"]
      text: placed ? List.placeLabel(box.tasks, box.draft.parent) : List.noPlace(box.draft)
      selected: placed
      tooltipText: placed ? List.pathOf(box.tasks, box.draft.parent) + " (Ctrl+L)" : "The area or project it goes into (Ctrl+L)"
      onClicked: box.view.send({ type: "choose", chooser: { mode: "move", target: "" } }, placeButton)
    }
  }

  // Enter starts a new line here; Ctrl+Enter adds the task. Closes again
  // when left empty.
  ScrollView {
    Layout.fillWidth: true
    Layout.preferredHeight: Math.min(Math.max(newDescription.implicitHeight, Style.space(64)), Style.space(160))
    visible: box.view.ui.describing

    TextBox {
      id: newDescription
      placeholderText: "Description. Ctrl+Enter adds the task."
      maximumLength: Tasks.MAX_DESCRIPTION_LENGTH
      foreground: box.view.foreground
      accent: box.view.accent
      font.family: box.view.fontFamily
      // Shortcuts first, as in the title field.
      Keys.forwardTo: [box.view]
      Keys.onReturnPressed: function(event) {
        if (event.modifiers & Qt.ControlModifier) box.view.submit()
        else event.accepted = false
      }
      Keys.onEnterPressed: function(event) {
        if (event.modifiers & Qt.ControlModifier) box.view.submit()
        else event.accepted = false
      }
      Keys.onBacktabPressed: input.forceActiveFocus()
      // Typing unselects the task, as in the title field.
      onTextChanged: if (activeFocus) box.view.send({ type: "typed" })
      onActiveFocusChanged: if (!activeFocus) box.view.send({ type: "descriptionLeft", empty: text === "" })
    }
  }
}
