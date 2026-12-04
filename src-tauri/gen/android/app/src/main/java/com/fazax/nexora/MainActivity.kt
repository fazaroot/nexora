package com.fazax.nexora

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    CrashLogger.install(this)
    ExitInfoLogger.capture(this)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }
}
