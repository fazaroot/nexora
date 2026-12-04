package com.fazax.nexora

import android.app.Activity
import android.content.Context
import android.os.Build
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import androidx.biometric.BiometricManager
import androidx.biometric.BiometricPrompt
import androidx.core.content.ContextCompat
import androidx.fragment.app.FragmentActivity
import org.json.JSONObject
import java.security.KeyStore
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicReference
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

object BiometricVault {
    private const val KEY_ALIAS = "nexora_vault_biometric_key"
    private const val PREFS = "nexora_biometric_vault"
    private const val PREF_WRAPPED_KEY = "wrapped_key"
    private const val PREF_IV = "iv"
    private const val PREF_ENABLED = "enabled"

    @JvmStatic
    fun status(activity: Activity): String {
        return try {
            val manager = BiometricManager.from(activity)
            val result = manager.canAuthenticate(BiometricManager.Authenticators.BIOMETRIC_STRONG)
            val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            JSONObject()
                .put("available", result == BiometricManager.BIOMETRIC_SUCCESS)
                .put("enabled", prefs.getBoolean(PREF_ENABLED, false) && prefs.contains(PREF_WRAPPED_KEY) && keyExists())
                .put("error", biometricError(result))
                .toString()
        } catch (error: Throwable) {
            errorJson(error.message ?: "Biometric status failed")
        }
    }

