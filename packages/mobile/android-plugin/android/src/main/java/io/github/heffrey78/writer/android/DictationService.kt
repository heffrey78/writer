package io.github.heffrey78.writer.android

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder

/**
 * Dictation listening with the screen locked or the app in the background (#262): a foreground
 * service of the microphone type, which Android requires for a recording app it can't see. It holds
 * nothing itself (the app's Rust hears, and keeps each phrase in the dictation's file): it keeps the
 * app alive and the microphone allowed, and shows a notification with the last phrase kept, Pause
 * and Done. Started while the app is in front, as Android 14 requires of a microphone service.
 */
class DictationService : Service() {
    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        when (intent?.action) {
            PAUSE, DONE -> onAction?.invoke(if (intent.action == PAUSE) "pause" else "done")
            STOP -> {
                stopForeground(STOP_FOREGROUND_REMOVE)
                stopSelf()
                return START_NOT_STICKY
            }
            else -> show(intent?.getStringExtra(TEXT) ?: "")
        }
        return START_NOT_STICKY
    }

    private fun show(text: String) {
        val manager = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) manager.createNotificationChannel(NotificationChannel(CHANNEL, "Dictation", NotificationManager.IMPORTANCE_LOW).apply { description = "While Writer is listening" })
        val open = PendingIntent.getActivity(this, 0, packageManager.getLaunchIntentForPackage(packageName), PendingIntent.FLAG_IMMUTABLE)
        val action = { name: String, code: Int -> PendingIntent.getService(this, code, Intent(this, DictationService::class.java).setAction(name), PendingIntent.FLAG_IMMUTABLE) }
        val builder = if (Build.VERSION.SDK_INT >= 26) Notification.Builder(this, CHANNEL) else @Suppress("DEPRECATION") Notification.Builder(this)
        val note = builder
            .setSmallIcon(android.R.drawable.ic_btn_speak_now)
            .setContentTitle("Dictating")
            .setContentText(if (text.isBlank()) "Writer is listening. What you say is kept on this phone." else "Kept: “$text”")
            .setContentIntent(open)
            .setOngoing(true)
            .addAction(Notification.Action.Builder(null, "Pause", action(PAUSE, 1)).build())
            .addAction(Notification.Action.Builder(null, "Done", action(DONE, 2)).build())
            .build()
        if (Build.VERSION.SDK_INT >= 29) startForeground(NOTE, note, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
        else startForeground(NOTE, note)
    }

    companion object {
        const val CHANNEL = "dictation"
        const val NOTE = 254
        const val TEXT = "text"
        const val STOP = "io.github.heffrey78.writer.dictation.STOP"
        const val PAUSE = "io.github.heffrey78.writer.dictation.PAUSE"
        const val DONE = "io.github.heffrey78.writer.dictation.DONE"

        /** Started and not yet stopped. */
        @Volatile var running = false

        /** Pause or Done from the notification: the plugin tells the page. */
        var onAction: ((String) -> Unit)? = null
    }
}
