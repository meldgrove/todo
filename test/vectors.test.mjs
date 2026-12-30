// test/sync-vectors.json has to say what the code does: other
// implementations (android/) are tested against it.
import { test } from "node:test"
import assert from "node:assert/strict"
import { stored, vectors } from "../dev/sync-vectors.mjs"
import { Box } from "../sync/crypto.mjs"

test("the vectors are up to date (node dev/sync-vectors.mjs)", () => {
  const file = stored()
  assert.deepEqual(file, vectors(file.crypto.blobs))
})

test("the stored records can still be decrypted", () => {
  const { key, blobs } = stored().crypto
  for (const { id, blob, record } of blobs) assert.deepEqual(new Box(key).open(id, blob), record)
  assert.equal(new Box(key).open(blobs[0].id.replace(/.$/, "A"), blobs[0].blob), null)
})
