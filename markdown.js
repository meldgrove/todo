.pragma library

// Markdown in descriptions, as far as notes need it: headings, bold, italic,
// struck out, code, lists, quotes, rules, and links. Every line stays a line,
// so plain text looks as it was typed. Nothing else is special: HTML and
// images show as what they are, and nothing is loaded from anywhere.
//
// android/ has the same rules in Markdown.kt. Both are tested against
// test/sync-vectors.json.

var MAX_LEVEL = 6
var FENCE = /^[ \t]*(```+|~~~+)([^`]*)$/
var HEADING = /^(#{1,6})[ \t]+([^\n]*)$/
var RULE = /^[ \t]*(?:-[ \t]*){3,}$|^[ \t]*(?:\*[ \t]*){3,}$|^[ \t]*(?:_[ \t]*){3,}$/
var ITEM = /^([ \t]*)([-*+]|\d{1,9}[.)])[ \t]+(?:\[([ xX])\][ \t]+)?([^\n]*)$/
var QUOTE = /^[ \t]*>[ \t]?([^\n]*)$/

// The lines as [{ kind, line, spans }]. kind: "text", "heading" (with level
// 1 to 6), "item" (with level from 0, and marker: "•", "☐", "☑", or a number
// such as "1."), "quote", "code", or "rule". line: its number in the text,
// from 0. The fences around code are left out.
// spans: [{ text, bold, italic, strike, code, link }], each only when it is.
function parse(text) {
  var out = []
  var fence = ""
  text.split("\n").forEach(function(line, n) {
    var m = FENCE.exec(line)
    if (fence !== "") {
      if (m && m[1][0] === fence[0] && m[1].length >= fence.length && /^[ \t]*$/.test(m[2])) fence = ""
      else out.push({ kind: "code", line: n, spans: line === "" ? [] : [{ text: line, code: true }] })
    } else if (m) {
      fence = m[1]
    } else if ((m = HEADING.exec(line))) {
      out.push({ kind: "heading", line: n, level: m[1].length, spans: inline(headingText(m[2])) })
    } else if (RULE.test(line)) {
      out.push({ kind: "rule", line: n, spans: [] })
    } else if ((m = ITEM.exec(line))) {
      var indent = m[1].replace(/\t/g, "    ").length
      out.push({
        kind: "item", line: n, level: Math.min(Math.floor(indent / 2), MAX_LEVEL),
        marker: m[3] === undefined ? (m[2].length > 1 ? m[2] : "•") : (m[3] === " " ? "☐" : "☑"),
        spans: inline(m[4])
      })
    } else if ((m = QUOTE.exec(line))) {
      out.push({ kind: "quote", line: n, spans: inline(m[1]) })
    } else {
      out.push({ kind: "text", line: n, spans: inline(line) })
    }
  })
  return out
}

// Without the marks that may close a heading: "Title ##".
function headingText(text) {
  var whole = trimEnd(text, " \t")
  var open = trimEnd(whole, "#")
  return open === "" || " \t".indexOf(open[open.length - 1]) >= 0 ? trimEnd(open, " \t") : whole
}

function trimEnd(text, marks) {
  var end = text.length
  while (end > 0 && marks.indexOf(text[end - 1]) >= 0) end--
  return text.substring(0, end)
}

var IMAGE = /^!\[[^\[\]]*\]\([^() \t\u00A0]+(?:\([^() \t\u00A0]*\)[^() \t\u00A0]*)*\)/
var LINK = /^\[([^\[\]]+)\]\(([^() \t\u00A0]+(?:\([^() \t\u00A0]*\)[^() \t\u00A0]*)*)\)/
var ADDRESS = /^https?:\/\/[^ \t\u00A0<>]+/i
var SAFE = /^(?:https?:\/\/|mailto:)[^ \t\u00A0]+$/i
var WORD = /[0-9A-Za-z\u00C0-\u1FFF\u2C00-\uFFFF]/
var ESCAPED = /[!-\/:-@\[-`{-~]/
var STYLES = { "*": ["italic", "bold"], "_": ["italic", "bold"], "~": [null, "strike"] }

function isSpace(c) {
  return c === "" || c === " " || c === "\t" || c === "\u00A0"
}

// The styled parts of one line.
function inline(text) {
  var spans = []
  walk(text, {}, spans)
  return spans
}

function add(spans, text, style) {
  if (text === "") return
  var last = spans[spans.length - 1]
  if (last && ["bold", "italic", "strike", "code", "link"].every(function(s) { return last[s] === style[s] })) last.text += text
  else spans.push(withStyle({ text: text }, style))
}

function withStyle(span, style, name, value) {
  for (var s in style) span[s] = style[s]
  if (name) span[name] = value
  return span
}

function walk(text, style, spans) {
  var i = 0
  // Where the search for the end of a mark found none: later ones have none
  // either.
  var none = {}
  while (i < text.length) {
    var c = text[i]
    var m
    if (c === "\\" && i + 1 < text.length && ESCAPED.test(text[i + 1])) {
      add(spans, text[i + 1], style)
      i += 2
    } else if (c === "`") {
      var ticks = run(text, i)
      var end = none["`" + ticks] ? -1 : codeEnd(text, i + ticks, ticks)
      if (end < 0) {
        none["`" + ticks] = true
        add(spans, text.substr(i, ticks), style)
        i += ticks
      } else {
        add(spans, text.substring(i + ticks, end), withStyle({}, style, "code", true))
        i = end + ticks
      }
    } else if (c === "!" && text[i + 1] === "[" && (m = IMAGE.exec(text.substring(i, i + 2500)))) {
      add(spans, m[0], style)
      i += m[0].length
    } else if (c === "[" && !style.link && (m = LINK.exec(text.substring(i, i + 2500))) && SAFE.test(m[2])) {
      walk(m[1], withStyle({}, style, "link", m[2]), spans)
      i += m[0].length
    } else if ((c === "h" || c === "H") && !style.link && !(i > 0 && WORD.test(text[i - 1])) && (m = ADDRESS.exec(text.substring(i, i + 2500)))) {
      var address = trimAddress(m[0])
      add(spans, address, /^https?:\/\/$/i.test(address) ? style : withStyle({}, style, "link", address))
      i += address.length
    } else if (STYLES[c]) {
      var length = run(text, i)
      // Three marks are both: bold outside, italic inside.
      var size = length === 1 ? 1 : 2
      var name = length <= 3 && !(c === "~" && length !== 2) ? STYLES[c][size - 1] : null
      var close = name && !style[name] && !none[c + size] && opens(text, i, length) ? markEnd(text, i + size, c, size) : -1
      if (close < 0) {
        if (name && !style[name] && opens(text, i, length)) none[c + size] = true
        add(spans, text.substr(i, length), style)
        i += length
      } else {
        walk(text.substring(i + size, close), withStyle({}, style, name, true), spans)
        i = close + size
      }
    } else {
      add(spans, c, style)
      i++
    }
  }
}

