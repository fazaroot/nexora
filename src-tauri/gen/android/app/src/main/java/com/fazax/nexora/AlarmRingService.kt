package com.fazax.nexora

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.MediaPlayer
import android.media.Ringtone
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.os.VibrationEffect
import android.os.Vibrator
import androidx.core.app.NotificationCompat
import java.io.File

class AlarmRingService : Service() {
    private var mediaPlayer: MediaPlayer? = null
    private var ringtone: Ringtone? = null
    private var vibrator: Vibrator? = null

    override fun onCreate() {
        super.onCreate()
        createChannel()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == ACTION_STOP) {
            stopRinging()
            stopForeground(STOP_FOREGROUND_REMOVE)
            stopSelf()
            return START_NOT_STICKY
        }
        val alarmId = intent?.getStringExtra("alarm_id") ?: "alarm"
        val label = intent?.getStringExtra("label") ?: "Alarm"
        val time = intent?.getStringExtra("time") ?: ""
        val sound = intent?.getStringExtra("sound") ?: "digital"
        val notification = buildNotification(alarmId, label, time)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK)
        } else {
            startForeground(NOTIFICATION_ID, notification)
        }
        startSound(sound)
        startVibration()
        return START_STICKY
    }

    override fun onDestroy() {
        stopRinging()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return
        val manager = getSystemService(NotificationManager::class.java)
        val channel = NotificationChannel(CHANNEL_ID, "Alarm NEXORA", NotificationManager.IMPORTANCE_HIGH).apply {
            description = "Notifikasi alarm NEXORA yang hanya berhenti setelah PIN benar."
            setSound(null, null)
            enableVibration(false)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        manager.createNotificationChannel(channel)
    }

    private fun buildNotification(alarmId: String, label: String, time: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java)
            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP or Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("alarm_id", alarmId)
        val pendingIntent = PendingIntent.getActivity(
            this,
            alarmId.hashCode(),
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE,
        )
        return NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
            .setContentTitle("Alarm: $label")
            .setContentText("$time • Masukkan PIN di NEXORA untuk mematikan alarm.")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(false)
            .setContentIntent(pendingIntent)
            .setFullScreenIntent(pendingIntent, true)
            .build()
    }

    private fun startSound(sound: String) {
        stopSoundOnly()
        if (sound.startsWith("file:")) {
            val file = findCustomSound(sound.removePrefix("file:"))
            if (file != null) {
                try {
                    mediaPlayer = MediaPlayer().apply {
                        setAudioAttributes(alarmAudioAttributes())
                        setDataSource(file.absolutePath)
                        isLooping = true
                        prepare()
                        start()
                    }
                    return
                } catch (_: Exception) {
                    stopSoundOnly()
                }
            }
        }
        playDefaultAlarm()
    }

    private fun playDefaultAlarm() {
        val uri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM)
            ?: RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
            ?: return
        ringtone = RingtoneManager.getRingtone(this, uri)?.apply {
            audioAttributes = alarmAudioAttributes()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) isLooping = true
            play()
        }
    }

    private fun alarmAudioAttributes(): AudioAttributes = AudioAttributes.Builder()
        .setUsage(AudioAttributes.USAGE_ALARM)
        .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
        .build()

    private fun findCustomSound(id: String): File? {
        val dirs = listOf(File(dataDir, "alarm_sounds"), File(filesDir, "alarm_sounds"))
        for (dir in dirs) {
            val files = dir.listFiles() ?: continue
            val match = files.firstOrNull { it.isFile && it.name.startsWith("${id}__") }
            if (match != null) return match
        }
        return null
    }

    private fun startVibration() {
        vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator
        val pattern = longArrayOf(0, 400, 200, 400, 200, 700)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            vibrator?.vibrate(VibrationEffect.createWaveform(pattern, 0))
        } else {
            @Suppress("DEPRECATION")
            vibrator?.vibrate(pattern, 0)
        }
    }

    private fun stopRinging() {
        stopSoundOnly()
        vibrator?.cancel()
        vibrator = null
    }

    private fun stopSoundOnly() {
        try {
            mediaPlayer?.stop()
        } catch (_: Exception) {
        }
        mediaPlayer?.release()
        mediaPlayer = null
        try {
            ringtone?.stop()
        } catch (_: Exception) {
        }
        ringtone = null
    }

    companion object {
        const val ACTION_START = "com.fazax.nexora.ALARM_START"
        const val ACTION_STOP = "com.fazax.nexora.ALARM_STOP"
        private const val CHANNEL_ID = "nexora_alarm"
        private const val NOTIFICATION_ID = 7701
    }
}
