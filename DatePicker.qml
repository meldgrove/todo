import QtQuick
import QtQuick.Controls
import QtQuick.Layouts
import qs.Commons
import qs.Commons as Commons
import qs.Ui as Ui
import "tasks.js" as Tasks

// Picker for a start date, a due date, or how often a task repeats: a field for a typed date, quick choices, and a month
// calendar. Emits picked("") for "No date". Works from the keyboard: arrows
// move the highlighted day, a typed date ("fri", "15 jan") or 1-6 for a quick
// choice highlights that one, and Enter picks it.
//
// When there is not enough room on either side of the anchor, the day cells
// shrink.
AnchoredPopup {
  id: picker

  // "start", "due", or "repeat", which has no calendar.
  property string field: "due"
  readonly property bool repeats: field === "repeat"
  // The repeats offered count from when the task is done.
  property bool afterDone: false
  property string today: Tasks.dateKey(new Date())
  property string selected: ""
  // The highlighted day: Enter picks it. Arrow keys move it, hovering sets it.
  property string cursor: ""
  // Follows Omarchy's language setting (Qt uses 7 for Sunday).
  property int firstDayOfWeek: Qt.locale(Commons.I18n.formatLocale).firstDayOfWeek % 7
  property int viewYear: 2026
  property int viewMonth: 0

  readonly property var cells: Tasks.monthGrid(viewYear, viewMonth, firstDayOfWeek)
  // The quick choices, in this order on the keys 1 to 6, and 7 for Someday.
  readonly property var choices: repeats ? ["1d", "1w", "2w", "1m", "1y", ""].map(function(often) {
    var key = often && often + (afterDone ? "+" : "")
    var label = often ? Tasks.repeatLabel(often) : "never"
    return { label: label.charAt(0).toUpperCase() + label.substring(1), key: key }
  }) : [
    { label: "Today", key: today },
    { label: "Tomorrow", key: Tasks.addDays(today, 1) },
    { label: "Next Mon", key: Tasks.nextWeekday(today, 1) },
    { label: "In a week", key: Tasks.addDays(today, 7) },
    { label: "In a month", key: Tasks.addMonths(today, 1) },
    { label: "No date", key: "" }
  ].concat(field === "start" ? [{ label: "Someday", key: Tasks.SOMEDAY }] : [])
  // The day the typed text means: "" for "No date", null for none (yet).
  readonly property var typedKey: /^[1-9]$/.test(typed.text) && Number(typed.text) <= choices.length ? choices[Number(typed.text) - 1].key
    : repeats ? typedRepeat
    : field === "start" ? Tasks.parseStart(typed.text, today) : Tasks.parseDate(typed.text, today)
  // "3 weeks" follows the button below it, "3 weeks after done" does not.
  readonly property var typedRepeat: {
    var key = Tasks.parseRepeat(typed.text)
    return key && afterDone && !/\+$/.test(key) ? key + "+" : key
  }
  onTypedKeyChanged: if (typedKey) moveCursor(typedKey)

  readonly property int naturalCell: Style.space(30)
  readonly property int minimumCell: Style.space(18)
  // Everything but the day cells, so the cells alone can shrink to fit.
  readonly property real chromeWidth: leftPadding + rightPadding + 6 * days.spacing
  readonly property real chromeHeight: topPadding + bottomPadding + typed.implicitHeight + quickChoices.implicitHeight
    + monthRow.implicitHeight + weekdayHeight + 3 * content.spacing + 6 * days.spacing
  readonly property int weekdayHeight: Math.ceil(captionMetrics.height)

  naturalHeight: chromeHeight + 6 * naturalCell
  readonly property int cellSize: Math.max(minimumCell, Math.min(naturalCell,
    Math.floor((room - chromeHeight) / 6),
    Math.floor((boundsRect.width - chromeWidth) / 7)))

  signal picked(string date)

  function openFor(current) {
    typed.text = ""
    selected = current || ""
    afterDone = /\+$/.test(selected)
    moveCursor(Tasks.isDateKey(selected) ? selected : today)
    place()
    open()
  }

  function choose(key) {
    picked(key)
    close()
  }

  // Highlights a day and shows its month.
  function moveCursor(key) {
    var d = Tasks.parseDateKey(key)
    if (!d) return
    cursor = key
    viewYear = d.getFullYear()
    viewMonth = d.getMonth()
  }

  // The same day in the month before or after the one shown.
  function shiftMonth(delta) {
    var c = Tasks.parseDateKey(cursor)
    var inView = !!c && c.getFullYear() === viewYear && c.getMonth() === viewMonth
    moveCursor(Tasks.addMonths(inView ? cursor : Tasks.dateKey(new Date(viewYear, viewMonth, 1)), delta))
  }

  function handleKey(event) {
    if (event.modifiers & (Qt.ControlModifier | Qt.AltModifier | Qt.MetaModifier)) return false
    var key = event.key
    if (typed.text !== "") {
      if (key === Qt.Key_Return || key === Qt.Key_Enter) {
        if (typedKey !== null) choose(typedKey)
        return true
      }
      if ([Qt.Key_Up, Qt.Key_Down, Qt.Key_PageUp, Qt.Key_PageDown].indexOf(key) < 0) return false
      // On from the day typed so far.
      typed.text = ""
    }
    // The rest is for the calendar.
    if (repeats) return false
    if (key === Qt.Key_Left) moveCursor(Tasks.addDays(cursor, -1))
    else if (key === Qt.Key_Right) moveCursor(Tasks.addDays(cursor, 1))
    else if (key === Qt.Key_Up) moveCursor(Tasks.addDays(cursor, -7))
    else if (key === Qt.Key_Down) moveCursor(Tasks.addDays(cursor, 7))
    else if (key === Qt.Key_PageUp) shiftMonth(-1)
    else if (key === Qt.Key_PageDown) shiftMonth(1)
    else if (key === Qt.Key_Return || key === Qt.Key_Enter || key === Qt.Key_Space) choose(cursor)
    else return false
    return true
  }

  onOpened: typed.forceActiveFocus()

  FontMetrics {
    id: captionMetrics
    font.family: picker.fontFamily
    font.pixelSize: Style.font.caption
  }

  contentItem: ColumnLayout {
    id: content
    spacing: Style.spacing.lg

    Ui.TextField {
      id: typed
      Layout.fillWidth: true
      // The buttons and the calendar set the width.
      Layout.preferredWidth: 0
      focus: true
      placeholderText: picker.repeats ? (picker.selected ? "Now: " + Tasks.repeatLabel(picker.selected) : "Repeat: 3 weeks, 10 days after done")
        : picker.field === "start" ? "Start: fri, 15 jan, someday" : "Due: fri, 15 jan, in 3 days"
      // Dim until it is a date.
      foreground: text === "" || picker.typedKey !== null ? picker.foreground : Util.alpha(picker.foreground, 0.55)
      accent: picker.accent
      font.family: picker.fontFamily
      font.pixelSize: Style.font.body
      // Before the field's own keys.
      Keys.onPressed: function(event) {
        if (picker.handleKey(event)) event.accepted = true
      }
    }

    GridLayout {
      id: quickChoices
      columns: 3
      columnSpacing: Style.spacing.sm
      rowSpacing: Style.spacing.sm
      Layout.fillWidth: true

      Repeater {
        model: picker.choices
        delegate: Ui.Button {
          required property var modelData
          Layout.fillWidth: true
          // The seventh has a row of its own.
          Layout.columnSpan: modelData.key === Tasks.SOMEDAY ? 3 : 1
          text: modelData.label
          bordered: true
          selected: (typed.text === "" ? picker.selected : picker.typedKey) === modelData.key
          foreground: picker.foreground
          fontFamily: picker.fontFamily
          onClicked: picker.choose(modelData.key)
        }
      }
    }

    RowLayout {
      visible: picker.repeats
      Layout.fillWidth: true
      spacing: Style.spacing.sm
      Repeater {
        model: [{ label: "On its date", after: false }, { label: "After it is done", after: true }]
        delegate: Ui.Button {
          required property var modelData
          Layout.fillWidth: true
          text: modelData.label
          bordered: true
          selected: (picker.typedKey ? /\+$/.test(picker.typedKey) : picker.afterDone) === modelData.after
          foreground: picker.foreground
          fontFamily: picker.fontFamily
          // Changes a repeat that is set already.
          onClicked: {
            picker.afterDone = modelData.after
            if (picker.selected === "") return
            picker.selected = picker.selected.replace("+", "") + (modelData.after ? "+" : "")
            picker.picked(picker.selected)
          }
        }
      }
    }

    RowLayout {
      id: monthRow
      visible: !picker.repeats
      Layout.fillWidth: true
      Ui.Button {
        iconText: ""
        foreground: picker.foreground
        tooltipText: "Previous month"
        onClicked: picker.shiftMonth(-1)
      }
      Text {
        Layout.fillWidth: true
        horizontalAlignment: Text.AlignHCenter
        textFormat: Text.PlainText
        text: Tasks.monthTitle(picker.viewYear, picker.viewMonth)
        color: picker.foreground
        font.family: picker.fontFamily
        font.pixelSize: Style.font.subtitle
        font.bold: true
      }
      Ui.Button {
        iconText: ""
        foreground: picker.foreground
        tooltipText: "Next month"
        onClicked: picker.shiftMonth(1)
      }
    }

    Grid {
      id: days
      visible: !picker.repeats
      columns: 7
      spacing: Style.spacing.xxs
      Layout.alignment: Qt.AlignHCenter

      Repeater {
        model: Tasks.weekdayHeaders(picker.firstDayOfWeek)
        delegate: Text {
          required property var modelData
          width: picker.cellSize
          height: picker.weekdayHeight
          horizontalAlignment: Text.AlignHCenter
          textFormat: Text.PlainText
          text: modelData
          color: Util.alpha(picker.foreground, 0.55)
          font.family: picker.fontFamily
          font.pixelSize: Style.font.caption
        }
      }

      Repeater {
        model: picker.cells
        delegate: Rectangle {
          id: cell
          required property var modelData
          readonly property bool isSelected: modelData.key === picker.selected
          readonly property bool isCursor: modelData.key === picker.cursor
          readonly property bool isToday: modelData.key === picker.today
          readonly property bool isPast: Tasks.daysBetween(picker.today, modelData.key) < 0
          width: picker.cellSize
          height: picker.cellSize
          radius: Math.max(2, Style.cornerRadius / 2)
          color: isSelected ? picker.accent : (isCursor ? picker.hoverFill : "transparent")
          border.width: (isToday || isCursor) && !isSelected ? 1 : 0
          border.color: isToday ? picker.accent : Util.alpha(picker.foreground, 0.55)

          Text {
            anchors.centerIn: parent
            textFormat: Text.PlainText
            text: cell.modelData.day
            color: cell.isSelected ? picker.surface
              : Util.alpha(picker.foreground, cell.modelData.inMonth ? (cell.isPast ? 0.45 : 1) : 0.3)
            font.family: picker.fontFamily
            font.pixelSize: Style.font.body
            font.bold: cell.isToday
          }

          MouseArea {
            id: cellMouse
            anchors.fill: parent
            hoverEnabled: true
            cursorShape: Qt.PointingHandCursor
            onEntered: picker.cursor = cell.modelData.key
            onClicked: picker.choose(cell.modelData.key)
          }
        }
      }
    }
  }
}
