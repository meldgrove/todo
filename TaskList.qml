import QtQuick
import QtQuick.Controls
import qs.Commons
import "list.js" as List

// The rows of the list shown, or of what a search found, with the
// description of a project above them. A row can be dragged by its grip to
// another place where the list has an order made by hand.
Flickable {
  id: list

  // The TaskView it belongs to, which has the rows, the state, and the colors.
  required property var view
  readonly property var rows: view.rows
  readonly property alias head: head
  // What an empty list says.
  property string emptyText: ""

  readonly property bool movable: view.store !== null && List.orderedBy(view.shown, view.store.tasks) !== ""
  readonly property var byKey: {
    var out = {}
    rows.forEach(function(r) { out[r.key] = r })
    return out
  }
  // The row being dragged: until it is dropped, the rows keep the order they
  // show.
  property string draggedKey: ""
  // Where the pointer is while dragging, in the visible part.
  property real pointerY: 0

  implicitHeight: column.implicitHeight
  clip: true
  contentWidth: width
  contentHeight: column.implicitHeight
  boundsBehavior: Flickable.StopAtBounds
  ScrollBar.vertical: ScrollBar { id: scrollBar; policy: ScrollBar.AsNeeded }

  // When the list scrolls, the scroll bar gets its own strip instead of
  // covering the stars and bins. Mirrored, it is on the left.
  readonly property real scrollStrip: contentHeight > height ? scrollBar.width + Style.spacing.xs : 0

  // Not on rows: a new row looks itself up in byKey.
  onByKeyChanged: arrange()
  Component.onCompleted: arrange()

  function arrange() {
    if (draggedKey === "") model.show(rows.map(function(r) { return r.key }))
  }

  // The row with this id, or null.
  function rowFor(id) {
    for (var i = 0; i < items.count; i++) if (items.itemAt(i).key === id) return items.itemAt(i)
    return null
  }

  // Scrolls so that the row with this id is visible, with what is above it
  // when it is above the visible part.
  function reveal(id) {
    var row = rowFor(id)
    if (!row) return
    if (row.y < contentY) contentY = row.y <= head.height + Style.space(60) ? 0 : row.y - Style.space(30)
    else if (row.y + row.height > contentY + height)
      contentY = Math.max(0, Math.min(contentHeight - height, row.y + row.height - height + Style.spacing.lg))
  }

  // Past the middle of a neighbour, the two change places, where the rules
  // let the row go.
  function drag() {
    var keys = model.keys()
    var from = keys.indexOf(draggedKey)
    var y = contentY + pointerY
    var above = items.itemAt(from - 1)
    var below = items.itemAt(from + 1)
    var to = above && y < above.y + above.height / 2 ? from - 1 : below && y > below.y + below.height / 2 ? from + 1 : from
    if (to === from) return
    var shown = keys.map(function(k) { return list.byKey[k] })
    // Changed elsewhere meanwhile.
    if (shown.indexOf(undefined) >= 0) return
    if (List.slot(shown, draggedKey, to, view.list).to === to) model.move(from, to, 1)
  }

  function drop() {
    var key = draggedKey
    // The list may have changed elsewhere since the drag began.
    var to = List.dropIndex(model.keys(), rows.map(function(r) { return r.key }), key)
    draggedKey = ""
    if (!view.send({ type: "drop", id: key, to: to })) arrange()
  }

  // Near an edge, the list scrolls along.
  Timer {
    running: list.draggedKey !== ""
    repeat: true
    interval: 16
    onTriggered: {
      var edge = Style.space(30)
      var speed = list.pointerY < edge ? list.pointerY - edge : Math.max(0, list.pointerY - (list.height - edge))
      if (speed === 0) return
      list.contentY = Math.max(0, Math.min(Math.max(0, list.contentHeight - list.height), list.contentY + speed / 3))
      list.drag()
    }
  }

  Column {
    id: column
    x: LayoutMirroring.enabled ? list.scrollStrip : 0
    width: list.width - list.scrollStrip
    spacing: Style.spacing.xxs

    ProjectHead {
      id: head
      width: parent.width
      view: list.view
    }

    Repeater {
      id: items
      model: KeyedModel { id: model }

      delegate: Loader {
        id: entry
        required property int index
        required property string key
        readonly property var row: list.byKey[key] || null
        width: column.width
        // A key keeps its kind, so the row stays the same item.
        Component.onCompleted: sourceComponent = row && row.kind === "task" ? taskRow : sectionRow

        Component {
          id: sectionRow
          SectionRow {
            view: list.view
            row: entry.row
            first: entry.index === 0
          }
        }
        Component {
          id: taskRow
          TaskRow {
            id: task
            view: list.view
            row: entry.row
            movable: list.movable
            dragged: list.draggedKey === entry.key
            onGripPressed: list.draggedKey = entry.key
            onGripMoved: function(y) {
              list.pointerY = task.mapToItem(list, 0, y).y
              list.drag()
            }
            onGripReleased: list.drop()
            onGripCanceled: {
              list.draggedKey = ""
              list.arrange()
            }
          }
        }
      }
    }
  }

  // In the visible part, below the description of a project.
  Text {
    parent: list
    anchors.horizontalCenter: parent.horizontalCenter
    y: Math.max(head.height + Style.space(20), (parent.height - height) / 2)
    width: parent.width
    horizontalAlignment: Text.AlignHCenter
    wrapMode: Text.Wrap
    visible: list.rows.length === 0 && !!list.view.store && list.view.store.ready
    textFormat: Text.PlainText
    text: list.emptyText
    color: list.view.dim
    font.family: list.view.fontFamily
    font.pixelSize: Style.font.subtitle
  }
}
