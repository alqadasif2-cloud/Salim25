package com.salim.tradingchallengetracker.util

import android.app.Notification
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.net.ConnectivityManager
import android.net.Network
import android.net.NetworkRequest
import android.os.Build
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.google.firebase.firestore.DocumentChange
import com.google.firebase.firestore.ListenerRegistration
import com.google.firebase.firestore.Query
import com.salim.tradingchallengetracker.MainActivity
import kotlin.concurrent.thread

class SalimBackgroundPushService : Service() {
    companion object {
        private const val TAG = "SalimBgPushService"
        private const val STANDBY_NOTIF_ID = 77019
        const val ACTION_START = "com.salim.tradingchallengetracker.START_BG_PUSH"
        const val ACTION_STOP = "com.salim.tradingchallengetracker.STOP_BG_PUSH"
        const val ACTION_REFRESH = "com.salim.tradingchallengetracker.REFRESH_BG_PUSH"

        @Volatile
        var isRunning: Boolean = false
            private set
    }

    private val handler = Handler(Looper.getMainLooper())
    private var firestoreListener: ListenerRegistration? = null
    private var networkCallback: ConnectivityManager.NetworkCallback? = null
    private var lastListenerStartTs: Long = 0L

    private val periodicSafetyRunnable = object : Runnable {
        override fun run() {
            if (!isRunning) return
            if (!SalimPushStandbyHelper.shouldRunBackgroundStandby(applicationContext)) {
                stopSelf()
                return
            }
            thread(isDaemon = true) {
                try {
                    SalimPushStandbyHelper.syncNotificationPrefsFromServer(applicationContext)
                    SalimPushStandbyHelper.fetchAndDeliverMissedNotificationsSync(applicationContext)
                } catch (_: Throwable) {}
            }
            handler.postDelayed(this, 45_000L)
        }
    }

    override fun onCreate() {
        super.onCreate()
        isRunning = true
        SalimPushStandbyHelper.ensureNotificationChannels(this)
        promoteToForeground()
        registerConnectivityWatcher()
        startCloudNotificationListener()
        handler.postDelayed(periodicSafetyRunnable, 15_000L)
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        promoteToForeground()
        val action = intent?.action
        if (action == ACTION_STOP || !SalimPushStandbyHelper.shouldRunBackgroundStandby(applicationContext)) {
            stopSelf()
            return START_NOT_STICKY
        }
        if (action == ACTION_REFRESH || firestoreListener == null) {
            startCloudNotificationListener()
        }
        thread(isDaemon = true) {
            try {
                SalimPushStandbyHelper.registerStandbyDeviceHeartbeat(applicationContext)
                SalimPushStandbyHelper.syncNotificationPrefsFromServer(applicationContext)
                SalimPushStandbyHelper.fetchAndDeliverMissedNotificationsSync(applicationContext)
            } catch (_: Throwable) {}
        }
        return START_STICKY
    }

    override fun onTaskRemoved(rootIntent: Intent?) {
        super.onTaskRemoved(rootIntent)
        if (SalimPushStandbyHelper.shouldRunBackgroundStandby(applicationContext)) {
            SalimPushStandbyHelper.scheduleImmediateRecoveryWork(applicationContext)
        }
    }

    override fun onDestroy() {
        isRunning = false
        handler.removeCallbacks(periodicSafetyRunnable)
        try {
            firestoreListener?.remove()
        } catch (_: Throwable) {}
        firestoreListener = null
        unregisterConnectivityWatcher()
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun promoteToForeground() {
        try {
            val notification = buildStandbyNotification()
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ServiceCompat.startForeground(
                    this,
                    STANDBY_NOTIF_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC
                )
            } else {
                startForeground(STANDBY_NOTIF_ID, notification)
            }
        } catch (t: Throwable) {
            Log.w(TAG, "promoteToForeground warning: ${t.message}")
        }
    }

    private fun buildStandbyNotification(): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            STANDBY_NOTIF_ID,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, SalimPushStandbyHelper.STANDBY_CHANNEL_ID)
            .setSmallIcon(applicationInfo.icon)
            .setContentTitle("Salim")
            .setContentText("استقبال الرسائل والإشعارات الفورية مفعّل")
            .setPriority(NotificationCompat.PRIORITY_MIN)
            .setCategory(NotificationCompat.CATEGORY_SERVICE)
            .setVisibility(NotificationCompat.VISIBILITY_SECRET)
            .setOngoing(true)
            .setSilent(true)
            .setShowWhen(false)
            .setContentIntent(pi)
            .build()
    }

    private fun startCloudNotificationListener() {
        try {
            firestoreListener?.remove()
        } catch (_: Throwable) {}
        firestoreListener = null

        val db = SalimPushStandbyHelper.getNamedFirestore(applicationContext) ?: return
        val prefs = getSharedPreferences(SalimPushStandbyHelper.PREFS_NAME, Context.MODE_PRIVATE)
        val savedSyncTs = prefs.getLong("last_notif_sync_ts", 0L)
        val baselineTs = if (savedSyncTs > 0L) {
            maxOf(savedSyncTs - 5_000L, System.currentTimeMillis() - 10 * 60_000L)
        } else {
            System.currentTimeMillis() - 15_000L
        }
        lastListenerStartTs = baselineTs

        try {
            firestoreListener = db.collection("community_notifications")
                .whereGreaterThan("timestamp", baselineTs)
                .orderBy("timestamp", Query.Direction.ASCENDING)
                .addSnapshotListener { snapshots, err ->
                    if (err != null) {
                        Log.w(TAG, "Firestore listener error: ${err.message}")
                        handler.postDelayed({
                            if (isRunning && SalimPushStandbyHelper.shouldRunBackgroundStandby(applicationContext)) {
                                startCloudNotificationListener()
                            }
                        }, 12_000L)
                        return@addSnapshotListener
                    }
                    if (snapshots == null) return@addSnapshotListener
                    for (change in snapshots.documentChanges) {
                        if (change.type != DocumentChange.Type.ADDED && change.type != DocumentChange.Type.MODIFIED) {
                            continue
                        }
                        val data = change.document.data
                        SalimPushStandbyHelper.handleRawCloudNotification(
                            applicationContext,
                            change.document.id,
                            data
                        )
                    }
                }
        } catch (t: Throwable) {
            Log.w(TAG, "Failed to attach Firestore listener: ${t.message}")
        }
    }

    private fun registerConnectivityWatcher() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.N) return
        try {
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            val cb = object : ConnectivityManager.NetworkCallback() {
                override fun onAvailable(network: Network) {
                    if (!isRunning) return
                    handler.post {
                        if (firestoreListener == null) {
                            startCloudNotificationListener()
                        }
                    }
                    thread(isDaemon = true) {
                        SalimPushStandbyHelper.fetchAndDeliverMissedNotificationsSync(applicationContext)
                    }
                }
            }
            networkCallback = cb
            cm.registerNetworkCallback(NetworkRequest.Builder().build(), cb)
        } catch (_: Throwable) {}
    }

    private fun unregisterConnectivityWatcher() {
        try {
            val cb = networkCallback ?: return
            networkCallback = null
            val cm = getSystemService(Context.CONNECTIVITY_SERVICE) as? ConnectivityManager ?: return
            cm.unregisterNetworkCallback(cb)
        } catch (_: Throwable) {}
    }
}
