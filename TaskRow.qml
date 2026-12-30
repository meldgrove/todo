import QtQuick
import QtQuick.Layouts
import qs.Commons
import "tasks.js" as Tasks
import "places.js" as Places
import "list.js" as List
import "markdown.js" as Markdown

// A task in the list, or an area or a project in the list of its area, under
// Done, or in a search. What shows only on hover keeps its room, so nothing
// moves under the pointer.
Rectangle {
  id: rowItem

  // The TaskView it belongs to, which has the state, the store, and the colors.
  required property var view
  property var row: null
  // The rows can be ordered by hand: the grip shows on hover.
  property bool movable: false
  property bool dragged: false

  readonly property var task: row ? row.task : null
  readonly property bool isTask: !!task && task.kind === null
  readonly property bool isProject: !!task && task.kind === "project"
  readonly property bool done: !!task && task.doneAt !== null
  readonly property var due: task ? Tasks.dueInfo(task.due, view.store.today) : ({ label: "", state: "" })
  // Once a task has started, only its due date matters. In Upcoming, it may be
  // below the day it starts.
  readonly property string startsLater: task && Tasks.startsLater(task, view.store.today) && !belowStart ? Tasks.startLabel(task.start, view.store.today) : ""
  readonly property bool belowStart: view.list === "upcoming" && !view.searching && Tasks.plannedDay(task) === task.start
    && Tasks.daysBetween(view.store.today, task.start) <= 7
  readonly property bool selected: !!task && task.id === view.ui.selectedId
  readonly property var progress: isProject ? Places.progressOf(view.store.tasks, task.id) : ({ done: 0, total: 0 })
  readonly property string note: row ? List.placeNote(row, view.shown, view.store.tasks) : ""
  // The note goes below the title where there is little room.
  readonly property bool tight: width < Style.space(480)

  signal gripPressed()
  // y: in this row.
  signal gripMoved(real y)
  signal gripReleased()
  signal gripCanceled()

  implicitHeight: Math.max(Style.space(38), content.implicitHeight + Style.spacing.md * 2)
  radius: Math.max(2, Style.cornerRadius / 2)
  color: selected ? Util.alpha(view.accent, 0.12) : (hover.hovered || dragged ? view.hoverFill : "transparent")
  border.width: selected ? 1 : 0
  border.color: view.accent
  opacity: dragged ? 0.7 : 1

  component Note: Text {
    textFormat: Text.PlainText
    color: rowItem.view.dim
    font.family: rowItem.view.fontFamily
    font.pixelSize: Style.font.caption
  }

  HoverHandler { id: hover }

  // A click on the row, not on one of its buttons, opens the task. It
  // also selects it, so Ctrl+D and Ctrl+F act on it after Back.
  MouseArea {
    anchors.fill: parent
    cursorShape: Qt.PointingHandCursor
    acceptedButtons: Qt.LeftButton | Qt.RightButton
    onClicked: function(event) {
      if (event.button === Qt.LeftButton) rowItem.view.send({ type: "open", id: rowItem.task.id })
      else if (!rowItem.isTask) rowItem.view.send({ type: "choose", chooser: { mode: "menu", target: rowItem.task.id } }, rowItem)
    }
  }

  // Left of the check box, where there is room anyway.
  Text {
    anchors.verticalCenter: parent.verticalCenter
    x: Math.round((Style.spacing.rowPaddingX - width) / 2)
    visible: rowItem.movable
    opacity: hover.hovered || grip.pressed ? 1 : 0
    textFormat: Text.PlainText
    text: "\udb80\udddb"
    color: grip.containsMouse ? rowItem.view.foreground : rowItem.view.dim
    font.family: rowItem.view.fontFamily
    font.pixelSize: Style.font.body

    MouseArea {
      id: grip
      anchors.fill: parent
      anchors.topMargin: -Style.spacing.lg
      anchors.bottomMargin: -Style.spacing.lg
      anchors.leftMargin: -Style.spacing.sm
      hoverEnabled: true
      preventStealing: true
      cursorShape: Qt.SizeVerCursor
      onPressed: rowItem.gripPressed()
      onPositionChanged: function(mouse) { if (pressed) rowItem.gripMoved(mapToItem(rowItem, mouse.x, mouse.y).y) }
      onReleased: rowItem.gripReleased()
      onCanceled: rowItem.gripCanceled()
    }
  }

  RowLayout {
    id: content
    anchors.fill: parent
    anchors.leftMargin: Style.spacing.rowPaddingX
    anchors.rightMargin: Style.spacing.md
    spacing: Style.spacing.lg

    Item {
      Layout.alignment: Qt.AlignVCenter
      implicitWidth: Style.space(18)
      implicitHeight: Style.space(18)

      Rectangle {
        anchors.fill: parent
        visible: rowItem.isTask
        radius: Math.max(2, Style.cornerRadius / 3)
        color: rowItem.done ? rowItem.view.accent : (checkMouse.containsMouse ? Util.alpha(rowItem.view.accent, 0.2) : "transparent")
        border.width: 1
        border.color: rowItem.done || checkMouse.containsMouse ? rowItem.view.accent : rowItem.view.dim

        Note {
          anchors.centerIn: parent
          visible: rowItem.done
          text: "\uf00c"
          color: rowItem.view.background
        }
      }
      ProgressRing {
        anchors.fill: parent
        visible: rowItem.isProject
        progress: rowItem.progress.total > 0 ? rowItem.progress.done / rowItem.progress.total : 0
        done: rowItem.done
        color: rowItem.done || checkMouse.containsMouse ? rowItem.view.accent : rowItem.view.dim
        background: rowItem.view.background
        fontFamily: rowItem.view.fontFamily
      }
      Text {
        anchors.centerIn: parent
        visible: !rowItem.isTask && !rowItem.isProject
        textFormat: Text.PlainText
        text: rowItem.view.icons.area
        color: rowItem.view.dim
        font.family: rowItem.view.fontFamily
        font.pixelSize: Style.font.title
      }

      MouseArea {
        id: checkMouse
        anchors.fill: parent
        anchors.margins: -Style.spacing.sm
        // The grip is next to it.
        anchors.leftMargin: 0
        enabled: rowItem.isTask || rowItem.isProject
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: {
          if (rowItem.isProject) rowItem.view.send({ type: "act", action: rowItem.done ? "reopen" : "finish", id: rowItem.task.id })
          else rowItem.view.store.setDone(rowItem.task.id, !rowItem.done)
        }
      }
    }

    ColumnLayout {
      Layout.fillWidth: true
      Layout.alignment: Qt.AlignVCenter
      spacing: Style.spacing.xxs

      RowLayout {
        Layout.fillWidth: true
        spacing: Style.spacing.xl

        Text {
          Layout.fillWidth: true
          Layout.preferredWidth: Math.ceil(implicitWidth)
          Layout.maximumWidth: Layout.preferredWidth
          textFormat: Text.PlainText
          text: rowItem.task ? rowItem.task.text : ""
          wrapMode: Text.Wrap
          color: rowItem.done ? rowItem.view.dim : rowItem.view.foreground
          font.family: rowItem.view.fontFamily
          font.pixelSize: Style.font.body
          font.bold: !!rowItem.task && !rowItem.isTask
          font.strikeout: rowItem.done
        }
        // The area or project it is in.
        Note {
          Layout.maximumWidth: rowItem.width * 0.3
          visible: !rowItem.tight && rowItem.note !== ""
          text: rowItem.note
          elide: Text.ElideRight
        }
        Item {
          Layout.fillWidth: true
          Layout.preferredWidth: 0
        }
      }
      // Where the words are, when not in the title.
      Note {
        Layout.fillWidth: true
        visible: text !== ""
        text: rowItem.view.ui.searching && rowItem.task ? Tasks.searchExcerpt(rowItem.task, rowItem.view.query, Markdown.plain) : ""
        elide: Text.ElideRight
      }
      Note {
        visible: rowItem.done
        text: !rowItem.done ? "" : rowItem.view.ui.searching ? "Done: " + Tasks.dayHeading(Tasks.dateKey(new Date(rowItem.task.doneAt)), rowItem.view.store.today)
          : "Done at " + Tasks.timeOfDay(rowItem.task.doneAt)
      }
      Note {
        Layout.fillWidth: true
        visible: rowItem.tight && rowItem.note !== ""
        text: rowItem.note
        elide: Text.ElideRight
      }
    }

    // How much of the checklist or the project is done.
    Note {
      Layout.alignment: Qt.AlignVCenter
      visible: text !== ""
      text: rowItem.isTask ? Tasks.progress(rowItem.task) : rowItem.progress.total > 0 ? rowItem.progress.done + "/" + rowItem.progress.total : ""
    }

    // Start date while it is ahead: click to change. Open tasks without
    // one show the hourglass on hover.
    Note {
      id: startChip
      Layout.alignment: Qt.AlignVCenter
      visible: rowItem.isTask && !rowItem.done
      opacity: rowItem.startsLater !== "" || hover.hovered ? 1 : 0
      text: "\uf251" + (rowItem.startsLater !== "" ? " " + rowItem.startsLater : "")
      color: startMouse.containsMouse ? rowItem.view.foreground : rowItem.view.dim

      MouseArea {
        id: startMouse
        anchors.fill: parent
        anchors.margins: -Style.spacing.sm
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: rowItem.view.send({ type: "pickDate", field: "start", id: rowItem.task.id }, startChip)
      }
    }

    // Repeats: click to change.
    Note {
      id: repeatIcon
      Layout.alignment: Qt.AlignVCenter
      visible: !rowItem.done && !!rowItem.task && rowItem.task.repeat !== null
      text: "\udb81\udc56"
      color: repeatMouse.containsMouse ? rowItem.view.foreground : rowItem.view.dim

      MouseArea {
        id: repeatMouse
        anchors.fill: parent
        anchors.margins: -Style.spacing.sm
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: rowItem.view.send({ type: "pickDate", field: "repeat", id: rowItem.task.id }, repeatIcon)
      }
    }

    // Due date: click to change. Open ones without a date show the calendar
    // icon on hover.
    Rectangle {
      id: dueChip
      Layout.alignment: Qt.AlignVCenter
      visible: rowItem.due.label !== "" || (!rowItem.done && (rowItem.isTask || rowItem.isProject))
      opacity: rowItem.due.label !== "" || hover.hovered ? 1 : 0
      implicitWidth: dueText.implicitWidth + Style.spacing.md * 2
      implicitHeight: dueText.implicitHeight + Style.spacing.xs * 2
      radius: Math.max(2, Style.cornerRadius / 2)
      color: dueMouse.containsMouse ? Util.alpha(rowItem.view.accent, 0.15) : "transparent"
      border.width: !rowItem.done && (rowItem.due.state === "overdue" || rowItem.due.state === "today") ? 1 : 0
      border.color: rowItem.view.dueColor(rowItem.due.state)

      Note {
        id: dueText
        anchors.centerIn: parent
        text: "\uf073" + (rowItem.due.label !== "" ? " " + rowItem.due.label : "")
        color: rowItem.done ? rowItem.view.dim : rowItem.view.dueColor(rowItem.due.state)
      }

      MouseArea {
        id: dueMouse
        anchors.fill: parent
        enabled: !rowItem.done
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: rowItem.view.send({ type: "pickDate", field: "due", id: rowItem.task.id }, dueChip)
      }
    }

    // A project has its menu where a task has its star.
    Text {
      Layout.alignment: Qt.AlignVCenter
      Layout.preferredWidth: Style.space(14)
      horizontalAlignment: Text.AlignHCenter
      visible: !rowItem.isTask || !rowItem.done || rowItem.task.starred
      textFormat: Text.PlainText
      text: !rowItem.isTask ? rowItem.view.icons.menu : rowItem.task.starred ? "\uf005" : "\uf006"
      color: rowItem.isTask && rowItem.task.starred ? rowItem.view.accent
        : starMouse.containsMouse ? rowItem.view.foreground : Util.alpha(rowItem.view.foreground, hover.hovered ? 0.55 : 0.25)
      font.family: rowItem.view.fontFamily
      font.pixelSize: Style.font.subtitle

      MouseArea {
        id: starMouse
        anchors.fill: parent
        anchors.margins: -Style.spacing.sm
        enabled: !rowItem.isTask || !rowItem.done
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: {
          if (rowItem.isTask) rowItem.view.store.toggleStar(rowItem.task.id)
          else rowItem.view.send({ type: "choose", chooser: { mode: "menu", target: rowItem.task.id } }, parent)
        }
      }
    }

    Text {
      Layout.alignment: Qt.AlignVCenter
      // Projects are deleted from their menu.
      opacity: rowItem.isTask && hover.hovered ? 1 : 0
      textFormat: Text.PlainText
      text: "\uf1f8"
      color: trashMouse.containsMouse ? rowItem.view.urgent : rowItem.view.dim
      font.family: rowItem.view.fontFamily
      font.pixelSize: Style.font.body

      MouseArea {
        id: trashMouse
        anchors.fill: parent
        anchors.margins: -Style.spacing.sm
        enabled: rowItem.isTask
        hoverEnabled: true
        cursorShape: Qt.PointingHandCursor
        onClicked: rowItem.view.store.remove(rowItem.task.id)
      }
    }
  }
}
