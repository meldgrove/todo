# How sync works

Every device has the whole list in its own file and works without a
connection. Devices exchange changes through a **hub**: a small program
(`hub/`) that each person runs in their own Cloudflare account. The hub passes
encrypted records on and keeps the latest one of every task, so devices never
have to be online at the same time.

- `sync.js`: the rules below, without network. The Omarchy app and the `todo`
  command use it through `tasksfile.js`, which says what each message of the
  hub does to the tasks file. Other implementations (`android/`) are tested
  against `test/sync-vectors.json`, which `dev/sync-vectors.mjs` writes.
- `sync/`: encryption, the connection, and the `todo` command, in Node.js
  without dependencies. `sync/bridge.mjs` connects the Omarchy app, which
  cannot open encrypted connections itself.
- `hub/src/index.js`: the hub.
- `android/`: `Sync.kt`, `Box.kt`, and `Hub.kt` do the same for the phone.
  It keeps the connection encrypted with a key in Android's Keystore, not in
  `sync.json`, and out of backups.

## Which change wins

Each field of a task (`text`, `description`, `start`, `due`, `repeat`,
`starred`, `doneAt`, `parent`, `order`, `focusOrder`, and `item-ID` for each
checklist item) carries a stamp of its last change:

    1800000000000-0000-k3v9x2ab
    ms since 1970 counter device

- **Each field keeps its latest change.** A new title from the phone and a new
  date from the laptop both survive. Two offline changes of the same field do
  not: the later one wins, also for a description, which counts as one field.
- **Clocks may be wrong.** A device's next stamp is later than every stamp it
  has seen, so a change always beats the state it was made on.
- **Deleting wins.** A deleted task stays deleted, even when another device
  changed it later. Devices and the hub remember the id of a deleted task.
- **Lists are joined.** Turning sync on or adding a device keeps the tasks of
  both sides. Tasks from before have stamps of when they were created or done,
  with the device `00000000`. Equal stamps with different values (copies of
  one tasks file) are settled the same way everywhere (`outranks`).
- **Each checklist item is a field**, with its text, place, and tick in one
  value. Items added, ticked, or moved on two devices all survive. A removed
  item is `null` and keeps its stamp, so no device brings it back. A record
  has to fit into the hub (200,000 characters), so once a task has had 400
  items, new ones take the ids of removed ones. Devices that each fill a
  checklist at the same time can still make a longer one: then that task waits
  on the device until some of it is removed, and the others go on syncing.
- **Areas, projects, and headings are records like tasks**, with a `kind`.
  A task names the one it is in as its `parent`. Two devices can still make
  what does not fit together: a task moved into a project that the other device
  deletes. A parent that is gone or of the wrong kind counts as none, so the
  task is not lost: it is in the inbox, or where its day puts it.
- **The order made by hand is a text** (`order`, and `focusOrder` for Focus) that lies
  between those of the neighbours, so moving a task changes only that task.
  In Focus, the tasks below it that nobody has moved yet get one too.
- **A repeating task has one next task.** Its id follows from the finished
  one (`t1`, `t1-r2`, `t1-r3`) and its fields get the earliest possible stamp,
  so two devices that finish the same task make the same next one, and any
  change to it wins. When a version without repeats finishes the task, the
  next device that gets the change adds the next one, unless it was deleted.
- **Newer versions may add fields**, as they did with `start`, `repeat`, and
  the checklist. A version that does not know a field keeps and returns it. After an update it uses what it
  kept. A record without an added field says nobody has set it; any value
  somebody set wins over that. A record it cannot read is skipped, not deleted.
  Records of areas, projects, and headings are version 2 (`v`), so a version
  that does not know them skips them instead of showing them as tasks. After an
  update, it reads all records again (`records` in the state).

## Tasks file

The file is saved in version 5. Turning sync on copies it to
`tasks-before-sync.json` and adds the state described at the top of
`sync.js`. Files of versions 1 to 4 are read and saved as version 5, which
older versions of To Do refuse: they would drop the fields they do not know. When a device that syncs finds no state in the file
(it was moved away, or the copy put back), it starts a new one, as if sync was
just turned on: the tasks of both sides are kept.

