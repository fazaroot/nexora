package com.fazax.nexora

import android.app.ActivityManager
import android.app.ApplicationExitInfo
import android.content.Context
import android.os.Build
import java.io.File
import java.time.Instant

object ExitInfoLogger {
    fun capture(context: Context) {
        val text = StringBuilder()
        text.append("Riwayat keluar proses Android untuk ${context.packageName}\n")
        text.append("Dicatat saat aplikasi dibuka: ${Instant.now()}\n")
        text.append("sdk=${Build.VERSION.SDK_INT}\n")
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.R) {
            text.append("status=tidak tersedia sebelum Android 11\n")
            writeLogs(context, text.toString())
            return
        }
        try {
            val manager = context.getSystemService(ActivityManager::class.java)
            if (manager == null) {
                text.append("status=ActivityManager tidak tersedia\n")
                writeLogs(context, text.toString())
                return
            }
            val exits = manager.getHistoricalProcessExitReasons(context.packageName, 0, 10)
            text.append("exit_count=${exits.size}\n")
            if (exits.isEmpty()) {
                text.append("status=Android tidak mengembalikan riwayat keluar untuk paket ini\n")
                writeLogs(context, text.toString())
                return
            }
            for (info in exits) {
                text.append("\n---\n")
                text.append("timestamp=${Instant.ofEpochMilli(info.timestamp)}\n")
                text.append("reason=${reasonName(info.reason)} (${info.reason})\n")
                text.append("status=${info.status}\n")
                text.append("pid=${info.pid}\n")
                text.append("process=${info.processName}\n")
                text.append("importance=${info.importance}\n")
                text.append("pss_kb=${info.pss}\n")
                text.append("rss_kb=${info.rss}\n")
                text.append("description=${info.description ?: ""}\n")
                appendTrace(context, info, text)
            }
            writeLogs(context, text.toString().take(30000))
        } catch (error: Exception) {
            text.append("status=gagal membaca riwayat keluar Android\n")
            text.append("error=${error.javaClass.simpleName}: ${error.message ?: ""}\n")
            writeLogs(context, text.toString().take(30000))
        }
    }

    private fun writeLogs(context: Context, content: String) {
        try { File(context.filesDir, "last_android_exit.log").writeText(content) } catch (_: Exception) {}
        try { File(context.dataDir, "last_android_exit.log").writeText(content) } catch (_: Exception) {}
    }

    private fun appendTrace(context: Context, info: ApplicationExitInfo, text: StringBuilder) {
        if (info.reason != ApplicationExitInfo.REASON_ANR && info.reason != ApplicationExitInfo.REASON_CRASH_NATIVE) return
        try {
            val stream = info.traceInputStream ?: run {
                text.append("trace=tidak tersedia dari Android\n")
                return
            }
            val bytes = stream.use { it.readBytes() }
            if (info.reason == ApplicationExitInfo.REASON_ANR) {
                text.append("trace_anr:\n")
                text.append(String(bytes, Charsets.UTF_8).take(12000))
                text.append("\n")
            } else {
                val file = File(context.filesDir, "tombstone-${info.timestamp}.pb")
                file.writeBytes(bytes)
                text.append("trace_native_file=${file.name}\n")
                text.append("trace_native_bytes=${bytes.size}\n")
                text.append("trace_native_strings:\n")
                text.append(extractPrintableStrings(bytes).take(12000))
                text.append("\n")
            }
        } catch (error: Exception) {
            text.append("trace_error=${error.message ?: error.javaClass.simpleName}\n")
        }
    }

    private fun extractPrintableStrings(bytes: ByteArray): String {
        val out = StringBuilder()
        val current = StringBuilder()
        fun flush() {
            if (current.length >= 4) out.append(current).append('\n')
            current.clear()
        }
        for (byte in bytes) {
            val value = byte.toInt() and 0xff
            if (value in 32..126) current.append(value.toChar()) else flush()
            if (out.length > 14000) break
        }
        flush()
        return out.toString()
    }

    private fun reasonName(reason: Int): String = when (reason) {
        ApplicationExitInfo.REASON_UNKNOWN -> "UNKNOWN"
        ApplicationExitInfo.REASON_EXIT_SELF -> "EXIT_SELF"
        ApplicationExitInfo.REASON_SIGNALED -> "SIGNALED"
        ApplicationExitInfo.REASON_LOW_MEMORY -> "LOW_MEMORY"
        ApplicationExitInfo.REASON_CRASH -> "CRASH"
        ApplicationExitInfo.REASON_CRASH_NATIVE -> "CRASH_NATIVE"
        ApplicationExitInfo.REASON_ANR -> "ANR"
        ApplicationExitInfo.REASON_INITIALIZATION_FAILURE -> "INITIALIZATION_FAILURE"
        ApplicationExitInfo.REASON_PERMISSION_CHANGE -> "PERMISSION_CHANGE"
        ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE -> "EXCESSIVE_RESOURCE_USAGE"
        ApplicationExitInfo.REASON_USER_REQUESTED -> "USER_REQUESTED"
        ApplicationExitInfo.REASON_USER_STOPPED -> "USER_STOPPED"
        ApplicationExitInfo.REASON_DEPENDENCY_DIED -> "DEPENDENCY_DIED"
        ApplicationExitInfo.REASON_OTHER -> "OTHER"
        else -> "REASON_$reason"
    }
}
