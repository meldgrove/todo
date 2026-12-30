import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import "tasks.js" as Tasks

// The checklist of the opened task: its items, each edited in place, and a
// field that adds more. It scrolls when it is higher than maximumHeight. An
// emptied item is removed on leaving it.
Flickable {
  id: list

  property var store: null
  property string taskId: ""
  property var task: null
  property real maximumHeight: Style.space(280)

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color urgent: Commons.Color.urgent
  property string fontFamily: Style.font.family
  readonly property color dim: Util.alpha(foreground, 0.55)

  // Gets the fields' keys before they do, as in TaskDetail.
  property Item shortcutTarget: null

  readonly property var items: task ? Tasks.itemsOf(task) : []
  readonly property bool full: items.length >= Tasks.MAX_ITEMS
  // The row being dragged to another place: until it is dropped, the rows
  // keep the order they show.
  property string draggedId: ""

  // The cursor went past the first or the last field.
  signal leftUp()
  signal leftDown()
  // Something was typed that save() has not saved.
  signal typed()

  implicitHeight: column.implicitHeight
  Layout.maximumHeight: Math.min(implicitHeight, maximumHeight)
  Layout.preferredHeight: Layout.maximumHeight
  Layout.minimumHeight: Math.min(implicitHeight, Style.space(80))
  clip: true
  contentWidth: width
  contentHeight: column.implicitHeight
  boundsBehavior: Flickable.StopAtBounds
  ScrollBar.vertical: ScrollBar { id: scrollBar; policy: ScrollBar.AsNeeded }

  readonly property real scrollStrip: contentHeight > height ? scrollBar.width + Style.spacing.xs : 0

  onItemsChanged: arrange()
  onTaskIdChanged: {
    draggedId = ""
    addField.text = ""
    contentY = 0
  }

  // Shows the items without making the rows anew: the cursor and what is
  // being typed stay where they are.
  function arrange() {
    if (draggedId !== "") return
    var ids = items.map(function(i) { return i.id })
    for (var n = shown.count - 1; n >= 0; n--) {
      if (ids.indexOf(shown.get(n).itemId) >= 0) continue
      // Removed elsewhere with the cursor in it.
      if (rows.itemAt(n).focused) focusAdd()
      shown.remove(n)
    }
    ids.forEach(function(id, to) {
      var from = to
      while (from < shown.count && shown.get(from).itemId !== id) from++
      if (from === shown.count) shown.insert(to, { itemId: id })
      else if (from !== to) shown.move(from, to, 1)
    })
  }

  // Saves what was typed in the items. left: the task closes. Only then, or
  // on leaving it, the add field is an item too.
  function save(left) {
    for (var n = rows.count - 1; n >= 0; n--) rows.itemAt(n).save(left === true)
    if (left === true) add()
  }

  function focusAdd() {
    if (full) focusRow(shown.count - 1)
    else addField.forceActiveFocus()
  }

  // Past the last item comes the add field.
  function focusRow(n) {
    if (n < 0) leftUp()
    else if (n < rows.count) rows.itemAt(n).focusField()
    else if (full) leftDown()
    else addField.forceActiveFocus()
  }

  function add() {
    if (!task || addField.text.trim() === "") return
    store.addItems(taskId, addField.text)
    if (store.error !== "") return
    addField.text = ""
    Qt.callLater(reveal, addField)
  }

  function reveal(field) {
    if (!field) return
    var y = field.mapToItem(column, 0, 0).y
    if (y < contentY) contentY = y
    else if (y + field.height > contentY + height) contentY = Math.max(0, y + field.height - height)
  }

  // Whether Up or Down leaves this field instead of moving in its text.
  function atFirstLine(field) { return field.cursorRectangle.y <= field.positionToRectangle(0).y }
  function atLastLine(field) { return field.cursorRectangle.y >= field.positionToRectangle(field.length).y }

  ListModel { id: shown }

  Column {
    id: column
    x: LayoutMirroring.enabled ? list.scrollStrip : 0
    width: list.width - list.scrollStrip

    Repeater {
      id: rows
      model: shown

      delegate: RowLayout {
        id: row
        required property int index
        required property string itemId
        readonly property var entry: list.items.find(function(i) { return i.id === row.itemId }) || null
        readonly property bool done: !!entry && entry.done
        // Typed in since the last save, as in TaskDetail.
        property bool edited: false
        property string stored: ""
        readonly property alias focused: field.activeFocus

        width: column.width
        spacing: Style.spacing.sm
        opacity: list.draggedId === itemId ? 0.6 : 1

        Component.onCompleted: refresh()
        onEntryChanged: refresh()

        function focusField() {
          field.forceActiveFocus()
          field.cursorPosition = field.length
        }

        // left: the cursor is no longer in the field. Only then an emptied
        // item is removed: more may be typed.
        function save(left) {
          if (!edited || !entry || (field.text.trim() === "" && !left)) return
          list.store.editItem(list.taskId, itemId, field.text)
          if (list.store.error === "") edited = false
        }

        function refresh() {
          if (!entry) return
          if (!edited && field.text !== entry.text && (!field.activeFocus || entry.text !== stored)) {
            var cursor = field.cursorPosition
            field.text = entry.text
            field.cursorPosition = Math.min(cursor, field.length)
          }
          stored = entry.text
        }

        function move(to) {
          if (to < 0 || to >= shown.count) return
          list.save()
          list.store.moveItem(list.taskId, itemId, to)
          Qt.callLater(list.reveal, field)
        }

        function remove() {
          edited = false
          if (focused) list.focusRow(index > 0 ? index - 1 : 1)
          list.store.removeItem(list.taskId, itemId)
        }

        HoverHandler { id: hover }

        Rectangle {
          Layout.alignment: Qt.AlignTop
          Layout.topMargin: (field.positionToRectangle(0).height - height) / 2 + field.topPadding
          Layout.leftMargin: Style.spacing.controlPaddingX
          implicitWidth: Style.space(14)
          implicitHeight: Style.space(14)
          radius: width / 2
          color: row.done ? list.accent : (tick.containsMouse ? Util.alpha(list.accent, 0.2) : "transparent")
          border.width: 1
          border.color: row.done || tick.containsMouse ? list.accent : list.dim

          Text {
            anchors.centerIn: parent
            visible: row.done
            textFormat: Text.PlainText
            text: "\uf00c"
            color: list.background
            font.family: list.fontFamily
            font.pixelSize: Math.round(parent.height * 0.6)
          }

          MouseArea {
            id: tick
            anchors.fill: parent
            anchors.margins: -Style.spacing.sm
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: list.store.tickItem(list.taskId, row.itemId, !row.done)
          }
        }

        TextBox {
          id: field
          Layout.fillWidth: true
          quiet: true
          maximumLength: Tasks.MAX_ITEM_LENGTH
          foreground: row.done ? list.dim : list.foreground
          accent: list.accent
          font.family: list.fontFamily
          font.strikeout: row.done
          Keys.forwardTo: [list.shortcutTarget]
          Keys.onPressed: function(event) {
            var key = event.key
            var mods = event.modifiers & (Qt.ControlModifier | Qt.ShiftModifier | Qt.AltModifier | Qt.MetaModifier)
            event.accepted = true
            if (mods === Qt.AltModifier && key === Qt.Key_Up) row.move(row.index - 1)
            else if (mods === Qt.AltModifier && key === Qt.Key_Down) row.move(row.index + 1)
            else if (mods === Qt.ControlModifier && key === Qt.Key_Space) list.store.tickItem(list.taskId, row.itemId, !row.done)
            else if (key === Qt.Key_Return || key === Qt.Key_Enter) list.focusRow(row.index + 1)
            else if (key === Qt.Key_Tab) list.leftDown()
            else if (key === Qt.Key_Backtab) list.leftUp()
            else if (mods === 0 && key === Qt.Key_Up && list.atFirstLine(field)) list.focusRow(row.index - 1)
            else if (mods === 0 && key === Qt.Key_Down && list.atLastLine(field)) list.focusRow(row.index + 1)
            else if (key === Qt.Key_Backspace && field.length === 0) row.remove()
            else event.accepted = false
          }
          onTextChanged: if (activeFocus) {
            row.edited = true
            list.typed()
          }
          onActiveFocusChanged: {
            if (activeFocus) return Qt.callLater(list.reveal, field)
            row.save(true)
            row.refresh()
          }
        }

        Text {
          Layout.alignment: Qt.AlignVCenter
          opacity: hover.hovered || grip.pressed ? 1 : 0
          textFormat: Text.PlainText
          text: "\udb80\udddb"
          color: grip.containsMouse ? list.foreground : list.dim
          font.family: list.fontFamily
          font.pixelSize: Style.font.body

          MouseArea {
            id: grip
            anchors.fill: parent
            anchors.margins: -Style.spacing.sm
            hoverEnabled: true
            preventStealing: true
            cursorShape: Qt.SizeVerCursor
            onPressed: {
              list.save()
              list.draggedId = row.itemId
            }
            onPositionChanged: function(mouse) {
              if (!pressed) return
              // Past the middle of a neighbour, the two change places.
              var y = grip.mapToItem(column, mouse.x, mouse.y).y
              var above = rows.itemAt(row.index - 1)
              var below = rows.itemAt(row.index + 1)
              if (above && y < above.y + above.height / 2) shown.move(row.index, row.index - 1, 1)
              else if (below && y > below.y + below.height / 2) shown.move(row.index, row.index + 1, 1)
            }
            onReleased: {
              list.draggedId = ""
              if (!list.store.moveItem(list.taskId, row.itemId, row.index)) list.arrange()
            }
            onCanceled: {
              list.draggedId = ""
              list.arrange()
            }
          }
        }

        Text {
          Layout.alignment: Qt.AlignVCenter
          Layout.rightMargin: Style.spacing.md
          opacity: hover.hovered ? 1 : 0
          textFormat: Text.PlainText
          text: "\uf1f8"
          color: trash.containsMouse ? list.urgent : list.dim
          font.family: list.fontFamily
          font.pixelSize: Style.font.body

          MouseArea {
            id: trash
            anchors.fill: parent
            anchors.margins: -Style.spacing.sm
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onClicked: row.remove()
          }
        }
      }
    }

    // Enter adds an item and stays for the next. Pasted lines are one each.
    TextBox {
      id: addField
      visible: !list.full
      // In line with what the items say.
      x: list.items.length > 0 ? Style.spacing.controlPaddingX + Style.space(14) + Style.spacing.sm : 0
      width: column.width - x
      quiet: true
      placeholderText: list.items.length > 0 ? "Add an item" : "Add a checklist"
      maximumLength: Tasks.MAX_ITEMS * (Tasks.MAX_ITEM_LENGTH + 10)
      foreground: list.foreground
      accent: list.accent
      font.family: list.fontFamily
      Keys.forwardTo: [list.shortcutTarget]
      Keys.onPressed: function(event) {
        var key = event.key
        event.accepted = true
        if (key === Qt.Key_Return || key === Qt.Key_Enter) {
          if (text.trim() === "") list.leftDown()
          else list.add()
        }
        else if (key === Qt.Key_Tab) list.leftDown()
        else if (key === Qt.Key_Backtab) list.leftUp()
        else if (event.modifiers === 0 && key === Qt.Key_Up && list.atFirstLine(addField)) list.focusRow(shown.count - 1)
        else if (event.modifiers === 0 && key === Qt.Key_Down && list.atLastLine(addField)) list.leftDown()
        else if (key === Qt.Key_Backspace && length === 0 && shown.count > 0) list.focusRow(shown.count - 1)
        else event.accepted = false
      }
      onTextChanged: if (text.indexOf("\n") >= 0) Qt.callLater(list.add)
      onActiveFocusChanged: {
        if (activeFocus) Qt.callLater(list.reveal, addField)
        else list.add()
      }
    }
  }
}
