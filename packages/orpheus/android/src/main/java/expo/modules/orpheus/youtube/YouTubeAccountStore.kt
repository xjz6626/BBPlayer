package expo.modules.orpheus.youtube

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.AtomicFile
import java.io.File
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec
import kotlinx.serialization.encodeToString

/** Keystore-backed credentials, excluded from Android and BBPlayer backups. */
internal class YouTubeAccountStore(context: Context) {
    private val file = AtomicFile(File(context.noBackupFilesDir, "youtube-music-session"))
    private fun key(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return store.getKey("BBPlayer.YouTubeMusic", null) as? SecretKey ?: KeyGenerator.getInstance(
            KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder("BBPlayer.YouTubeMusic", KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    fun read(): YouTubeSession? = synchronized(lock) {
        if (!file.baseFile.exists()) return null
        runCatching {
            val bytes = file.readFully()
            require(bytes.size > 12)
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, bytes.copyOfRange(0, 12)))
            YouTubeMusicClient.json.decodeFromString<YouTubeSession>(String(cipher.doFinal(bytes.copyOfRange(12, bytes.size)), Charsets.UTF_8))
        }.getOrElse { file.delete(); null }
    }

    fun save(session: YouTubeSession) = synchronized(lock) {
        require(session.account != null)
        val cipher = Cipher.getInstance("AES/GCM/NoPadding").apply { init(Cipher.ENCRYPT_MODE, key()) }
        val bytes = cipher.iv + cipher.doFinal(YouTubeMusicClient.json.encodeToString(session).toByteArray())
        val output = file.startWrite()
        try { output.write(bytes); file.finishWrite(output) }
        catch (error: Exception) { file.failWrite(output); throw error }
    }

    fun updateCookies(requestSession: YouTubeSession, updatedCookie: String) = synchronized(lock) {
        val stored = read() ?: return@synchronized
        if (stored.account?.revision != requestSession.account?.revision) return@synchronized

        // Keep rotations already saved by concurrent responses to the same session.
        val requested = parseCookieHeader(requestSession.cookie)
        val current = parseCookieHeader(stored.cookie)
        val changes = parseCookieHeader(updatedCookie).filter { (name, value) ->
            requested[name] != value && current[name] == requested[name]
        }
        if (changes.isNotEmpty()) {
            val cookie = (current + changes).entries.joinToString("; ") { (name, value) -> "$name=$value" }
            save(stored.copy(cookie = cookie))
        }
    }

    fun clear() = synchronized(lock) { file.delete() }

    companion object { private val lock = Any() }
}
