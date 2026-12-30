import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui

// The keyboard shortcuts box (Ctrl+?), over the task list. Esc, Ctrl+?, or a
// click outside the box closes it.
FocusScope {
  id: box

  // "window" or "dropdown" (TaskView). The drop-down shows only Focus, so
  // the keys for the lists are left out, and Esc closes it.
  property string surface: "window"
  readonly property bool inWindow: surface === "window"

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color border: Commons.Color.menu.border
  property string fontFamily: Style.font.family
  readonly property color dim: Util.alpha(foreground, 0.55)

  // Width of the widest keys column, so the descriptions line up.
  property real keysWidth: 0
  readonly property int padding: Style.spacing.popupPadding
  readonly property bool wide: inWindow && width >= Style.space(1000)

  readonly property var tasks: ({ title: "Tasks", rows: [
    { keys: ["Enter"], text: "Add the typed task" },
    { keys: ["Tab"], text: "Add a description to it" },
    { keys: ["Ctrl+Enter"], text: "Add the task from its description" },
    { keys: ["\uf062", "\uf063"], text: "Select a task in the list" },
    { keys: ["Enter"], text: "Open the selected task (nothing typed)" },
    { keys: ["Ctrl+S"], text: "Start date of the selected or typed task" },
    { keys: ["Ctrl+D"], text: "Due date of the selected or typed task" },
    { keys: ["Ctrl+R"], text: "How often the selected or typed task repeats" },
    { keys: ["Ctrl+F"], text: "Star or unstar the selected or typed task" },
    { keys: ["Ctrl+L"], text: "List of the selected or typed task" },
    { keys: ["Alt+\uf062", "Alt+\uf063"], text: "Move the selected task up or down" },
    { keys: ["Ctrl+Enter"], text: "Finish the selected task" },
    { keys: ["Ctrl+K"], text: inWindow ? "Search all tasks and lists" : "Search all tasks" },
    { keys: ["Ctrl+?"], text: "These shortcuts" },
    { keys: ["Esc"], text: inWindow ? "Back from a task, or unselect it" : "Back from a task, unselect it, or close" }
  ].concat(inWindow ? [{ keys: ["Super+W"], text: "Close the window" }] : []) })
  readonly property var lists: ({ title: "Lists", rows: [
    { keys: ["Alt+1"], text: "Inbox" },
    { keys: ["Alt+2"], text: "Focus: starred, due, and started" },
    { keys: ["Alt+3"], text: "Upcoming" },
    { keys: ["Alt+4"], text: "Anytime" },
    { keys: ["Alt+5"], text: "Someday" },
    { keys: ["Alt+6"], text: "Done" },
    { keys: ["Alt+Shift+\uf062", "\uf063"], text: "The list above or below, also projects" },
    { keys: ["Ctrl+N"], text: "New project, area, or heading" },
    { keys: ["Ctrl+M"], text: "Rename, move, or delete the project or area" },
    { keys: ["Ctrl+B"], text: "Show the lists in a narrow window" }
  ] })
  readonly property var checklist: ({ title: "Checklist", rows: [
    { keys: ["Tab"], text: "From the title to the checklist, then on" },
    { keys: ["Enter"], text: "Add the typed item, or go to the next one" },
    { keys: ["Ctrl+Space"], text: "Tick the item" },
    { keys: ["Alt+\uf062", "Alt+\uf063"], text: "Move the item up or down" },
    { keys: ["Backspace"], text: "Remove the emptied item" }
  ] })
  readonly property var dates: ({ title: "Date picker", rows: [
    { keys: ["\uf060", "\uf061"], text: "Day before or after" },
    { keys: ["\uf062", "\uf063"], text: "Week before or after" },
    { keys: ["PgUp", "PgDn"], text: "Month before or after" },
    { keys: ["Enter"], text: "Pick the highlighted day" },
    { keys: ["fri"], text: "Type a date: 15 jan, in 3 days, Enter" },
    { keys: ["1", "2", "3"], text: "Today, Tomorrow, Next Mon, then Enter" },
    { keys: ["4", "5", "6"], text: "In a week, In a month, No date" },
    { keys: ["Esc"], text: "Close without changing" }
  ] })
  readonly property var anywhere: ({ title: "Anywhere", rows: [
    { keys: ["Super+Alt+T"], text: "Drop-down on and off" },
    { keys: ["Super+Alt+N"], text: "Quick add on and off" },
    { keys: ["Super+Shift+Alt+T"], text: "Window" }
  ] })
  // The sections of each column.
  readonly property var columns: {
    if (wide) return [[tasks, checklist], [lists, dates, anywhere]]
    return [[tasks].concat(inWindow ? [lists] : [], [checklist, dates, anywhere])]
  }

  signal closeRequested()

  implicitHeight: content.implicitHeight + padding * 2

  Keys.onUpPressed: flick.scroll(-Style.space(80))
  Keys.onDownPressed: flick.scroll(Style.space(80))

  // Dims the list; a click on it closes the box.
  Rectangle {
    anchors.fill: parent
    color: Util.alpha(box.background, 0.8)

    MouseArea {
      anchors.fill: parent
      onClicked: box.closeRequested()
    }
  }

  Rectangle {
    id: card
    anchors.centerIn: parent
    width: Math.min(parent.width, Style.space(box.wide ? 920 : 460))
    height: Math.min(parent.height, content.implicitHeight + box.padding * 2)
    color: box.background
    border.color: box.border
    border.width: Math.max(1, Style.normalBorderWidth)
    radius: Style.cornerRadius

    // Keep clicks inside the box from closing it.
    MouseArea { anchors.fill: parent }

    Flickable {
      id: flick
      anchors.fill: parent
      anchors.margins: box.padding
      clip: true
      contentWidth: width
      contentHeight: content.implicitHeight
      boundsBehavior: Flickable.StopAtBounds
      interactive: contentHeight > height

      function scroll(by) {
        contentY = Math.max(0, Math.min(contentHeight - height, contentY + by))
      }

      ColumnLayout {
        id: content
        width: flick.width
        spacing: Style.spacing.md

        RowLayout {
          Layout.fillWidth: true
          Text {
            Layout.fillWidth: true
            textFormat: Text.PlainText
            text: "Keyboard shortcuts"
            color: box.foreground
            font.family: box.fontFamily
            font.pixelSize: Style.font.title
            font.bold: true
          }
          Ui.Button {
            iconText: ""
            text: "Esc"
            foreground: box.foreground
            fontFamily: box.fontFamily
            onClicked: box.closeRequested()
          }
        }

        RowLayout {
          Layout.fillWidth: true
          spacing: Style.space(32)

          Repeater {
            model: box.columns
            delegate: ColumnLayout {
              id: column
              required property var modelData
              Layout.fillWidth: true
              Layout.preferredWidth: 1
              Layout.alignment: Qt.AlignTop
              spacing: Style.spacing.md

              Repeater {
                model: column.modelData
                delegate: ColumnLayout {
                  id: section
                  required property var modelData
                  Layout.fillWidth: true
                  Layout.topMargin: Style.spacing.sm
                  spacing: Style.spacing.sm

                  Text {
                    textFormat: Text.PlainText
                    text: section.modelData.title
                    color: box.accent
                    font.family: box.fontFamily
                    font.pixelSize: Style.font.subtitle
                    font.bold: true
                  }

                  Repeater {
                    model: section.modelData.rows
                    delegate: RowLayout {
                      id: shortcut
                      required property var modelData
                      Layout.fillWidth: true
                      spacing: Style.spacing.xl

                      Row {
                        id: keys
                        Layout.preferredWidth: box.keysWidth
                        Layout.alignment: Qt.AlignTop
                        spacing: Style.spacing.xs
                        onImplicitWidthChanged: box.keysWidth = Math.max(box.keysWidth, implicitWidth)

                        Repeater {
                          model: shortcut.modelData.keys
                          delegate: Rectangle {
                            required property string modelData
                            implicitWidth: keyText.implicitWidth + Style.spacing.md * 2
                            implicitHeight: keyText.implicitHeight + Style.spacing.xxs * 2
                            radius: Math.max(2, Style.cornerRadius / 2)
                            color: Util.alpha(box.foreground, 0.06)
                            border.width: 1
                            border.color: Util.alpha(box.foreground, 0.25)

                            Text {
                              id: keyText
                              anchors.centerIn: parent
                              textFormat: Text.PlainText
                              text: parent.modelData
                              color: box.foreground
                              font.family: box.fontFamily
                              font.pixelSize: Style.font.bodySmall
                            }
                          }
                        }
                      }

                      Text {
                        Layout.fillWidth: true
                        textFormat: Text.PlainText
                        text: shortcut.modelData.text
                        wrapMode: Text.Wrap
                        color: box.dim
                        font.family: box.fontFamily
                        font.pixelSize: Style.font.body
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
}
