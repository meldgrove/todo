// Encryption of what goes to the hub (docs/sync.md, "Encryption"). The hub
// sees neither the tasks nor their ids.
import { createCipheriv, createDecipheriv, createHmac, hkdfSync, randomBytes } from "node:crypto"

const PAD = 256
// The format of a record, its first byte. It stands for one algorithm with a
// key of its own, so another algorithm is a new number.
const FORMAT = 2

const derive = (listKey, purpose) => Buffer.from(hkdfSync("sha256", listKey, Buffer.alloc(0), `meldgrove-todo ${purpose}`, 32))

export const newListKey = () => randomBytes(32).toString("base64url")

export class Box {
  constructor(listKey) {
    const key = Buffer.from(listKey, "base64url")
    if (key.length !== 32) throw new Error("the list key is not valid")
    this.recordKey = derive(key, `records ${FORMAT}`)
    this.idKey = derive(key, "ids")
    // Proves to the hub that a device has this list's key, without the key.
    this.check = derive(key, "check").toString("base64url")
  }

  // The name the hub knows a task by.
  hubId(taskId) {
    return createHmac("sha256", this.idKey).update(taskId).digest().subarray(0, 16).toString("base64url")
  }

  // Padded, so the length says little about the task.
  seal(record) {
    let text = Buffer.from(JSON.stringify(record))
    text = Buffer.concat([text, Buffer.alloc((PAD - (text.length % PAD)) % PAD, " ")])
    const nonce = randomBytes(12)
    const cipher = createCipheriv("aes-256-gcm", this.recordKey, nonce)
    cipher.setAAD(Buffer.from(this.hubId(record.id)))
    return Buffer.concat([Buffer.from([FORMAT]), nonce, cipher.update(text), cipher.final(), cipher.getAuthTag()]).toString("base64")
  }

  // The record, or null when it was not made with this key for this id, or in
  // a format this version does not know.
  open(hubId, blob) {
    try {
      const sealed = Buffer.from(blob, "base64")
      if (sealed[0] !== FORMAT) return null
      const data = sealed.subarray(1)
      const decipher = createDecipheriv("aes-256-gcm", this.recordKey, data.subarray(0, 12), { authTagLength: 16 })
      decipher.setAAD(Buffer.from(hubId))
      decipher.setAuthTag(data.subarray(-16))
      const record = JSON.parse(Buffer.concat([decipher.update(data.subarray(12, -16)), decipher.final()]).toString())
      return this.hubId(record.id) === hubId ? record : null
    } catch {
      return null
    }
  }
}