    @JvmStatic
    fun enable(activity: Activity, vaultKeyBase64: String): String {
        return try {
            val fragmentActivity = activity as? FragmentActivity ?: return errorJson("Activity does not support BiometricPrompt")
            val vaultKey = Base64.decode(vaultKeyBase64, Base64.NO_WRAP)
            if (vaultKey.size != 32) return errorJson("Vault key length is invalid")
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.ENCRYPT_MODE, getOrCreateKey())
            val result = authenticate(fragmentActivity, cipher, "Aktifkan biometric NEXORA", "Konfirmasi untuk melindungi vault VPS")
            val authedCipher = result.cipher ?: return errorJson(result.error ?: "Biometric authentication failed")
            val encrypted = authedCipher.doFinal(vaultKey)
            activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit()
                .putString(PREF_WRAPPED_KEY, Base64.encodeToString(encrypted, Base64.NO_WRAP))
                .putString(PREF_IV, Base64.encodeToString(authedCipher.iv, Base64.NO_WRAP))
                .putBoolean(PREF_ENABLED, true)
                .apply()
            JSONObject().put("ok", true).put("enabled", true).toString()
        } catch (error: Throwable) {
            errorJson(error.message ?: "Biometric enable failed")
        }
    }

    @JvmStatic
    fun unlock(activity: Activity): String {
        return try {
            val fragmentActivity = activity as? FragmentActivity ?: return errorJson("Activity does not support BiometricPrompt")
            val prefs = activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
            val wrapped = prefs.getString(PREF_WRAPPED_KEY, null) ?: return errorJson("Biometric vault is not enabled")
            val iv = prefs.getString(PREF_IV, null) ?: return errorJson("Biometric vault IV is missing")
            val cipher = Cipher.getInstance("AES/GCM/NoPadding")
            cipher.init(Cipher.DECRYPT_MODE, getOrCreateKey(), GCMParameterSpec(128, Base64.decode(iv, Base64.NO_WRAP)))
            val result = authenticate(fragmentActivity, cipher, "Buka vault NEXORA", "Gunakan sidik jari atau biometrik kuat")
            val authedCipher = result.cipher ?: return errorJson(result.error ?: "Biometric authentication failed")
            val vaultKey = authedCipher.doFinal(Base64.decode(wrapped, Base64.NO_WRAP))
            JSONObject().put("ok", true).put("vault_key_base64", Base64.encodeToString(vaultKey, Base64.NO_WRAP)).toString()
        } catch (error: Throwable) {
            errorJson(error.message ?: "Biometric unlock failed")
        }
    }

    @JvmStatic
    fun disable(activity: Activity): String {
        return try {
            activity.getSharedPreferences(PREFS, Context.MODE_PRIVATE).edit().clear().apply()
            val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
            if (keyStore.containsAlias(KEY_ALIAS)) keyStore.deleteEntry(KEY_ALIAS)
            JSONObject().put("ok", true).put("enabled", false).toString()
        } catch (error: Throwable) {
            errorJson(error.message ?: "Biometric disable failed")
        }
    }

    private data class AuthResult(val cipher: Cipher?, val error: String?)

    private fun authenticate(activity: FragmentActivity, cipher: Cipher, title: String, subtitle: String): AuthResult {
        val latch = CountDownLatch(1)
        val result = AtomicReference(AuthResult(null, "Biometric prompt timed out"))
        activity.runOnUiThread {
            try {
                val prompt = BiometricPrompt(
                    activity,
                    ContextCompat.getMainExecutor(activity),
                    object : BiometricPrompt.AuthenticationCallback() {
                        override fun onAuthenticationSucceeded(authResult: BiometricPrompt.AuthenticationResult) {
                            result.set(AuthResult(authResult.cryptoObject?.cipher, null))
                            latch.countDown()
                        }

                        override fun onAuthenticationError(errorCode: Int, errString: CharSequence) {
                            result.set(AuthResult(null, errString.toString()))
                            latch.countDown()
                        }
                    }
                )
                val info = BiometricPrompt.PromptInfo.Builder()
                    .setTitle(title)
                    .setSubtitle(subtitle)
                    .setNegativeButtonText("Batal")
                    .setAllowedAuthenticators(BiometricManager.Authenticators.BIOMETRIC_STRONG)
                    .build()
                prompt.authenticate(info, BiometricPrompt.CryptoObject(cipher))
            } catch (error: Throwable) {
                result.set(AuthResult(null, error.message ?: "Biometric prompt failed"))
                latch.countDown()
            }
        }
        latch.await(120, TimeUnit.SECONDS)
        return result.get()
    }

    private fun getOrCreateKey(): SecretKey {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        (keyStore.getEntry(KEY_ALIAS, null) as? KeyStore.SecretKeyEntry)?.let { return it.secretKey }
        val generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore")
        val builder = KeyGenParameterSpec.Builder(KEY_ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
            .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
            .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
            .setKeySize(256)
            .setUserAuthenticationRequired(true)
            .setInvalidatedByBiometricEnrollment(true)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
            builder.setUserAuthenticationParameters(0, KeyProperties.AUTH_BIOMETRIC_STRONG)
        } else {
            @Suppress("DEPRECATION")
            builder.setUserAuthenticationValidityDurationSeconds(-1)
        }
        generator.init(builder.build())
        return generator.generateKey()
    }

    private fun keyExists(): Boolean {
        val keyStore = KeyStore.getInstance("AndroidKeyStore").apply { load(null) }
        return keyStore.containsAlias(KEY_ALIAS)
    }

    private fun biometricError(result: Int): String? {
        return when (result) {
            BiometricManager.BIOMETRIC_SUCCESS -> null
            BiometricManager.BIOMETRIC_ERROR_NO_HARDWARE -> "Perangkat tidak punya hardware biometrik kuat"
            BiometricManager.BIOMETRIC_ERROR_HW_UNAVAILABLE -> "Hardware biometrik sedang tidak tersedia"
            BiometricManager.BIOMETRIC_ERROR_NONE_ENROLLED -> "Belum ada sidik jari/biometrik kuat terdaftar"
            BiometricManager.BIOMETRIC_ERROR_SECURITY_UPDATE_REQUIRED -> "Perangkat butuh update keamanan untuk biometrik"
            BiometricManager.BIOMETRIC_ERROR_UNSUPPORTED -> "Biometrik kuat tidak didukung"
            else -> "Biometrik kuat tidak tersedia"
        }
    }

    private fun errorJson(message: String): String = JSONObject().put("ok", false).put("error", message).toString()
}
