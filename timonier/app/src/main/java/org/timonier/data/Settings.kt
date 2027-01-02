package org.timonier.data

import android.content.Context
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.asStateFlow
import org.timonier.BuildConfig
import org.timonier.core.Autonomy
import org.timonier.core.Endpoint
import org.timonier.core.TargetKind
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

data class Provider(val name: String, val baseUrl: String, val keyPage: String)

val PROVIDERS = listOf(
    Provider("NVIDIA", "https://integrate.api.nvidia.com/v1", "https://build.nvidia.com"),
    Provider("OpenRouter", "https://openrouter.ai/api/v1", "https://openrouter.ai/keys"),
    Provider("OpenAI", "https://api.openai.com/v1", "https://platform.openai.com/api-keys"),
    Provider("Autre", "", ""),
)

data class Config(
    val endpoint: Endpoint = Endpoint(PROVIDERS[0].baseUrl, "", "", ""),
    val verified: Boolean = false,
    val maxPredictions: Int = 80,
    val target: TargetKind = TargetKind.BROWSER,
    val autonomy: Autonomy = Autonomy.ASK_ALL,
)

/** Preferences. The API key is encrypted with a key that never leaves the Android Keystore. */
class Settings(context: Context) {
    private val prefs = context.getSharedPreferences("settings", Context.MODE_PRIVATE)
    private val flow = MutableStateFlow(load())
    val config = flow.asStateFlow()

    private fun load() = Config(
        Endpoint(
            prefs.getString("baseUrl", null) ?: PROVIDERS[0].baseUrl,
            prefs.getString("key", null)?.let { runCatching { decrypt(it) }.getOrNull() }.orEmpty(),
            prefs.getString("planning", null).orEmpty(),
            prefs.getString("general", null).orEmpty(),
        ),
        prefs.getBoolean("verified", false),
        prefs.getInt("maxPredictions", 80),
        TargetKind.entries.firstOrNull { BuildConfig.PHONE && it.name == prefs.getString("target", null) } ?: TargetKind.BROWSER,
        Autonomy.entries.firstOrNull { it.name == prefs.getString("autonomy", null) } ?: Autonomy.ASK_ALL,
    )

    fun save(config: Config) {
        val e = config.endpoint
        prefs.edit()
            .putString("baseUrl", e.baseUrl)
            .putString("key", if (e.apiKey.isEmpty()) null else encrypt(e.apiKey))
            .putString("planning", e.planningModel).putString("general", e.generalModel)
            .putBoolean("verified", config.verified).putInt("maxPredictions", config.maxPredictions)
            .putString("target", config.target.name).putString("autonomy", config.autonomy.name)
            .apply()
        flow.value = config
    }

    private fun secret(): SecretKey {
        val store = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
        return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore").apply {
            init(KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
                .setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).build())
        }.generateKey()
    }

    private fun encrypt(text: String): String {
        val cipher = Cipher.getInstance(MODE).apply { init(Cipher.ENCRYPT_MODE, secret()) }
        return Base64.encodeToString(cipher.iv + cipher.doFinal(text.toByteArray()), Base64.NO_WRAP)
    }

    private fun decrypt(text: String): String {
        val raw = Base64.decode(text, Base64.NO_WRAP)
        val cipher = Cipher.getInstance(MODE).apply { init(Cipher.DECRYPT_MODE, secret(), GCMParameterSpec(128, raw, 0, 12)) }
        return String(cipher.doFinal(raw, 12, raw.size - 12))
    }

    private companion object {
        const val ALIAS = "timonier-api-key"
        const val MODE = "AES/GCM/NoPadding"
    }
}
