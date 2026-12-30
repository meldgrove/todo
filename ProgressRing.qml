import QtQuick
import QtQuick.Shapes

// How much of a project is done: a ring that fills up like a pie, with a
// check mark once the project itself is done.
Item {
  id: ring

  // From 0 to 1.
  property real progress: 0
  property bool done: false
  property color color
  property color background
  property string fontFamily

  Rectangle {
    anchors.fill: parent
    radius: width / 2
    color: ring.done ? ring.color : "transparent"
    border.width: Math.max(1, Math.round(ring.width / 12))
    border.color: ring.color
  }

  Shape {
    anchors.fill: parent
    visible: !ring.done && ring.progress > 0
    preferredRendererType: Shape.CurveRenderer

    ShapePath {
      strokeWidth: -1
      fillColor: ring.color
      startX: ring.width / 2
      startY: ring.height / 2
      PathAngleArc {
        centerX: ring.width / 2
        centerY: ring.height / 2
        radiusX: ring.width / 2 - Math.max(2, ring.width / 5)
        radiusY: radiusX
        startAngle: -90
        sweepAngle: 360 * Math.min(1, ring.progress)
        moveToStart: ring.progress >= 1
      }
    }
  }

  Text {
    anchors.centerIn: parent
    visible: ring.done
    textFormat: Text.PlainText
    text: "\uf00c"
    color: ring.background
    font.family: ring.fontFamily
    font.pixelSize: Math.round(ring.height * 0.55)
  }
}
