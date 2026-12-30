import QtQuick
import QtQuick.Layouts
import qs.Commons
import "tasks.js" as Tasks

// The row above a section of the list: a day or a month, an area or a project
// that a click goes to, or a heading of a project, which can be selected.
Item {
  id: header

  // The TaskView it belongs to, which has the state, the store, and the colors.
  required property var view
  property var row: null
  property bool first: false

  readonly property bool isHeading: !!row && row.kind === "heading"
  readonly property string day: row && row.day || ""
  readonly property string place: row && row.place || ""
  // A day of Upcoming without a task stays in the background.
  readonly property bool quiet: day !== "" && row.count === 0
  readonly property bool selected: isHeading && row.key === view.ui.selectedId

  implicitHeight: Style.space(quiet ? 26 : 34) + (first || quiet ? 0 : Style.spacing.md)

  Rectangle {
    id: face
    anchors.left: parent.left
    anchors.right: parent.right
    anchors.bottom: parent.bottom
    height: Style.space(header.quiet ? 26 : 30)
    radius: Math.max(2, Style.cornerRadius / 2)
    color: header.selected ? Util.alpha(header.view.accent, 0.12) : header.isHeading && mouse.containsMouse ? header.view.hoverFill : "transparent"
    border.width: header.selected ? 1 : 0
    border.color: header.view.accent

    MouseArea {
      id: mouse
      anchors.fill: parent
      enabled: header.isHeading || header.place !== ""
      hoverEnabled: true
      cursorShape: enabled ? Qt.PointingHandCursor : Qt.ArrowCursor
      acceptedButtons: Qt.LeftButton | Qt.RightButton
      onClicked: function(event) {
        if (!header.isHeading) header.view.send({ type: "list", list: header.place })
        else if (event.button === Qt.RightButton) header.openMenu()
        else header.view.send({ type: "open", id: header.row.key }, face)
      }
    }

    RowLayout {
      anchors.fill: parent
      anchors.leftMargin: Style.spacing.rowPaddingX
      anchors.rightMargin: Style.spacing.md
      spacing: Style.spacing.lg

      Text {
        visible: header.day !== ""
        // In line with the check boxes below.
        Layout.preferredWidth: Style.space(18)
        horizontalAlignment: Text.AlignHCenter
        textFormat: Text.PlainText
        text: header.day !== "" ? String(Tasks.parseDateKey(header.day).getDate()) : ""
        color: header.quiet ? Util.alpha(header.view.foreground, 0.4) : header.view.foreground
        font.family: header.view.fontFamily
        font.pixelSize: Style.font.title
        font.bold: !header.quiet
      }
      Text {
        id: title
        Layout.fillWidth: true
        Layout.preferredWidth: Math.ceil(implicitWidth)
        Layout.maximumWidth: Layout.preferredWidth
        textFormat: Text.PlainText
        text: !header.row ? "" : header.isHeading ? header.row.task.text : header.row.title
        elide: Text.ElideRight
        color: header.quiet ? Util.alpha(header.view.foreground, 0.4) : header.view.accent
        font.family: header.view.fontFamily
        font.pixelSize: header.quiet ? Style.font.body : Style.font.subtitle
        font.bold: !header.quiet
        font.underline: header.place !== "" && mouse.containsMouse
      }
      Rectangle {
        Layout.fillWidth: true
        Layout.preferredWidth: 0
        Layout.alignment: Qt.AlignVCenter
        visible: !header.quiet
        implicitHeight: 1
        color: Util.alpha(header.view.foreground, 0.15)
      }
      Item {
        Layout.fillWidth: true
        Layout.preferredWidth: 0
        visible: header.quiet
      }
      Text {
        visible: header.isHeading
        opacity: mouse.containsMouse || menuMouse.containsMouse || header.selected ? 1 : 0
        textFormat: Text.PlainText
        text: header.view.icons.menu
        color: menuMouse.containsMouse ? header.view.foreground : header.view.dim
        font.family: header.view.fontFamily
        font.pixelSize: Style.font.body

        MouseArea {
          id: menuMouse
          anchors.fill: parent
          anchors.margins: -Style.spacing.sm
          hoverEnabled: true
          cursorShape: Qt.PointingHandCursor
          onClicked: header.openMenu()
        }
      }
    }
  }

  function openMenu() {
    view.send({ type: "choose", chooser: { mode: "menu", target: row.key } }, face)
  }
}
