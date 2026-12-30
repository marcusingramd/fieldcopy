package net.fieldcopy.app.decoder

import android.annotation.SuppressLint
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import kotlin.concurrent.thread
import net.fieldcopy.app.MainActivity
import net.fieldcopy.app.R

/** Listens for as long as its notification is shown, also with the screen off, and passes the sound to the decoder. */
class ListenService : Service() {
    private var record: AudioRecord? = null
    private var awake: PowerManager.WakeLock? = null

    override fun onBind(intent: Intent?): IBinder? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == STOP) {
            close()
            Listener.ended(false)
            return START_NOT_STICKY
        }
        val answer = waiting
        waiting = null
        val problem = try {
            val type = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE else 0
            ServiceCompat.startForeground(this, ID, notification(), type)
            open(intent?.getStringExtra(INPUT) ?: "")
        } catch (e: SecurityException) {
            "denied"
        } catch (e: RuntimeException) {
            "unsupported"
        }
        if (problem != null) close()
        answer?.invoke(problem)
        return START_NOT_STICKY
    }

    /** Returns what went wrong, or null. The permission was checked before. */
    @SuppressLint("MissingPermission")
    private fun open(input: String): String? {
        release()
        val format = AudioFormat.Builder()
            .setSampleRate(RATE)
            .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
            .setChannelMask(AudioFormat.CHANNEL_IN_MONO)
            .build()
        val least = AudioRecord.getMinBufferSize(RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
        // Phones clean up speech in other sources, which removes steady tones.
        val made = AudioRecord.Builder()
            .setAudioSource(MediaRecorder.AudioSource.VOICE_RECOGNITION)
            .setAudioFormat(format)
            .setBufferSizeInBytes(maxOf(least * 4, RATE))
            .build()
        if (made.state != AudioRecord.STATE_INITIALIZED) {
            made.release()
            return "unsupported"
        }
        Inputs.devices(this).firstOrNull { Inputs.idOf(it) == input }?.let { made.preferredDevice = it }
        made.startRecording()
        if (made.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            made.release()
            return "missing"
        }
        record = made
        awake = (getSystemService(POWER_SERVICE) as PowerManager)
            .newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "fieldcopy:listen")
            .apply { acquire() }
        thread(name = "sound") {
            val block = ShortArray(BLOCK)
            while (record === made) {
                val count = made.read(block, 0, BLOCK)
                if (count > 0) Listener.hear(block, count, RATE)
                else if (record === made) {
                    Listener.ended(true)
                    stop(this)
                    break
                }
            }
            made.release()
        }
        return null
    }

    private fun release() {
        // Its thread lets go of it.
        val before = record
        record = null
        try {
            before?.stop()
        } catch (_: IllegalStateException) {
            // It never started.
        }
        awake?.takeIf { it.isHeld }?.release()
        awake = null
    }

    private fun close() {
        release()
        ServiceCompat.stopForeground(this, ServiceCompat.STOP_FOREGROUND_REMOVE)
        stopSelf()
    }

    override fun onDestroy() {
        release()
        super.onDestroy()
    }

    /** The app was swiped away, and there is no one left to read the text. */
    override fun onTaskRemoved(rootIntent: Intent?) {
        close()
        Listener.ended(false)
    }

    private fun notification(): Notification {
        val manager = getSystemService(NOTIFICATION_SERVICE) as NotificationManager
        manager.createNotificationChannel(NotificationChannel(CHANNEL, "Listening", NotificationManager.IMPORTANCE_LOW))
        val open = PendingIntent.getActivity(
            this, 0, Intent(this, MainActivity::class.java), PendingIntent.FLAG_IMMUTABLE
        )
        val stop = PendingIntent.getService(
            this, 1, Intent(this, ListenService::class.java).setAction(STOP), PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_listening)
            .setContentTitle("Listening for Morse")
            .setContentIntent(open)
            .addAction(0, "Stop", stop)
            .setOngoing(true)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build()
    }

    companion object {
        const val RATE = 48_000
        private const val BLOCK = 960
        private const val ID = 1
        private const val CHANNEL = "listening"
        private const val STOP = "stop"
        private const val INPUT = "input"

        /** Told how starting went. */
        private var waiting: ((String?) -> Unit)? = null

        fun start(context: Context, input: String, answer: (String?) -> Unit) {
            waiting = answer
            try {
                ContextCompat.startForegroundService(context, Intent(context, ListenService::class.java).putExtra(INPUT, input))
            } catch (e: RuntimeException) {
                waiting = null
                answer("unsupported")
            }
        }

        fun stop(context: Context) {
            context.stopService(Intent(context, ListenService::class.java))
        }
    }
}