`sync.json` next to it holds the hub's address, the device's token, and the
list key. Only the owner can read it. Whoever has it can read the list and
change it. While the first device is being added, `sync-new-key` holds the new
list key, so that trying again works when the hub's answer got lost.

## Encryption

The first device makes a random 32-byte **list key**. It only ever travels in
the link (or QR code) that adds a device, after the `#`, which browsers do not
send. All values are derived from it with HKDF-SHA256 (no salt, 32 bytes):

| Info | Used for |
| --- | --- |
| `meldgrove-todo records 2` | AES-256-GCM key of the records in format 2 |
| `meldgrove-todo ids` | HMAC-SHA256 key: the hub's id of a task is the first 16 bytes of the HMAC of its id |
| `meldgrove-todo check` | sent to the hub, so it only adds devices that have this list's key |

A record is JSON, padded with spaces to a multiple of 256 bytes. What the hub
stores is base64 of the format (one byte, 2), 12 random bytes (nonce), the
encrypted text, and the 16-byte tag; the hub's id is authenticated with it.

The **format** stands for one algorithm with a key of its own. To replace the
algorithm, add the next number with its own info text to `sync/crypto.mjs` and
`Box.kt`, write new examples (`dev/sync-vectors.mjs`), and raise the version of
the hub API. A device reads only the formats it lists, so nobody can make it
take a weaker one. There is one format at a time: the hub starts empty with a
new version, and the devices, which have the whole list, fill it again. The
devices stay on the hub.

The hub can see: how many tasks there are, roughly how long each is, when one
changes, and the devices with their names and the time they last connected. It cannot read
a task, make one up, or swap two. It could hold back changes or return an old
record; devices ignore states older than their own.

Removing a device ends its access to the hub. It keeps the list as it was,
and the list key. After losing a device to someone else, start over with a
new key: `todo setup HUB --reset` on one device, then add the others again.

## Hub API, version 2

Errors are `{ code, error }`: a word for programs, a sentence for people.
Tokens and codes are 32 and 18 random bytes; the hub stores only their
SHA-256.

| Request | Authorization | |
| --- | --- | --- |
| `POST /api/devices` `{ name, check }` | setup key, or a code once | adds a device: `{ device, token }` |
| `POST /api/reset` | setup key | forgets the list and all devices |
| `POST /api/pairing` | token | `{ code, expires }`: adds one device within 10 minutes |
| `GET /api/devices` | token | `{ devices: [{ id, name, added, seen, current }] }` |
| `DELETE /api/devices/ID` | token | removes a device |
| `GET /api/sync` | token | WebSocket, below |

`GET /version`, outside `/api/` and without authorization, answers with the
version of the API as plain text. The release workflow compares it before it
deploys a hub.

The link that adds a device is `https://HUB/pair#CODE.KEY`.

Messages on the WebSocket are JSON:

1. Device: `{ type: "hello", version: 2, epoch, cursor }`. `epoch` is the hub
   database it knows, `cursor` the last change it has.
2. Hub: `{ type: "welcome", epoch }`. With another epoch than the device's,
   the hub is new or was reset, and the device sends everything again.
3. Hub: `{ type: "changes", changes: [{ id, seq, blob }] }`, none or several:
   the records changed since `cursor`, then `{ type: "ready" }`.
4. Device: `{ type: "push", changes: [{ id, base, blob }] }`, at most 500.
   `base` is the `seq` of the hub's record that the device has merged, 0 for
   none.
5. Hub: `{ type: "pushed", accepted: [{ id, seq }], conflicts: [{ id, seq, blob }] }`.
   A record whose `base` is not the latest is not stored. The device merges
   the one in `conflicts` and sends again.
6. The other devices get accepted records as `changes` at once.

The text `ping` is answered with `pong`. The hub closes with 4000 (it does not
understand the message), 4001 (the device was removed), 4002 (another
version: the device says so and tries again), or 4003 (full: 100,000 tasks).
