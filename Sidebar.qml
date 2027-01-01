import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "places.js" as Places
import "list.js" as List

// The lists of the window: the fixed ones, the projects without an area, and
// each area with its projects. A project can be dragged to another place,
// also into an area.
Item {
  id: sidebar

  // The TaskView it belongs to, which has the state, the store, and the colors.
  required property var view
  readonly property var tasks: view.tasks
  readonly property var counts: view.store ? view.store.counts : ({})
  readonly property string marked: view.ui.searching ? "" : List.markedList(view.list, tasks)
  readonly property alias newButton: newRow

  readonly property var places: List.sidebarPlaces(tasks, view.ui.folded, view.list)
  readonly property var byKey: {
    var out = {}
    places.forEach(function(p) { out[p.task.id] = p })
    return out
  }
  // The project being dragged: until it is dropped, the rows keep the order
  // they show.
  property string draggedKey: ""

  onByKeyChanged: arrange()
  // The list shown stays in sight, also when keys go through the lists.
  onMarkedChanged: Qt.callLater(reveal)

  function arrange() {
    for (var i = 0; i < placeRows.count; i++) if (placeRows.itemAt(i)) placeRows.itemAt(i).refresh()
    if (draggedKey === "") model.show(places.map(function(p) { return p.task.id }))
  }

  // The row of an area or project, or null.
  function rowFor(id) {
    for (var i = 0; i < placeRows.count; i++) {
      // null while the rows are being made.
      var row = placeRows.itemAt(i)
      if (row && row.key === id) return row
    }
    return null
  }

  function reveal() {
    var row = rowFor(marked)
    var y = row ? row.mapToItem(column, 0, 0).y : 0
    if (!row) flick.contentY = 0
    else if (y < flick.contentY) flick.contentY = Math.max(0, y - Style.space(30))
    else if (y + row.height > flick.contentY + flick.height) flick.contentY = y + row.height - flick.height
  }

  component SidebarRow: Rectangle {
    id: row

    property string list: ""
    property string icon: ""
    property string text: ""
    property bool bold: false
    // At the end of the row: a count or a day.
    property string note: ""
    property color noteColor: sidebar.view.dim
    readonly property bool selected: list !== "" && list === sidebar.marked
    readonly property alias hovered: mouse.containsMouse
    // The pointer is on what covers a part of the row.
    property bool lit: false
    default property alias extra: extras.data

    signal clicked()
    signal menuRequested()

    width: parent ? parent.width : 0
    height: Style.space(30)
    radius: Math.max(2, Style.cornerRadius / 2)
    color: selected ? Util.alpha(sidebar.view.accent, 0.16) : mouse.containsMouse || lit ? sidebar.view.hoverFill : "transparent"

    MouseArea {
      id: mouse
      anchors.fill: parent
      hoverEnabled: true
      acceptedButtons: Qt.LeftButton | Qt.RightButton
      cursorShape: Qt.PointingHandCursor
      onClicked: function(event) {
        if (event.button === Qt.RightButton) row.menuRequested()
        else row.clicked()
      }
    }

    RowLayout {
      anchors.fill: parent
      anchors.leftMargin: Style.spacing.lg
      anchors.rightMargin: Style.spacing.lg
      spacing: Style.spacing.lg

      Item {
        id: extras
        Layout.preferredWidth: Style.space(16)
        Layout.fillHeight: true

        Text {
          anchors.centerIn: parent
          visible: row.icon !== ""
          textFormat: Text.PlainText
          text: row.icon
          color: row.selected ? sidebar.view.accent : sidebar.view.dim
          font.family: sidebar.view.fontFamily
          font.pixelSize: Style.font.title
        }
      }
      Text {
        Layout.fillWidth: true
        textFormat: Text.PlainText
        text: row.text
        elide: Text.ElideRight
        color: sidebar.view.foreground
        font.family: sidebar.view.fontFamily
        font.pixelSize: Style.font.body
        font.bold: row.bold || row.selected
      }
      Text {
        visible: text !== ""
        textFormat: Text.PlainText
        text: row.note
        color: row.noteColor
        font.family: sidebar.view.fontFamily
        font.pixelSize: Style.font.bodySmall
      }
    }
  }

  component ViewRow: SidebarRow {
    icon: sidebar.view.icons[list]
    text: List.TITLES[list]
    onClicked: sidebar.view.send({ type: "list", list: list })
  }

  ColumnLayout {
    anchors.fill: parent
    anchors.margins: Style.spacing.lg
    anchors.topMargin: Style.spacing.panelPadding
    spacing: Style.spacing.lg

    Flickable {
      id: flick
      Layout.fillWidth: true
      Layout.fillHeight: true
      clip: true
      contentWidth: width
      contentHeight: column.implicitHeight
      boundsBehavior: Flickable.StopAtBounds
      ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

      Column {
        id: column
        width: flick.width
        spacing: Style.spacing.xxs

        Repeater {
          // Done is at the bottom.
          model: Places.VIEWS.slice(0, -1)
          delegate: ViewRow {
            required property string modelData
            list: modelData
            note: (modelData === "inbox" || modelData === "focus") && sidebar.counts[modelData] > 0 ? String(sidebar.counts[modelData]) : ""
          }
        }

        Item {
          visible: sidebar.places.length > 0
          width: 1
          height: Style.spacing.lg
        }

        Repeater {
          id: placeRows
          model: KeyedModel { id: model }

          delegate: Item {
            id: place
            required property int index
            required property string key
            property var entry: null
            readonly property var task: entry ? entry.task : null
            readonly property bool isArea: !!task && task.kind === "area"
            readonly property bool open: !!task && task.doneAt === null
            readonly property var progress: task && !isArea ? Places.progressOf(sidebar.tasks, key) : ({ done: 0, total: 0 })
            readonly property var due: task && !isArea ? Tasks.dueInfo(task.due, sidebar.view.store.today) : ({ label: "", state: "" })

            onKeyChanged: {
              sidebar.view.reused(place)
              refresh()
            }
            Component.onCompleted: refresh()

            // Only what changed is worth showing again.
            function refresh() {
              var next = sidebar.byKey[key] || null
              if (!next || !entry || next.task !== entry.task || next.inArea !== entry.inArea || next.folded !== entry.folded) entry = next
            }

            width: column.width
            // An area has some room above it.
            height: row.height + (isArea && index > 0 ? Style.spacing.lg : 0)
            opacity: sidebar.draggedKey === key ? 0.6 : 1

            SidebarRow {
              id: row
              anchors.bottom: parent.bottom
              list: place.key
              text: place.task ? place.task.text : ""
              bold: place.isArea
              lit: grip.containsMouse || grip.pressed
              icon: place.isArea ? (place.entry.folded ? "\uf054" : "\uf078") : ""
              note: place.due.state === "overdue" || place.due.state === "today" ? place.due.label : ""
              noteColor: sidebar.view.dueColor(place.due.state)
              onClicked: sidebar.view.send({ type: "list", list: place.key })
              onMenuRequested: sidebar.view.send({ type: "choose", chooser: { mode: "menu", target: place.key } }, row)

              ProgressRing {
                anchors.centerIn: parent
                visible: !place.isArea
                width: Style.space(14)
                height: width
                progress: place.progress.total > 0 ? place.progress.done / place.progress.total : 0
                color: row.selected ? sidebar.view.accent : sidebar.view.dim
                background: sidebar.view.background
                fontFamily: sidebar.view.fontFamily
              }

              // The arrow folds the area; its name goes to it.
              MouseArea {
                anchors.fill: parent
                anchors.margins: -Style.spacing.sm
                enabled: place.isArea
                visible: enabled
                cursorShape: Qt.PointingHandCursor
                onClicked: sidebar.view.send({ type: "fold", id: place.key })
              }
            }

            Text {
              anchors.verticalCenter: row.verticalCenter
              anchors.left: row.left
              visible: !place.isArea
              opacity: row.hovered || row.lit ? 1 : 0
              textFormat: Text.PlainText
              text: "\udb80\udddb"
              color: grip.containsMouse ? sidebar.view.foreground : sidebar.view.dim
              font.family: sidebar.view.fontFamily
              font.pixelSize: Style.font.body

              MouseArea {
                id: grip
                anchors.fill: parent
                anchors.topMargin: -Style.spacing.md
                anchors.bottomMargin: -Style.spacing.md
                hoverEnabled: true
                preventStealing: true
                cursorShape: Qt.SizeVerCursor
                onPressed: sidebar.draggedKey = place.key
                onPositionChanged: function(mouse) {
                  if (!pressed) return
                  // Past the middle of a neighbour, the two change places.
                  var y = grip.mapToItem(column, mouse.x, mouse.y).y
                  var above = placeRows.itemAt(place.index - 1)
                  var below = placeRows.itemAt(place.index + 1)
                  if (above && y < above.y + above.height / 2) model.shift(place.index, place.index - 1)
                  else if (below && y > below.y + below.height / 2) model.shift(place.index, place.index + 1)
                }
                onReleased: {
                  sidebar.draggedKey = ""
                  if (!sidebar.view.send({ type: "drop", list: Places.SIDEBAR, shown: model.keys(), id: place.key })) sidebar.arrange()
                }
                onCanceled: {
                  sidebar.draggedKey = ""
                  sidebar.arrange()
                }
              }
            }
          }
        }

        Item {
          width: 1
          height: Style.spacing.lg
        }

        SidebarRow {
          id: newRow
          icon: "\uf067"
          text: "New…"
          onClicked: sidebar.view.send({ type: "choose", chooser: { mode: "new" } }, newRow)
        }
      }
    }

    RowLayout {
      Layout.fillWidth: true
      spacing: Style.spacing.xs

      ViewRow {
        list: "done"
        Layout.fillWidth: true
      }
      Ui.Button {
        iconText: "\uf100"
        foreground: sidebar.view.dim
        fontFamily: sidebar.view.fontFamily
        tooltipText: "Hide the sidebar (Ctrl+B)"
        onClicked: sidebar.view.send({ type: "sidebar" })
      }
    }
  }
}
