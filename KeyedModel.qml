import QtQuick

// A model of keys for a Repeater. Showing a changed list changes only what is
// different: a key that stays keeps its item, with its hover, and the list does
// not flicker. The items of keys that go are used for new ones, which is much
// faster than making items: a delegate has to follow its key.
ListModel {
  // The keys as they are in the model: reading them there is slow.
  property var order: []

  function show(keys) {
    var wanted = {}
    keys.forEach(function(k) { wanted[k] = true })
    var next = order.slice()
    var have = {}
    next.forEach(function(k) { have[k] = true })
    var place = function(from, to) {
      next.splice(to, 0, next.splice(from, 1)[0])
      move(from, to, 1)
    }
    keys.forEach(function(key, to) {
      // A key that is there twice gets a second item.
      if (have[key] === true && next.indexOf(key, to) >= 0) {
        // What goes waits at the end until it is used or removed.
        while (wanted[next[to]] !== true) place(to, next.length - 1)
        if (next[to] !== key) place(next.indexOf(key, to), to)
        return
      }
      var last = next.length - 1
      if (to <= last && wanted[next[to]] !== true) last = to
      if (to <= last && wanted[next[last]] !== true) {
        next[last] = key
        setProperty(last, "key", key)
        if (last !== to) place(last, to)
      } else {
        next.splice(to, 0, key)
        insert(to, { key: key })
      }
    })
    if (next.length > keys.length) {
      remove(keys.length, next.length - keys.length)
      next.length = keys.length
    }
    order = next
  }

  // Moves one key to another place.
  function shift(from, to) {
    var next = order.slice()
    next.splice(to, 0, next.splice(from, 1)[0])
    order = next
    move(from, to, 1)
  }

  function keys() {
    return order
  }
}
