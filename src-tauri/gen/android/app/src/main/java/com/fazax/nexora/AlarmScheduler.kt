package com.fazax.nexora

import android.Manifest
import android.app.AlarmManager
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.net.Uri
import android.os.Build
import android.provider.Settings
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.Calendar
import java.util.Locale

object AlarmScheduler {
    private const val PREFS = "nexora_alarms"
    private const val KEY_ALARMS = "alarms_json"
    private const val KEY_SCHEDULED_IDS = "scheduled_ids"
    private const val KEY_FIRED_DATES = "fired_dates_json"
    private const val KEY_RINGING = "ringing_json"
    private const val KEY_NEXT_TRIGGER = "next_trigger_at"
    const val ACTION_FIRE = "com.fazax.nexora.ALARM_FIRE"

    data class NativeAlarm(
        val id: String,
        val label: String,
        val time: String,
        val sound: String,
        val repeatDays: String,
        val enabled: Boolean,
        val lastFiredDate: String?,
        val createdAt: String,
        val updatedAt: String,
    ) {
        fun toJson(): JSONObject = JSONObject()
            .put("id", id)
            .put("label", label)
            .put("time", time)
            .put("sound", sound)
            .put("repeat_days", repeatDays)
            .put("enabled", enabled)
            .put("last_fired_date", lastFiredDate ?: JSONObject.NULL)
            .put("created_at", createdAt)
            .put("updated_at", updatedAt)
    }

    @JvmStatic
    fun sync(context: Context, alarmsJson: String): String {
        prefs(context).edit().putString(KEY_ALARMS, alarmsJson).apply()
        scheduleAllInternal(context, emptyMap())
        return statusJson(context)
    }

    @JvmStatic
    fun scheduleAll(context: Context): String {
        scheduleAllInternal(context, emptyMap())
        return statusJson(context)
    }

    @JvmStatic
    fun status(context: Context): String = statusJson(context)

    @JvmStatic
    fun ringingAlarm(context: Context): String {
        val raw = prefs(context).getString(KEY_RINGING, null)
        return if (raw.isNullOrBlank()) "{}" else raw
    }

    @JvmStatic
    fun stopRinging(context: Context): String {
        prefs(context).edit().remove(KEY_RINGING).apply()
        val stopIntent = Intent(context, AlarmRingService::class.java).setAction(AlarmRingService.ACTION_STOP)
        try {
            context.startService(stopIntent)
        } catch (_: Exception) {
        }
        scheduleAllInternal(context, emptyMap())
        return statusJson(context)
    }

