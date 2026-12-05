package com.fazax.nexora

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import androidx.activity.enableEdgeToEdge
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat

class MainActivity : TauriActivity() {
  override fun onCreate(savedInstanceState: Bundle?) {
    ActivityRegistry.register(this)
    CrashLogger.install(this)
    ExitInfoLogger.capture(this)
    AlarmScheduler.scheduleAll(this)
    requestNotificationPermission()
    handleAlarmIntent(intent)
    enableEdgeToEdge()
    super.onCreate(savedInstanceState)
  }

  override fun onNewIntent(intent: Intent) {
    super.onNewIntent(intent)
    setIntent(intent)
    handleAlarmIntent(intent)
  }

  override fun onResume() {
    super.onResume()
    ActivityRegistry.register(this)
  }

  override fun onDestroy() {
    ActivityRegistry.unregister(this)
    super.onDestroy()
  }

  private fun requestNotificationPermission() {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
      val granted = ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
      if (!granted) {
        ActivityCompat.requestPermissions(this, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5252)
      }
    }
  }

  private fun handleAlarmIntent(intent: Intent?) {
    if (intent?.hasExtra("alarm_id") == true && Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
      setShowWhenLocked(true)
      setTurnScreenOn(true)
    }
  }
}
