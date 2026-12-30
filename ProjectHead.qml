import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "places.js" as Places

// What is above the tasks of a project: how much of it is done, its due date,
// and its description. Nothing for the other lists.
ColumnLayout {
  id: head

  // The TaskView it belongs to, which has the state, the store, and the colors.
  required property var view
  readonly property var entry: view.place
  readonly property var project: entry && entry.kind === "project" && !view.ui.searching ? entry : null
  readonly property bool done: !!project && project.doneAt !== null
  readonly property var progress: project ? Places.progressOf(view.store.tasks, project.id) : ({ done: 0, total: 0 })
  readonly property var due: project ? Tasks.dueInfo(project.due, view.store.today) : ({ label: "", state: "" })

  // From 0 to 1.
  readonly property real share: progress.total > 0 ? progress.done / progress.total : 0

  readonly property alias notes: notes
  readonly property alias dueButton: dueButton

  visible: project !== null
  spacing: Style.spacing.sm

  RowLayout {
    Layout.fillWidth: true
    Layout.leftMargin: Style.spacing.rowPaddingX
    spacing: Style.spacing.lg

    Text {
      Layout.fillWidth: true
      textFormat: Text.PlainText
      text: head.done ? "Done: " + Tasks.dayHeading(Tasks.dateKey(new Date(head.project.doneAt)), head.view.store.today)
        : head.progress.total === 0 ? "No tasks yet" : head.progress.done + " of " + head.progress.total + " done"
      elide: Text.ElideRight
      color: head.view.dim
      font.family: head.view.fontFamily
      font.pixelSize: Style.font.bodySmall
    }
    Ui.Button {
      id: dueButton
      visible: !head.done || head.due.label !== ""
      enabled: !head.done
      iconText: "\uf073"
      text: head.due.label !== "" ? head.due.label : "Due"
      tooltipText: "Due date of the project"
      fontSize: Style.font.bodySmall
      iconSize: Style.font.body
      verticalPadding: Style.spacing.sm
      foreground: head.done || head.due.label === "" ? head.view.dim : head.due.state === "later" || head.due.state === "soon" ? head.view.foreground : head.view.dueColor(head.due.state)
      fontFamily: head.view.fontFamily
      onClicked: head.view.send({ type: "pickDate", field: "due", id: head.project.id }, dueButton)
    }
    Ui.Button {
      visible: head.done
      iconText: head.view.icons.reopen
      text: "Open again"
      fontSize: Style.font.bodySmall
      iconSize: Style.font.body
      verticalPadding: Style.spacing.sm
      foreground: head.view.foreground
      fontFamily: head.view.fontFamily
      onClicked: head.view.send({ type: "act", action: "reopen", id: head.project.id })
    }
  }

  Description {
    id: notes
    Layout.fillWidth: true
    Layout.preferredHeight: implicitHeight
    quiet: true
    store: head.view.store
    taskId: head.project ? head.project.id : ""
    foreground: head.view.foreground
    background: head.view.background
    accent: head.view.accent
    fontFamily: head.view.fontFamily
    shortcutTarget: head.view
    onLeftUp: head.view.focusInput()
  }
}
