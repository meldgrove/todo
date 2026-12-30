import QtQuick
import QtQuick.Controls
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks
import "markdown.js" as Markdown

// A task's description: its Markdown formatted, and as it was typed while it
// is edited. A click or Enter edits it, and going to another field formats it
// again. An empty one is always ready to type in.
FocusScope {
  id: box

  property alias text: field.text
  property alias cursorPosition: field.cursorPosition
  // Whether the cursor is in the text.
  readonly property alias typing: field.activeFocus
  property bool editing: false
  readonly property bool formatted: !editing && field.length > 0

  property color foreground: Commons.Color.menu.text
  property color background: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property string fontFamily: Style.font.family
  // Gets the keys before the text does, as in TaskDetail.
  property Item shortcutTarget: null

  // Something was typed.
  signal typed()
  // The cursor left the text.
  signal typingEnded()
  signal leftUp()

  implicitHeight: formatted ? scroll.contentHeight : field.implicitHeight

  // To the formatted text, or into the text when it shows as typed.
  function focusText() {
    if (formatted) view.forceActiveFocus()
    else field.forceActiveFocus()
  }

  function edit(position) {
    editing = true
    field.forceActiveFocus()
    field.cursorPosition = position
  }

  // The end of the typed line that shows at this place.
  function positionAt(x, y) {
    var before = view.getText(0, view.positionAt(x, y))
    var shown = view.lines[Math.min(before.split(/[\n\u2029]/).length, view.lines.length) - 1]
    if (!shown) return field.length
    var end = 0
    for (var n = 0; n <= shown.line; n++) end = field.text.indexOf("\n", n === 0 ? 0 : end + 1)
    return end < 0 ? field.length : end
  }

  // Not when the whole window loses the keyboard: this stays its focus.
  onFocusChanged: if (!focus) editing = false

  ScrollView {
    anchors.fill: parent
    visible: !box.formatted

    TextBox {
      id: field
      focus: !box.formatted
      placeholderText: "Add a description"
      maximumLength: Tasks.MAX_DESCRIPTION_LENGTH
      foreground: box.foreground
      accent: box.accent
      font.family: box.fontFamily
      Keys.forwardTo: [box.shortcutTarget]
      Keys.onBacktabPressed: box.leftUp()
      onTextChanged: if (activeFocus) box.typed()
      onActiveFocusChanged: {
        if (activeFocus) box.editing = true
        else box.typingEnded()
      }
    }
  }

  Flickable {
    id: scroll
    anchors.fill: parent
    visible: box.formatted
    clip: true
    contentWidth: width
    contentHeight: view.implicitHeight + field.topPadding + field.bottomPadding
    boundsBehavior: Flickable.StopAtBounds
    ScrollBar.vertical: ScrollBar { policy: ScrollBar.AsNeeded }

    function scrollBy(step) {
      contentY = Math.max(0, Math.min(contentHeight - height, contentY + step))
    }

    Ui.BorderSurface {
      width: scroll.width
      height: Math.max(scroll.height, scroll.contentHeight)
      visible: view.activeFocus || mouse.containsMouse
      color: Style.controlFill(view.activeFocus, mouse.containsMouse, box.foreground, box.accent)
      borderSpec: Border.controlSpec(view.activeFocus ? "focus" : "hover-cursor", box.foreground, box.accent)
      radius: Style.cornerRadius
    }

    TextEdit {
      id: view
      readonly property var lines: box.formatted ? Markdown.parse(field.text) : []
      // As far in as the typed text. Not as padding: linkAt gets that wrong.
      x: field.leftPadding
      y: field.topPadding
      width: scroll.width - field.leftPadding - field.rightPadding
      readOnly: true
      selectByMouse: false
      textFormat: TextEdit.RichText
      wrapMode: TextEdit.Wrap
      color: box.foreground
      font.family: box.fontFamily
      font.pixelSize: Style.font.body
      text: Markdown.html(lines, {
        character: metrics.advanceWidth("0"),
        accent: String(box.accent),
        dim: String(Qt.tint(box.background, Util.alpha(box.foreground, 0.55))),
        code: String(Qt.tint(box.background, Util.alpha(box.foreground, 0.18)))
      })
      Keys.forwardTo: [box.shortcutTarget]
      Keys.onReturnPressed: box.edit(field.length)
      Keys.onEnterPressed: box.edit(field.length)
      Keys.onBacktabPressed: box.leftUp()
      Keys.onUpPressed: scroll.scrollBy(-Style.space(40))
      Keys.onDownPressed: scroll.scrollBy(Style.space(40))
    }

    FontMetrics { id: metrics; font: view.font }

    MouseArea {
      id: mouse
      width: scroll.width
      height: Math.max(scroll.height, scroll.contentHeight)
      hoverEnabled: true
      cursorShape: view.linkAt(mouseX - view.x, mouseY - view.y) !== "" ? Qt.PointingHandCursor : Qt.IBeamCursor
      onClicked: function(event) {
        var link = view.linkAt(event.x - view.x, event.y - view.y)
        if (link !== "") Qt.openUrlExternally(link)
        else box.edit(box.positionAt(event.x - view.x, event.y - view.y))
      }
    }
  }
}