    @JvmStatic
    fun requestAlarmPermissions(context: Context): String {
        val activity = ActivityRegistry.current()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && activity != null) {
            val granted = ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
            if (!granted) {
                ActivityCompat.requestPermissions(activity, arrayOf(Manifest.permission.POST_NOTIFICATIONS), 5252)
            }
        }
        if (!exactAllowed(context)) {
            openSettings(context, Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM).setData(Uri.parse("package:${context.packageName}")))
        } else if (!fullScreenAllowed(context) && Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            openSettings(context, Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT).setData(Uri.parse("package:${context.packageName}")))
        }
        scheduleAllInternal(context, emptyMap())
        return statusJson(context)
    }

    fun findAlarm(context: Context, alarmId: String?): NativeAlarm? {
        if (alarmId.isNullOrBlank()) return null
        return parseAlarms(prefs(context).getString(KEY_ALARMS, "[]") ?: "[]").firstOrNull { it.id == alarmId }
    }

    fun markFiredAndScheduleNext(context: Context, alarm: NativeAlarm, triggerAt: Long) {
        val triggerDate = dateString(triggerAt)
        val fired = firedDates(context)
        fired.put(alarm.id, triggerDate)
        prefs(context).edit()
            .putString(KEY_FIRED_DATES, fired.toString())
            .putString(KEY_RINGING, alarm.toJson().put("trigger_at", triggerAt).put("trigger_date", triggerDate).toString())
            .apply()
        scheduleAllInternal(context, mapOf(alarm.id to triggerAt + 60_000L))
    }

    private fun scheduleAllInternal(context: Context, afterMillisById: Map<String, Long>) {
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        val prefs = prefs(context)
        val previousIds = parseStringArray(prefs.getString(KEY_SCHEDULED_IDS, "[]") ?: "[]")
        for (id in previousIds) {
            alarmManager.cancel(operationPendingIntent(context, id, null, 0L))
        }
        val alarms = parseAlarms(prefs.getString(KEY_ALARMS, "[]") ?: "[]")
        val scheduledIds = JSONArray()
        var nextTriggerAt: Long? = null
        val now = System.currentTimeMillis()
        for (alarm in alarms) {
            if (!alarm.enabled) continue
            val from = maxOf(now, afterMillisById[alarm.id] ?: now)
            val triggerAt = nextTrigger(context, alarm, from) ?: continue
            val operation = operationPendingIntent(context, alarm.id, alarm, triggerAt)
            val showIntent = PendingIntent.getActivity(
                context,
                requestCode(alarm.id) + 100_000,
                Intent(context, MainActivity::class.java)
                    .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
                    .putExtra("alarm_id", alarm.id),
                PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
            )
            try {
                if (exactAllowed(context)) {
                    alarmManager.setAlarmClock(AlarmManager.AlarmClockInfo(triggerAt, showIntent), operation)
                } else {
                    alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, operation)
                }
            } catch (_: SecurityException) {
                alarmManager.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, operation)
            }
            scheduledIds.put(alarm.id)
            val currentNext = nextTriggerAt
            if (currentNext == null || triggerAt < currentNext) nextTriggerAt = triggerAt
        }
        prefs.edit()
            .putString(KEY_SCHEDULED_IDS, scheduledIds.toString())
            .putLong(KEY_NEXT_TRIGGER, nextTriggerAt ?: 0L)
            .apply()
    }

    private fun nextTrigger(context: Context, alarm: NativeAlarm, fromMillis: Long): Long? {
        val parts = alarm.time.split(":")
        if (parts.size != 2) return null
        val hour = parts[0].toIntOrNull() ?: return null
        val minute = parts[1].toIntOrNull() ?: return null
        if (hour !in 0..23 || minute !in 0..59) return null
        val firedDate = firedDates(context).optString(alarm.id, "")
        val candidate = Calendar.getInstance().apply {
            timeInMillis = fromMillis
            set(Calendar.HOUR_OF_DAY, hour)
            set(Calendar.MINUTE, minute)
            set(Calendar.SECOND, 0)
            set(Calendar.MILLISECOND, 0)
        }
        if (candidate.timeInMillis <= fromMillis) candidate.add(Calendar.DAY_OF_YEAR, 1)
        repeat(9) {
            val candidateDate = dateString(candidate.timeInMillis)
            val jsDay = candidate.get(Calendar.DAY_OF_WEEK) - 1
            if (repeatMatches(alarm.repeatDays, jsDay) && candidateDate != firedDate && candidateDate != alarm.lastFiredDate) {
                return candidate.timeInMillis
            }
            candidate.add(Calendar.DAY_OF_YEAR, 1)
        }
        return null
    }

    private fun repeatMatches(repeatDays: String, jsDay: Int): Boolean {
        if (repeatDays == "daily") return true
        return repeatDays.split(",").mapNotNull { it.trim().toIntOrNull() }.contains(jsDay)
    }

    private fun operationPendingIntent(context: Context, alarmId: String, alarm: NativeAlarm?, triggerAt: Long): PendingIntent {
        val intent = Intent(context, AlarmReceiver::class.java)
            .setAction(ACTION_FIRE)
            .setData(Uri.parse("nexora://alarm/$alarmId"))
            .putExtra("alarm_id", alarmId)
            .putExtra("trigger_at", triggerAt)
        if (alarm != null) {
            intent.putExtra("label", alarm.label)
                .putExtra("time", alarm.time)
                .putExtra("sound", alarm.sound)
                .putExtra("repeat_days", alarm.repeatDays)
                .putExtra("trigger_date", dateString(triggerAt))
        }
        return PendingIntent.getBroadcast(
            context,
            requestCode(alarmId),
            intent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
    }

    private fun requestCode(alarmId: String): Int = alarmId.hashCode() and 0x3fffffff

    private fun parseAlarms(raw: String): List<NativeAlarm> {
        val result = mutableListOf<NativeAlarm>()
        try {
            val array = JSONArray(raw)
            for (index in 0 until array.length()) {
                val item = array.optJSONObject(index) ?: continue
                val id = item.optString("id")
                if (id.isBlank()) continue
                result.add(
                    NativeAlarm(
                        id = id,
                        label = item.optString("label", "Alarm"),
                        time = item.optString("time", "05:30"),
                        sound = item.optString("sound", "digital"),
                        repeatDays = item.optString("repeat_days", "daily"),
                        enabled = item.optBoolean("enabled", true),
                        lastFiredDate = if (item.isNull("last_fired_date")) null else item.optString("last_fired_date").takeIf { it.isNotBlank() },
                        createdAt = item.optString("created_at", ""),
                        updatedAt = item.optString("updated_at", ""),
                    ),
                )
            }
        } catch (_: Exception) {
        }
        return result
    }

    private fun parseStringArray(raw: String): List<String> {
        val result = mutableListOf<String>()
        try {
            val array = JSONArray(raw)
            for (index in 0 until array.length()) {
                val value = array.optString(index)
                if (value.isNotBlank()) result.add(value)
            }
        } catch (_: Exception) {
        }
        return result
    }

    private fun firedDates(context: Context): JSONObject {
        val raw = prefs(context).getString(KEY_FIRED_DATES, "{}") ?: "{}"
        return try {
            JSONObject(raw)
        } catch (_: Exception) {
            JSONObject()
        }
    }

    private fun statusJson(context: Context): String {
        val prefs = prefs(context)
        val scheduledCount = parseStringArray(prefs.getString(KEY_SCHEDULED_IDS, "[]") ?: "[]").size
        val nextTrigger = prefs.getLong(KEY_NEXT_TRIGGER, 0L)
        val exact = exactAllowed(context)
        val notifications = notificationsAllowed(context)
        val fullScreen = fullScreenAllowed(context)
        val message = when {
            !notifications -> "Izin notifikasi belum aktif; alarm bisa berbunyi tetapi notifikasi mungkin tidak tampil."
            !exact -> "Izin alarm exact belum aktif; NEXORA memakai alarm while-idle dan bisa terlambat di mode hemat baterai."
            !fullScreen -> "Izin full-screen belum aktif; notifikasi dan suara tetap jalan, layar alarm mungkin tidak terbuka otomatis."
            scheduledCount > 0 -> "Alarm native Android terjadwal."
            else -> "Belum ada alarm aktif yang terjadwal."
        }
        return JSONObject()
            .put("available", true)
            .put("exact_allowed", exact)
            .put("notification_allowed", notifications)
            .put("full_screen_allowed", fullScreen)
            .put("scheduled_count", scheduledCount)
            .put("next_trigger_at", if (nextTrigger > 0) nextTrigger else JSONObject.NULL)
            .put("message", message)
            .toString()
    }

    private fun exactAllowed(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.S) return true
        val alarmManager = context.getSystemService(Context.ALARM_SERVICE) as AlarmManager
        return alarmManager.canScheduleExactAlarms()
    }

    private fun notificationsAllowed(context: Context): Boolean {
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (!manager.areNotificationsEnabled()) return false
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            return ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    private fun fullScreenAllowed(context: Context): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.UPSIDE_DOWN_CAKE) return true
        val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        return manager.canUseFullScreenIntent()
    }

    private fun openSettings(context: Context, intent: Intent) {
        try {
            val activity = ActivityRegistry.current()
            if (activity != null) {
                activity.startActivity(intent)
            } else {
                context.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
            }
        } catch (_: Exception) {
        }
    }

    private fun dateString(millis: Long): String = SimpleDateFormat("yyyy-MM-dd", Locale.US).format(millis)

    private fun prefs(context: Context) = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
}