// How often the character at i follows itself, with the first.
function run(text, i) {
  var end = i + 1
  while (end < text.length && text[end] === text[i]) end++
  return end - i
}

function codeEnd(text, i, ticks) {
  while (i < text.length) {
    var length = text[i] === "`" ? run(text, i) : 0
    if (length === ticks) return i
    i += length || 1
  }
  return -1
}

// "_" inside a word is part of it: snake_case.
function opens(text, i, length) {
  return !isSpace(text.charAt(i + length)) && !(text[i] === "_" && i > 0 && WORD.test(text[i - 1]))
}

// Where the mark that ends this one starts, or -1. Marks in code and after a
// backslash don't count.
function markEnd(text, i, mark, size) {
  var start = i
  while (i < text.length) {
    var c = text[i]
    if (c === "\\") {
      i += 2
    } else if (c === "`") {
      var ticks = run(text, i)
      var end = codeEnd(text, i + ticks, ticks)
      i = end < 0 ? i + ticks : end + ticks
    } else if (c === mark) {
      var length = run(text, i)
      var fits = size === 1 ? length % 2 === 1 : length === 2 || length === 3
      if (fits && i > start && !isSpace(text[i - 1]) && !(mark === "_" && WORD.test(text.charAt(i + length)))) return i + length - size
      i += length
    } else {
      i++
    }
  }
  return -1
}

// Without what belongs to the sentence around it: "(see https://x.org)."
function trimAddress(address) {
  for (;;) {
    var last = address[address.length - 1]
    if (".,;:!?'\"*_~`]".indexOf(last) < 0
        && !(last === ")" && address.split(")").length > address.split("(").length)) return address
    address = address.substring(0, address.length - 1)
  }
}

// One line without its marks, or as it is when nothing is left.
function plain(line) {
  var first = parse(line)[0]
  return first && first.spans.map(function(s) { return s.text }).join("") || line
}

// ---- as rich text -----------------------------------------------------------

function escape(text) {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
}

// Qt's rich text, a paragraph for each line. look: { character: its width in
// pixels, accent, dim, code: colors as text }.
function html(blocks, look) {
  return blocks.map(function(b) {
    var body = b.spans.map(function(s) {
      // Rich text joins spaces.
      var t = escape(s.text).replace(/\t/g, "    ").replace(/ {2}/g, "&nbsp;&nbsp;").replace(/^ | $/g, "&nbsp;")
      if (s.code) t = "<span style=\"background-color:" + look.code + "\">" + t + "</span>"
      if (s.bold) t = "<b>" + t + "</b>"
      if (s.italic) t = "<i>" + t + "</i>"
      if (s.strike) t = "<s>" + t + "</s>"
      return s.link ? "<a style=\"color:" + look.accent + "\" href=\"" + escape(s.link) + "\">" + t + "</a>" : t
    }).join("") || "&nbsp;"
    var left = 0
    var hang = 0
    if (b.kind === "heading") body = "<span style=\"font-size:" + ["x-large", "large"][b.level - 1] + "\"><b>" + body + "</b></span>"
    if (b.kind === "quote") {
      left = 2
      body = "<span style=\"color:" + look.dim + "\"><i>" + body + "</i></span>"
    }
    if (b.kind === "rule") body = "<span style=\"color:" + look.dim + "\">────────────</span>"
    if (b.kind === "item") {
      hang = b.marker.length + 1
      left = b.level * 2 + hang
      body = b.marker + "&nbsp;" + body
    }
    return "<p style=\"margin:0; margin-left:" + Math.round(left * look.character) + "px; text-indent:" + -Math.round(hang * look.character) + "px\">" + body + "</p>"
  }).join("")
}
