import QtQuick

// A model of keys for a Repeater. Showing a changed list moves, adds, and
// removes only what changed, so a row stays the same item: it keeps its hover
// and the list does not flicker.
ListModel {
  function show(keys) {
    var wanted = {}
    keys.forEach(function(k) { wanted[k] = true })
    for (var n = count - 1; n >= 0; n--) if (!wanted[get(n).key]) remove(n)
    keys.forEach(function(key, to) {
      var from = to
      while (from < count && get(from).key !== key) from++
      if (from === count) insert(to, { key: key })
      else if (from !== to) move(from, to, 1)
    })
  }

  function keys() {
    var out = []
    for (var n = 0; n < count; n++) out.push(get(n).key)
    return out
  }
}
