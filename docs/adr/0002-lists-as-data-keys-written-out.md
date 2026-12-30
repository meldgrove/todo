# 2. Lists as data, keys written out

Date: 2026-12-30. Status: accepted. Supersedes
[1](0001-no-table-for-tabs-and-keys.md).

## Context

The three tabs became a sidebar with six lists, and areas and projects, which
people add themselves. Decision 1 asked to look again at a shared table of
tabs and keys when a fourth tab comes.

## Decision

The lists are data: `Places.VIEWS` has their order, `List.TITLES` their
names, and `Places.sections` what each shows, also for an area or project by
its id. The sidebar, the title, and Alt+1 to Alt+6 read these.

The other keys stay written out: what they do in `list.js`, their text in
`Shortcuts.qml` and `README.md`.

## Reasons

- Areas and projects are lists that no code can name, so the window needs one
  way to show any list. The six fixed ones then cost nothing extra.
- For the keys, the reasons of decision 1 still hold: what a key does depends
  on focus, the typed text, and the surface, and `list.js` tests that.

Revisit when people can choose their own keys.
