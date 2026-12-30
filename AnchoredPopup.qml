import QtQuick
import QtQuick.Controls
import qs.Commons
import qs.Commons as Commons

// A popup that hangs from anchorItem: below it, or above it when there is
// more room there. It always stays inside boundsItem (the whole window when
// unset). Call place() before opening it.
Popup {
  id: popup

  property color foreground: Commons.Color.menu.text
  property color surface: Commons.Color.menu.background
  property color accent: Commons.Color.accent
  property color border: Commons.Color.menu.border
  property color hoverFill: Commons.Color.menu.selectedBackground
  property string fontFamily: Style.font.family

  property Item anchorItem: null
  property Item boundsItem: null
  // Which edges line up with the anchor's: the right ones, or the left.
  property bool alignLeft: false
  // Both in the parent's coordinates, measured by place().
  property rect anchorRect: Qt.rect(0, 0, 0, 0)
  property rect boundsRect: Qt.rect(0, 0, 0, 0)
  readonly property int gap: Style.spacing.sm

  // The height it wants, which decides the side it opens on.
  property real naturalHeight: implicitHeight
  readonly property real roomBelow: boundsRect.y + boundsRect.height - (anchorRect.y + anchorRect.height + gap)
  readonly property real roomAbove: anchorRect.y - gap - boundsRect.y
  readonly property bool opensBelow: naturalHeight <= roomBelow || (naturalHeight > roomAbove && roomBelow >= roomAbove)
  readonly property real room: opensBelow ? roomBelow : roomAbove

  function clamp(value, low, high) {
    return Math.max(low, Math.min(value, high))
  }

  // Measures where the anchor and the bounds are now. Positions come from
  // the bindings below, so they follow the popup's real size.
  function place() {
    var host = parent
    if (!host) return
    var bounds = boundsItem
    if (!bounds) {
      bounds = host
      while (bounds.parent) bounds = bounds.parent
    }
    var b = bounds.mapToItem(host, 0, 0)
    boundsRect = Qt.rect(b.x + gap, b.y + gap,
                         Math.max(0, bounds.width - gap * 2), Math.max(0, bounds.height - gap * 2))
    if (anchorItem) {
      var a = anchorItem.mapToItem(host, 0, 0)
      anchorRect = Qt.rect(a.x, a.y, anchorItem.width, anchorItem.height)
    }
  }

  modal: false
  focus: true
  closePolicy: Popup.CloseOnEscape | Popup.CloseOnPressOutside
  padding: Style.spacing.popupPadding

  width: Math.min(implicitWidth, boundsRect.width)
  x: clamp(alignLeft ? anchorRect.x : anchorRect.x + anchorRect.width - width,
           boundsRect.x, boundsRect.x + boundsRect.width - width)
  y: clamp(opensBelow ? anchorRect.y + anchorRect.height + gap : anchorRect.y - gap - height,
           boundsRect.y, boundsRect.y + boundsRect.height - height)

  // Follow the anchor while open: the window resizing moves it.
  Connections {
    target: popup.opened ? popup.parent : null
    function onWidthChanged() { popup.place() }
    function onHeightChanged() { popup.place() }
  }
  Connections {
    target: popup.opened ? popup.anchorItem : null
    function onXChanged() { popup.place() }
    function onYChanged() { popup.place() }
    function onWidthChanged() { popup.place() }
  }

  background: Rectangle {
    color: popup.surface
    border.color: popup.border
    border.width: Math.max(1, Style.normalBorderWidth)
    radius: Style.cornerRadius
  }
}
