package com.fazax.nexora

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class AlarmReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val alarmId = intent.getStringExtra("alarm_id")
        val stored = AlarmScheduler.findAlarm(context, alarmId)
        val alarm = stored ?: AlarmScheduler.NativeAlarm(
            id = alarmId ?: "alarm",
            label = intent.getStringExtra("label") ?: "Alarm",
            time = intent.getStringExtra("time") ?: "",
            sound = intent.getStringExtra("sound") ?: "digital",
            repeatDays = intent.getStringExtra("repeat_days") ?: "daily",
            enabled = true,
            lastFiredDate = null,
            createdAt = "",
            updatedAt = "",
        )
        val triggerAt = intent.getLongExtra("trigger_at", System.currentTimeMillis()).takeIf { it > 0 } ?: System.currentTimeMillis()
        AlarmScheduler.markFiredAndScheduleNext(context, alarm, triggerAt)
        val serviceIntent = Intent(context, AlarmRingService::class.java)
            .setAction(AlarmRingService.ACTION_START)
            .putExtra("alarm_id", alarm.id)
            .putExtra("label", alarm.label)
            .putExtra("time", alarm.time)
            .putExtra("sound", alarm.sound)
        ContextCompat.startForegroundService(context, serviceIntent)
    }
}
