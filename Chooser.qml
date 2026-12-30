import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "list.js" as List

// A small popup to choose from a list or to type a name: another place for a
// task, the menu of an area, project, or heading, what to add, and the names
// of these. What it is open for is the chooser in the list rules' state
// (list.js), which also has the choices. Works from the keyboard: Up, Down,
// and Enter, and typing finds a place.
AnchoredPopup {
  id: chooser

  // The list rules' state while the chooser is open.
  property var ui: null
  property var tasks: []
  // The icons by name (TaskView).
  property var icons: ({})
  // The key of the place a task or project is in now.
  property string current: ""
  readonly property string mode: ui && ui.chooser ? ui.chooser.mode : ""
  readonly property bool finds: mode === "move"
  readonly property bool names: mode === "name"

  readonly property var all: ui ? List.choices(ui.chooser, ui, tasks, "") : []
  readonly property var found: finds ? List.choices(ui.chooser, ui, tasks, field.text) : all
  property int marked: 0

  readonly property int rowHeight: Style.space(30)
  // Everything but the choices. Measured with all of them, so the popup
  // keeps its size while typing finds fewer.
  readonly property real chromeHeight: topPadding + bottomPadding
    + (heading.visible ? heading.implicitHeight + content.spacing : 0) + (field.visible ? field.implicitHeight + content.spacing : 0)
  naturalHeight: chromeHeight + all.length * rowHeight

  signal chosen(string key, string text)

  // state: the list rules' state. name: the name to change.
  function openFor(state, name) {
    ui = state
    field.text = name
    marked = 0
    if (finds) marked = Math.max(0, all.findIndex(function(c) { return c.key === chooser.current }))
    list.positionViewAtIndex(marked, ListView.Contain)
    place()
    open()
    if (field.visible) {
      field.forceActiveFocus()
      field.selectAll()
    } else {
      content.forceActiveFocus()
    }
  }

  // Closes first: what is chosen may open the chooser or the calendar again.
  function choose(key) {
    var text = field.text
    if (names && text.trim() === "") return
    close()
    chosen(key, text)
  }

  function handleKey(event) {
    var key = event.key
    if (key === Qt.Key_Up || key === Qt.Key_Down) {
      if (found.length === 0) return true
      marked = clamp(marked + (key === Qt.Key_Down ? 1 : -1), 0, found.length - 1)
      list.positionViewAtIndex(marked, ListView.Contain)
      return true
    }
    if (key !== Qt.Key_Return && key !== Qt.Key_Enter) return false
    if (names) choose("")
    else if (found[marked]) choose(found[marked].key)
    return true
  }

  contentWidth: Style.space(names ? 300 : finds ? 280 : 200)

  contentItem: ColumnLayout {
    id: content
    spacing: Style.spacing.md
    Keys.onPressed: function(event) { if (chooser.handleKey(event)) event.accepted = true }

    Text {
      id: heading
      Layout.fillWidth: true
      visible: text !== ""
      textFormat: Text.PlainText
      text: chooser.ui ? List.chooserTitle(chooser.ui.chooser, chooser.tasks) : ""
      elide: Text.ElideRight
      color: Util.alpha(chooser.foreground, 0.55)
      font.family: chooser.fontFamily
      font.pixelSize: Style.font.bodySmall
    }

    Ui.TextField {
      id: field
      Layout.fillWidth: true
      visible: chooser.finds || chooser.names
      placeholderText: chooser.names ? "Name" : "Type to find one"
      maximumLength: Tasks.MAX_TEXT_LENGTH
      foreground: chooser.foreground
      accent: chooser.accent
      font.family: chooser.fontFamily
      font.pixelSize: Style.font.body
      // Not from the found property: it still has the choices of the text
      // before this edit.
      onTextEdited: if (chooser.finds) {
        chooser.marked = List.firstChoice(List.choices(chooser.ui.chooser, chooser.ui, chooser.tasks, text), text)
        Qt.callLater(list.positionViewAtIndex, chooser.marked, ListView.Contain)
      }
      // Before the field's own keys.
      Keys.onPressed: function(event) { if (chooser.handleKey(event)) event.accepted = true }
    }

    ListView {
      id: list
      Layout.fillWidth: true
      Layout.preferredHeight: Math.min(chooser.all.length * chooser.rowHeight, Math.max(chooser.rowHeight * 2, chooser.room - chooser.chromeHeight))
      visible: !chooser.names
      clip: true
      boundsBehavior: Flickable.StopAtBounds
      model: chooser.found
      ScrollBar.vertical: ScrollBar { id: scrollBar; policy: ScrollBar.AsNeeded }

      delegate: Rectangle {
        id: option
        required property int index
        required property var modelData
        readonly property color ink: modelData.urgent ? Commons.Color.urgent : chooser.foreground
        width: ListView.view.width - (list.contentHeight > list.height ? scrollBar.width + Style.spacing.xs : 0)
        height: chooser.rowHeight
        radius: Math.max(2, Style.cornerRadius / 2)
        color: index === chooser.marked ? chooser.hoverFill : "transparent"

        RowLayout {
          anchors.fill: parent
          anchors.leftMargin: Style.spacing.md + option.modelData.depth * Style.space(16)
          anchors.rightMargin: Style.spacing.md
          spacing: Style.spacing.lg

          Text {
            Layout.preferredWidth: Style.space(16)
            horizontalAlignment: Text.AlignHCenter
            textFormat: Text.PlainText
            text: chooser.icons[option.modelData.icon] || ""
            color: option.modelData.urgent ? option.ink : Util.alpha(chooser.foreground, 0.55)
            font.family: chooser.fontFamily
            font.pixelSize: Style.font.body
          }
          Text {
            Layout.fillWidth: true
            textFormat: Text.PlainText
            text: option.modelData.text
            elide: Text.ElideRight
            color: option.ink
            font.family: chooser.fontFamily
            font.pixelSize: Style.font.body
            font.bold: option.modelData.icon === "area" && chooser.finds
          }
          Text {
            visible: chooser.finds && option.modelData.key === chooser.current
            textFormat: Text.PlainText
            text: "\uf00c"
            color: chooser.accent
            font.family: chooser.fontFamily
            font.pixelSize: Style.font.bodySmall
          }
        }

        MouseArea {
          anchors.fill: parent
          hoverEnabled: true
          cursorShape: Qt.PointingHandCursor
          // Not on entering: the popup may open under the pointer.
          onPositionChanged: chooser.marked = option.index
          onClicked: chooser.choose(option.modelData.key)
        }
      }

      Text {
        anchors.centerIn: parent
        visible: chooser.finds && chooser.found.length === 0
        textFormat: Text.PlainText
        text: "Nothing found."
        color: Util.alpha(chooser.foreground, 0.55)
        font.family: chooser.fontFamily
        font.pixelSize: Style.font.body
      }
    }
  }
}
