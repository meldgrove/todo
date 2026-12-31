package io.github.meldgrove.todo

import java.security.GeneralSecurityException
import java.security.SecureRandom
import java.util.Base64
import javax.crypto.Cipher
import javax.crypto.Mac
import javax.crypto.spec.GCMParameterSpec
import javax.crypto.spec.SecretKeySpec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject

private const val PAD = 256

/** The format of a record, its first byte. It stands for one algorithm with a key of its own. */
private const val FORMAT: Byte = 2

private fun ByteArray.url() = Base64.getUrlEncoder().withoutPadding().encodeToString(this)

private fun hmac(key: ByteArray, data: ByteArray) =
    Mac.getInstance("HmacSHA256").run { init(SecretKeySpec(key, "HmacSHA256")); doFinal(data) }

fun newListKey(): String = ByteArray(32).also(SecureRandom()::nextBytes).url()

/** Encryption of what goes to the hub (docs/sync.md, "Encryption"). */
class Box(listKey: String) {
    // HKDF-SHA256 with an empty salt; one round gives the 32 bytes.
    private val secret = hmac(ByteArray(32), Base64.getUrlDecoder().decode(listKey).also { require(it.size == 32) })
    private fun derive(purpose: String) = hmac(secret, "meldgrove-todo $purpose".toByteArray() + 1)

    private val recordKey = SecretKeySpec(derive("records $FORMAT"), "AES")
    private val idKey = derive("ids")

    /** Proves to the hub that a device has this list's key, without the key. */
    val check = derive("check").url()

    /** The name the hub knows a task by. */
    fun hubId(taskId: String) = hmac(idKey, taskId.toByteArray()).copyOf(16).url()

    fun seal(record: JsonObject): String {
        val text = record.toString().toByteArray()
        val padded = text.copyOf((text.size + PAD - 1) / PAD * PAD).also { it.fill(' '.code.toByte(), text.size) }
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.ENCRYPT_MODE, recordKey)
        cipher.updateAAD(hubId(record["id"].string()!!).toByteArray())
        return Base64.getEncoder().encodeToString(byteArrayOf(FORMAT) + cipher.iv + cipher.doFinal(padded))
    }

    /** The record, or null when it was not made with this key for this id, or in a format this version does not know. */
    fun open(hubId: String, blob: String): JsonObject? = try {
        val data = Base64.getDecoder().decode(blob)
        require(data.firstOrNull() == FORMAT)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding")
        cipher.init(Cipher.DECRYPT_MODE, recordKey, GCMParameterSpec(128, data, 1, 12))
        cipher.updateAAD(hubId.toByteArray())
        val record = Json.parseToJsonElement(cipher.doFinal(data, 13, data.size - 13).decodeToString()) as? JsonObject
        record?.takeIf { it["id"].string()?.let(::hubId) == hubId }
    } catch (_: GeneralSecurityException) {
        null
    } catch (_: IllegalArgumentException) {
        // Not base64, another format, too short, or (SerializationException) not JSON.
        null
    }
}
