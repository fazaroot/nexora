package com.fazax.nexora

import android.os.Bundle
import androidx.activity.enableEdgeToEdge

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    ActivityRegistry.register(this)
    CrashLogger.install(this)
    ExitInfoLogger.capture(this)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onResume() {
    super.onResume()
    ActivityRegistry.register(this)
  }

  override fun onDestroy() {
    ActivityRegistry.unregister(this)
    super.onDestroy()
  }
}
