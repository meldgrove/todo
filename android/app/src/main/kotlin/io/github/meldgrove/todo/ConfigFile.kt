package io.github.meldgrove.todo

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.io.IOException
import java.security.GeneralSecurityException
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.json.Json
import kotlinx.serialization.json.JsonObject
import kotlinx.serialization.json.JsonPrimitive

private const val ALIAS = "sync"
private const val CIPHER = "AES/GCM/NoPadding"

/**
 * The connection to the hub, encrypted with a key that never leaves the phone.
 * Not part of backups: another phone has to be added on its own.
 */
class ConfigFile(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "sync"))

    /** null when this phone does not sync, or the key is gone. */
    fun read(): HubConfig? = try {
        val data = file.readFully()
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, data, 0, 12))
        val json = Json.parseToJsonElement(cipher.doFinal(data, 12, data.size - 12).decodeToString()) as JsonObject
        fun value(name: String) = json[name].string()!!
        HubConfig(value("hub"), value("device"), value("token"), value("key"))
    } catch (_: IOException) {
        null
    } catch (_: GeneralSecurityException) {
        null
    }

    fun write(config: HubConfig?) {
        if (config == null) {
            file.delete()
            return
        }
        val json = JsonObject(mapOf("hub" to config.hub, "device" to config.device, "token" to config.token, "key" to config.key).mapValues { JsonPrimitive(it.value) })
        val cipher = Cipher.getInstance(CIPHER)
        cipher.init(Cipher.ENCRYPT_MODE, key())
        val data = cipher.iv + cipher.doFinal(json.toString().toByteArray())
        val stream = file.startWrite()
        try {
            stream.write(data)
            file.finishWrite(stream)
        } catch (e: IOException) {
            file.failWrite(stream)
            throw e
        }
    }

    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as SecretKey?)?.let { return it }
        val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .build()
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").run { init(spec); generateKey() }
    }
}
