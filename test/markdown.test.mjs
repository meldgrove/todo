// Unit tests for markdown.js. Run: node --test test/
import { test } from "node:test"
import assert from "node:assert/strict"
import { Markdown } from "../sync/engine.mjs"

const plain = (value) => JSON.parse(JSON.stringify(value))
const parse = (text) => plain(Markdown.parse(text))
// One line's spans, short: "bold,link=https://x.org:text".
const line = (text) => parse(text)[0].spans.map(({ text, ...style }) =>
  Object.keys(style).length === 0 ? text : `${Object.entries(style).map(([k, v]) => v === true ? k : `${k}=${v}`).join(",")}:${text}`)

test("plain text stays as it was typed, line for line", () => {
  assert.deepEqual(parse("One\ntwo\n\n  three  *"), [
    { kind: "text", line: 0, spans: [{ text: "One" }] },
    { kind: "text", line: 1, spans: [{ text: "two" }] },
    { kind: "text", line: 2, spans: [] },
    { kind: "text", line: 3, spans: [{ text: "  three  *" }] }
  ])
  for (const text of ["2 * 3 * 4", "snake_case_name", "#tag", "a ~ b ~ c", "C:\\Users", "[x", "5 > 3", "**", "`", "* ", "<b>no</b>", "![x](y.png)", "-5 degrees", "~one~", "****a****"])
    assert.equal(parse(text)[0].spans.map((s) => s.text).join(""), text === "* " ? "" : text, text)
  assert.deepEqual(line("<b>no</b>"), ["<b>no</b>"])
})

test("headings, lists, quotes, rules, and code", () => {
  const kinds = parse("# Big\n### Small ##\n- a\n  * b\n    1. c\n10) d\n- [ ] open\n- [x] done\n> said\n---\n* * *\n```js\nlet *a* = 1\n\n```\nafter")
  assert.deepEqual(kinds.map((b) => [b.kind, b.line, b.level, b.marker, b.spans.map((s) => s.text).join("")]), [
    ["heading", 0, 1, undefined, "Big"], ["heading", 1, 3, undefined, "Small"],
    ["item", 2, 0, "•", "a"], ["item", 3, 1, "•", "b"], ["item", 4, 2, "1.", "c"], ["item", 5, 0, "10)", "d"],
    ["item", 6, 0, "☐", "open"], ["item", 7, 0, "☑", "done"],
    ["quote", 8, undefined, undefined, "said"], ["rule", 9, undefined, undefined, ""], ["rule", 10, undefined, undefined, ""],
    ["code", 12, undefined, undefined, "let *a* = 1"], ["code", 13, undefined, undefined, ""], ["text", 15, undefined, undefined, "after"]
  ])
  assert.deepEqual(["# C#", "# a # b #", "# ##", "# x#\t##  "].map((text) => line(text).join("")), ["C#", "a # b", "", "x#"])
  // Never closed: code to the end.
  assert.deepEqual(parse("~~~\n# a").map((b) => b.kind), ["code"])
})

test("bold, italic, struck out, and code", () => {
  assert.deepEqual(line("a **b** *c* __d__ _e_ ~~f~~ `g*h*`"), ["a ", "bold:b", " ", "italic:c", " ", "bold:d", " ", "italic:e", " ", "strike:f", " ", "code:g*h*"])
  assert.deepEqual(line("***both*** and **a *b***"), ["bold,italic:both", " and ", "bold:a ", "bold,italic:b"])
  assert.deepEqual(line("*a **b***"), ["italic:a ", "italic,bold:b"])
  assert.deepEqual(line("**not closed"), ["**not closed"])
  assert.deepEqual(line("**a `**` b**"), ["bold:a ", "bold,code:**", "bold: b"])
  assert.deepEqual(line("\\*a\\* \\q ``a`b``"), ["*a* \\q ", "code:a`b"])
})

test("links are only web and mail addresses", () => {
  assert.deepEqual(line("[Docs](https://x.org/a_(b)_c) [mail](mailto:a@b.org)"), ["link=https://x.org/a_(b)_c:Docs", " ", "link=mailto:a@b.org:mail"])
  assert.deepEqual(line("[no](javascript:alert) [no](file:///etc/passwd) [no](/a)"), ["[no](javascript:alert) [no](file:///etc/passwd) [no](/a)"])
  assert.deepEqual(line("(see https://x.org/a_b_c?d=1.) <http://y.org>, xhttps://z.org https://"),
    ["(see ", "link=https://x.org/a_b_c?d=1:https://x.org/a_b_c?d=1", ".) <", "link=http://y.org:http://y.org", ">, xhttps://z.org https://"])
  assert.deepEqual(line("**[a *b*](https://x.org)**"), ["bold,link=https://x.org:a ", "bold,link=https://x.org,italic:b"])
  assert.deepEqual(line("https://en.wikipedia.org/wiki/To_do_(list)"), ["link=https://en.wikipedia.org/wiki/To_do_(list):https://en.wikipedia.org/wiki/To_do_(list)"])
})

test("a line without its marks", () => {
  assert.deepEqual(["## A **b**", "- [x] [c](https://x.org)", "> d", "plain", "---", "```", ""].map((text) => Markdown.plain(text)), ["A b", "c", "d", "plain", "---", "```", ""])
})

test("an image shows as it was typed", () => {
  assert.deepEqual(line("a ![photo](https://example.com/photo.png) ![](https://example.com/p.png) *b*"), ["a ![photo](https://example.com/photo.png) ![](https://example.com/p.png) ", "italic:b"])
  assert.deepEqual(line("![x] https://x.org"), ["![x] ", "link=https://x.org:https://x.org"])
})

test("a long description of nothing but marks is quick", () => {
  for (const part of ["*", "_a ", "*a ", "**a", "`", "`` ` ", "[", "[a](", "~~", "~~a ", "\\", "https://", "((((", "* a", "*_~~`", "- ", "a*", "https://a)))", "[a](https://b(", "*a **b "]) {
    const start = performance.now()
    Markdown.parse(part.repeat(Math.ceil(10000 / part.length)))
    assert.ok(performance.now() - start < 500, `${part}: ${performance.now() - start}`)
  }
  for (const start of ["# x", "- x", "> x", "- [x]", "```", "---", "*x", "[a", "![a](b", "1.", ""]) for (const gap of [" ", "\t", "#", "-", " -", " #", "* ", "("]) {
    const text = start + gap.repeat(9900 / gap.length) + "y"
    const before = performance.now()
    Markdown.html(Markdown.parse(text), { character: 8, accent: "", dim: "", code: "" })
    assert.ok(performance.now() - before < 500, `${start}${gap}: ${performance.now() - before}`)
  }
})

test("rich text holds nothing but its own tags", () => {
  const look = { character: 8, accent: "#00f", dim: "#888", code: "#222" }
  const html = Markdown.html(Markdown.parse("<img src=\"http://x.org/a.png\"> &amp;\n[a\"b](https://x.org/\"onclick=\")\n  - **b**  c"), look)
  assert.equal(html,
    "<p style=\"margin:0; margin-left:0px; text-indent:0px\">&lt;img src=&quot;<a style=\"color:#00f\" href=\"http://x.org/a.png\">http://x.org/a.png</a>&quot;&gt; &amp;amp;</p>" +
    "<p style=\"margin:0; margin-left:0px; text-indent:0px\"><a style=\"color:#00f\" href=\"https://x.org/&quot;onclick=&quot;\">a&quot;b</a></p>" +
    "<p style=\"margin:0; margin-left:32px; text-indent:-16px\">•&nbsp;<b>b</b>&nbsp;&nbsp;c</p>")
})
