package com.fazax.nexora

import android.content.Context
import java.io.File
import java.io.PrintWriter
import java.io.StringWriter
import java.time.Instant

object CrashLogger {
    fun install(context: Context) {
        val previous = Thread.getDefaultUncaughtExceptionHandler()
        Thread.setDefaultUncaughtExceptionHandler { thread, throwable ->
            try {
                val stack = StringWriter().also { writer -> throwable.printStackTrace(PrintWriter(writer)) }.toString()
                val entry = "---\nat=${Instant.now()}\nthread=${thread.name}\n${stack}\n"
                val file = File(context.filesDir, "last_android_crash.log")
                val existing = if (file.exists()) file.readText() else ""
                var combined = existing + entry
                if (combined.length > 20000) combined = combined.takeLast(20000)
                file.writeText(combined)
                try { File(context.dataDir, "last_android_crash.log").writeText(combined) } catch (_: Exception) {}
            } catch (_: Exception) {
            }
            if (previous != null) {
                previous.uncaughtException(thread, throwable)
            } else {
                android.os.Process.killProcess(android.os.Process.myPid())
                kotlin.system.exitProcess(10)
            }
        }
    }
}
