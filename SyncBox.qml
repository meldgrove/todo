import QtQuick
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui

// The sync box, over the task list in the window: turns sync on with a hub
// or a link, adds and removes devices, and turns it off. Esc or a click
// outside the box closes it.
FocusScope {
  id: box
  visible: false

  // SyncClient.
  property var client: null

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color urgent: Commons.Color.urgent
  property color border: Commons.Color.menu.border
  property string fontFamily: Style.font.family
  readonly property color dim: Util.alpha(foreground, 0.55)

  readonly property bool on: !!client && client.on
  readonly property bool busy: !!client && client.busy
  readonly property int padding: Style.spacing.popupPadding
  // "", or the id of a device or "leave": clicked once, asks again.
  property string asking: ""

  signal closeRequested()

  function open() {
    if (!client) return
    client.problem = ""
    asking = ""
    visible = true
    if (on) {
      box.forceActiveFocus()
      if (client.status === "online") client.listDevices()
    } else {
      linkField.forceActiveFocus()
    }
  }

  function close() {
    if (!visible) return
    visible = false
    linkField.text = ""
    keyField.text = ""
    client.forgetPairing()
  }

  Keys.onEscapePressed: box.closeRequested()

  // Turned on: the fields held secrets, and the devices are of interest now.
  onOnChanged: {
    linkField.text = ""
    keyField.text = ""
    box.forceActiveFocus()
  }
  readonly property bool online: !!client && client.status === "online"
  onOnlineChanged: if (online && visible) client.listDevices()

  component Label: Text {
    Layout.fillWidth: true
    textFormat: Text.PlainText
    wrapMode: Text.Wrap
    color: box.foreground
    font.family: box.fontFamily
    font.pixelSize: Style.font.body
  }

  component Heading: Label {
    Layout.topMargin: Style.spacing.md
    color: box.accent
    font.pixelSize: Style.font.subtitle
    font.bold: true
  }

  component Field: Ui.TextField {
    Layout.fillWidth: true
    enabled: !box.busy
    foreground: box.foreground
    accent: box.accent
    font.family: box.fontFamily
  }

  component Action: Ui.Button {
    bordered: true
    enabled: !box.busy
    opacity: enabled ? 1 : 0.5
    focusable: true
    foreground: box.foreground
    fontFamily: box.fontFamily
  }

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
    anchors.centerIn: parent
    width: Math.min(parent.width, Style.space(460))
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

      ColumnLayout {
        id: content
        width: flick.width
        spacing: Style.spacing.md

        RowLayout {
          Layout.fillWidth: true
          Label {
            text: "Sync"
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

        Label {
          visible: text !== ""
          color: box.urgent
          text: box.client ? box.client.problem : ""
        }

        // ---- off ----

        Label {
          visible: !box.on
          color: box.dim
          text: "Keeps this list the same on all your devices. Every device works offline with its own copy. "
            + "Changes are encrypted here and pass through a small hub of your own."
        }

        Heading { visible: !box.on; text: "Another device already syncs" }
        RowLayout {
          visible: !box.on
          Layout.fillWidth: true
          spacing: Style.spacing.controlGap
          Field {
            id: linkField
            focus: true
            password: true
            placeholderText: "Paste the link it shows"
            onAccepted: joinButton.clicked()
          }
          Action {
            id: joinButton
            text: "Join"
            onClicked: if (linkField.text.trim() !== "" && !box.busy) box.client.join(linkField.text)
          }
        }

        Heading { visible: !box.on; text: "This is the first device" }
        Label {
          visible: !box.on
          color: box.dim
          text: "How to set up a hub: github.com/meldgrove/todo#sync"
        }
        Field {
          id: hubField
          visible: !box.on
          placeholderText: "Address of the hub"
          onAccepted: keyField.forceActiveFocus()
        }
        RowLayout {
          visible: !box.on
          Layout.fillWidth: true
          spacing: Style.spacing.controlGap
          Field {
            id: keyField
            password: true
            placeholderText: "Its setup key"
            onAccepted: setupButton.clicked()
          }
          Action {
            id: setupButton
            text: "Set up"
            onClicked: if (hubField.text.trim() !== "" && keyField.text.trim() !== "" && !box.busy)
              box.client.setup(hubField.text, keyField.text)
          }
        }

        // ---- on ----

        Label {
          visible: box.on
          text: {
            if (!box.client) return ""
            var waiting = box.client.waiting
            var count = waiting === 1 ? "1 change is" : waiting + " changes are"
            switch (box.client.status) {
            case "refused": return "This device was removed from the hub. Its tasks are still here. Stop syncing, then join again with a link from another device."
            case "outdated": return "This device and the hub have different versions of To Do. Update both; then sync goes on."
            case "online": return waiting > 0 ? count + " on the way." : "Everything is synced."
            default: return box.client.broken ? box.client.needsNode : "Offline." + (waiting > 0 ? " " + count + " sent once there is a connection." : "")
            }
          }
        }

        Action {
          visible: box.online && box.client.pairLink === ""
          text: "Add a device"
          onClicked: box.client.pair()
        }

        Label {
          visible: box.on && !!box.client && box.client.pairLink !== ""
          color: box.dim
          text: (codeFrame.rows.length > 0 ? "Scan this in To Do on the phone, or paste the link on a computer. "
              : "Paste this link in To Do on the new device. For a code to scan, install qrencode. ")
            + "It works once, for 10 minutes. "
            + "Whoever has it can read your tasks."
        }

        // Dark on white in every theme: scanners expect that.
        Rectangle {
          id: codeFrame
          readonly property var rows: box.client ? box.client.pairCode : []
          readonly property int cell: rows.length > 0 ? Math.max(2, Math.floor(Style.space(240) / rows.length)) : 0
          visible: rows.length > 0
          Layout.alignment: Qt.AlignHCenter
          implicitWidth: cell * rows.length
          implicitHeight: implicitWidth
          color: "white"

          Repeater {
            model: codeFrame.rows.length * codeFrame.rows.length
            delegate: Rectangle {
              required property int index
              readonly property int row: Math.floor(index / codeFrame.rows.length)
              readonly property int column: index % codeFrame.rows.length
              visible: codeFrame.rows[row]?.[column] === "1"
              x: column * codeFrame.cell
              y: row * codeFrame.cell
              width: codeFrame.cell
              height: codeFrame.cell
              color: "black"
            }
          }
        }

        RowLayout {
          visible: box.on && !!box.client && box.client.pairLink !== ""
          Layout.fillWidth: true
          spacing: Style.spacing.controlGap
          Field {
            id: pairField
            readOnly: true
            text: box.client ? box.client.pairLink : ""
            onTextChanged: cursorPosition = 0
          }
          Action {
            text: "Copy link"
            onClicked: {
              pairField.selectAll()
              pairField.copy()
              pairField.deselect()
            }
          }
        }

        Heading { visible: box.online && box.client.devices.length > 0; text: "Devices" }
        Repeater {
          model: box.online ? box.client.devices : []
          delegate: RowLayout {
            id: device
            required property var modelData
            Layout.fillWidth: true
            Label {
              text: device.modelData.name + (device.modelData.current ? " (this one)" : "")
            }
            Action {
              visible: !device.modelData.current
              text: box.asking === device.modelData.id ? "Really remove" : "Remove"
              foreground: box.asking === device.modelData.id ? box.urgent : box.foreground
              onClicked: {
                if (box.asking === device.modelData.id) box.client.removeDevice(device.modelData.id)
                box.asking = box.asking === device.modelData.id ? "" : device.modelData.id
              }
            }
          }
        }

        Action {
          visible: box.on
          Layout.topMargin: Style.spacing.md
          text: box.asking === "leave" ? "Really stop. The tasks stay here." : "Stop syncing"
          foreground: box.asking === "leave" ? box.urgent : box.foreground
          onClicked: {
            if (box.asking === "leave") box.client.leave()
            box.asking = box.asking === "leave" ? "" : "leave"
          }
        }
      }
    }
  }
}
