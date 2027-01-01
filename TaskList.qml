import QtQuick
import QtQuick.Controls
import qs.Commons
import "places.js" as Places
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

  readonly property bool movable: view.store !== null && List.movable(view.shown, view.tasks)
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

  // Only the rows in the visible part and a little around it are items, also
  // of a list of thousands. The others are only heights, so that the list is as
  // high as with all of them, and each row is where it would be.
  //
  // All rows by key, in the order they show.
  property var keys: []
  // Those that are items: from first up to, but without, end.
  property int first: 0
  property int end: 0
  // The heights the rows had as items, by key, and the lowest of each kind of
  // row (shapeOf), which is likely for those that have not been one.
  property var heights: ({})
  property var usual: ({})
  // Where each row begins below the head, then where the next one would.
  property var tops: [0]
  // The row that reveal() scrolled to, until the heights around it are known.
  property string target: ""

  readonly property real spacing: Style.spacing.xxs
  readonly property real around: Style.space(120)
  // Where the rows begin.
  readonly property real rowsY: head.visible ? head.height + spacing : 0

  implicitHeight: contentHeight
  clip: true
  contentWidth: width
  boundsBehavior: Flickable.StopAtBounds
  ScrollBar.vertical: ScrollBar { id: scrollBar; policy: ScrollBar.AsNeeded }

  // When the list scrolls, the scroll bar gets its own strip instead of
  // covering the stars and bins. Mirrored, it is on the left.
  readonly property real scrollStrip: contentHeight > height ? scrollBar.width + Style.spacing.xs : 0

  // Not on rows: a new row looks itself up in byKey.
  onByKeyChanged: arrange()
  Component.onCompleted: arrange()
  onContentYChanged: update()
  onHeightChanged: update()
  onRowsYChanged: {
    fit()
    update()
  }
  onMovementStarted: target = ""

  function arrange() {
    for (var i = 0; i < items.count; i++) if (items.itemAt(i)) items.itemAt(i).refresh()
    if (draggedKey !== "" && byKey[draggedKey]) return
    // The row being dragged can be gone, changed elsewhere meanwhile.
    draggedKey = ""
    keys = rows.map(function(r) { return r.key })
    place()
    update()
  }

  function shapeOf(row) {
    return row.kind !== "task" ? row.kind + (row.day && row.count === 0 ? " quiet" : "")
      : (row.task.doneAt !== null ? "done" : "open") + (view.searching ? " found" : "")
  }

  function heightOf(key) {
    var row = byKey[key]
    return heights[key] || (row && usual[shapeOf(row)]) || Style.space(38)
  }

  // Works out where the rows are, from their heights.
  function place() {
    var next = [0]
    var y = 0
    for (var n = 0; n < keys.length; n++) next.push(y += heightOf(keys[n]) + spacing)
    tops = next
    fit()
    if (target !== "") aim()
  }

  // Not a binding: a new height can bring the scroll bar, which makes the rows
  // narrower and so higher.
  function fit() {
    contentHeight = Math.max(0, rowsY + tops[tops.length - 1] - spacing)
  }

  // Making rows items changes heights, and those which rows are to see. So
  // whatever happens meanwhile waits for the next round.
  property bool updating: false
  property bool again: false

  function update() {
    again = true
    if (updating) return
    updating = true
    for (var round = 0; again && round < 5; round++) {
      again = false
      showRows()
      if (measure()) again = true
    }
    updating = false
    // Not likely, but it must come to an end.
    if (again) Qt.callLater(update)
  }

  // Takes over the heights of the items. When those above the visible part are
  // not as thought, the list scrolls along, so what is visible stays where it
  // is. Returns whether anything changed.
  function measure() {
    var changed = false
    for (var i = 0; i < items.count; i++) {
      var item = items.itemAt(i)
      if (!item || item.height <= 0 || heights[item.key] === item.height || !byKey[item.key]) continue
      heights[item.key] = item.height
      var shape = shapeOf(byKey[item.key])
      if (!(usual[shape] <= item.height)) usual[shape] = item.height
      changed = true
    }
    if (!changed) return false
    var seen = contentY > rowsY ? rowAt(contentY - rowsY) : -1
    var was = tops[seen]
    place()
    if (seen >= 0 && target === "" && tops[seen] !== was) contentY += tops[seen] - was
    return true
  }

  // The height of an item changed. Above the visible part, that must not wait
  // for the next frame.
  function measured(item) {
    if (updating) return
    if (contentY > rowsY && column.y + item.y < contentY) update()
    else Qt.callLater(update)
  }

  // The row at this place below the head, the first or the last one beyond.
  function rowAt(y) {
    var low = 0
    var high = Math.max(0, keys.length - 1)
    while (low < high) {
      var middle = Math.ceil((low + high) / 2)
      if (tops[middle] <= y) low = middle
      else high = middle - 1
    }
    return low
  }

  // Makes the rows in the visible part, and a little around it, items.
  function showRows() {
    var top = contentY - rowsY
    var from = rowAt(top - around)
    var to = keys.length === 0 ? 0 : rowAt(top + height + around) + 1
    // The pointer holds on to the row it drags.
    var dragged = draggedKey === "" ? -1 : keys.indexOf(draggedKey)
    if (dragged >= 0) {
      from = Math.min(from, dragged)
      to = Math.max(to, dragged + 1)
    }
    first = from
    end = to
    model.show(keys.slice(from, to))
  }

  // Another width breaks titles elsewhere.
  function forgetHeights() {
    heights = {}
    usual = {}
    Qt.callLater(update)
  }

  // The row with this id, or null. It is scrolled to when it is not an item.
  function rowFor(id) {
    var n = keys.indexOf(id)
    if (n >= 0 && (n < first || n >= end)) reveal(id)
    return n < 0 ? null : items.itemAt(n - first)
  }

  // Scrolls so that the row with this id is visible, with what is above it
  // when it is above the visible part.
  function reveal(id) {
    target = id
    aim()
    settled.restart()
  }

  function toTop() {
    target = ""
    contentY = 0
  }

  function aim() {
    var n = keys.indexOf(target)
    if (n < 0) return
    var y = rowsY + tops[n]
    var below = y + heightOf(target)
    if (y < contentY) contentY = y <= head.height + Style.space(60) ? 0 : y - Style.space(30)
    else if (below > contentY + height)
      contentY = Math.max(0, Math.min(contentHeight - height, below - height + Style.spacing.lg))
  }

  // The rows around the target are items by then, with their heights.
  Timer {
    id: settled
    interval: 200
    onTriggered: list.target = ""
  }

  // Past the middle of a neighbour, the two change places, where the rules
  // let the row go.
  function drag() {
    var from = keys.indexOf(draggedKey)
    if (from < 0) return
    var y = contentY + pointerY - column.y
    var above = items.itemAt(from - 1 - first)
    var below = items.itemAt(from + 1 - first)
    var to = above && y < above.y + above.height / 2 ? from - 1 : below && y > below.y + below.height / 2 ? from + 1 : from
    if (to === from) return
    var row = byKey[draggedKey]
    var other = byKey[keys[to]]
    // Either may be gone, changed elsewhere meanwhile.
    if (!row || !other || other.kind === "header" || !Places.mayPass(row.task, other.task)) return
    var next = keys.slice()
    next.splice(to, 0, next.splice(from, 1)[0])
    keys = next
    model.shift(from - first, to - first)
    place()
    update()
  }

  function drop() {
    var key = draggedKey
    if (key === "") return
    draggedKey = ""
    if (!view.send({ type: "drop", list: view.list, shown: keys, id: key })) arrange()
  }

  // Near an edge, the list scrolls along, but not away from the row, which
  // cannot go everywhere.
  Timer {
    running: list.draggedKey !== ""
    repeat: true
    interval: 16
    onTriggered: {
      var edge = Style.space(30)
      var speed = list.pointerY < edge ? list.pointerY - edge : Math.max(0, list.pointerY - (list.height - edge))
      if (speed === 0) return
      var n = list.keys.indexOf(list.draggedKey)
      var top = list.rowsY + list.tops[n]
      var next = list.contentY + speed / 3
      next = speed > 0 ? Math.min(next, Math.max(list.contentY, top)) : Math.max(next, Math.min(list.contentY, top + list.heightOf(list.draggedKey) - list.height))
      list.contentY = Math.max(0, Math.min(Math.max(0, list.contentHeight - list.height), next))
      list.drag()
    }
  }

  ProjectHead {
    id: head
    x: column.x
    width: column.width
    view: list.view
  }

  Column {
    id: column
    x: LayoutMirroring.enabled ? list.scrollStrip : 0
    y: list.rowsY + (list.tops[list.first] || 0)
    width: list.width - list.scrollStrip
    spacing: list.spacing
    onWidthChanged: list.forgetHeights()

    Repeater {
      id: items
      model: KeyedModel { id: model }

      delegate: Loader {
        id: entry
        required property int index
        required property string key
        property var row: null
        width: column.width
        onHeightChanged: list.measured(entry)
        onKeyChanged: {
          list.view.reused(entry)
          refresh()
        }
        Component.onCompleted: refresh()

        // Only what changed is worth showing again. A row that is gone stays
        // as it was until its item goes or is used for another one.
        function refresh() {
          var next = list.byKey[key]
          if (!next || (row && ["kind", "key", "task", "title", "count", "day", "place"].every(function(f) { return next[f] === row[f] }))) return
          var kind = next.kind === "task" ? taskRow : sectionRow
          if (sourceComponent !== kind) sourceComponent = null
          row = next
          sourceComponent = kind
        }

        Component {
          id: sectionRow
          SectionRow {
            view: list.view
            row: entry.row
            first: list.first + entry.index === 0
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
              if (list.draggedKey === "") return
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
