package com.salim.tradingchallengetracker.util

import android.Manifest
import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.util.Log
import androidx.core.app.NotificationCompat
import androidx.core.content.ContextCompat
import androidx.work.Constraints
import androidx.work.ExistingPeriodicWorkPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.NetworkType
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.PeriodicWorkRequestBuilder
import androidx.work.WorkManager
import com.google.android.gms.tasks.Tasks
import com.google.firebase.FirebaseApp
import com.google.firebase.FirebaseOptions
import com.google.firebase.firestore.FirebaseFirestore
import com.google.firebase.firestore.Query
import com.google.firebase.messaging.FirebaseMessaging
import com.salim.tradingchallengetracker.MainActivity
import org.json.JSONArray
import org.json.JSONObject
import java.io.BufferedReader
import java.io.InputStreamReader
import java.io.OutputStreamWriter
import java.net.HttpURLConnection
import java.net.URL
import java.net.URLEncoder
import java.util.UUID
import java.util.concurrent.TimeUnit
import kotlin.concurrent.thread

object SalimPushStandbyHelper {
    const val PREFS_NAME = "salim_native_prefs"
    const val CHANNEL_ID = "salim_channel_messages_v2"
    const val PRIVATE_CHANNEL_ID = "salim_private_messages_v2"
    const val UPDATES_CHANNEL_ID = "salim_app_updates_v2"
    const val STANDBY_CHANNEL_ID = "salim_standby_service_v1"
    const val ACTION_FCM_FOREGROUND_MESSAGE = "com.salim.tradingchallengetracker.FCM_FOREGROUND_MESSAGE"
    const val DEFAULT_SERVER_URL = "https://ais-pre-4nurwkfrbkga5rjfha5jc2-507395837464.europe-west2.run.app"

    private const val WATCHDOG_WORK_NAME = "salim_push_watchdog_periodic"
    private const val RECOVERY_WORK_NAME = "salim_push_recovery_once"

    private const val FIREBASE_PROJECT_ID = "gen-lang-client-0204359963"
    private const val FIREBASE_DATABASE_ID = "ai-studio-salimtradingchal-bcaa5f8f-e98b-4bbc-970c-93cebfd67fe2"
    private const val FIREBASE_STORAGE_BUCKET = "gen-lang-client-0204359963.firebasestorage.app"
    private const val FIREBASE_SENDER_ID = "577103059363"
    private const val FIREBASE_API_KEY = "AIzaSyCWSCiM0EVatqiBL5wUO8ZAfKcJHqud9dU"
    private const val FIREBASE_FALLBACK_APP_ID = "1:577103059363:web:9b26e4e49a67e9d1cea216"

    fun ensureNotificationChannel(context: Context) {
        ensureNotificationChannels(context)
    }

    fun ensureNotificationChannels(context: Context) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val soundUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
                val audioAttrs = AudioAttributes.Builder()
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_COMMUNICATION_INSTANT)
                    .build()

                val channelMsgs = NotificationChannel(
                    CHANNEL_ID,
                    "رسائل القنوات والتنبيهات",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "إشعارات القنوات والتوصيات الفورية في منصة Salim"
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 200, 100, 200)
                    enableLights(true)
                    setShowBadge(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    setSound(soundUri, audioAttrs)
                }

                val privateMsgs = NotificationChannel(
                    PRIVATE_CHANNEL_ID,
                    "المحادثات الخاصة",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "إشعارات الرسائل الخاصة المباشرة مع القائد والمشرفين"
                    enableVibration(true)
                    vibrationPattern = longArrayOf(0, 220, 110, 220)
                    enableLights(true)
                    setShowBadge(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    setSound(soundUri, audioAttrs)
                }

                val appUpdates = NotificationChannel(
                    UPDATES_CHANNEL_ID,
                    "تحديثات التطبيق",
                    NotificationManager.IMPORTANCE_HIGH
                ).apply {
                    description = "تنبيهات توفر إصدارات وتحديثات تطبيق Salim"
                    enableVibration(true)
                    enableLights(true)
                    setShowBadge(true)
                    lockscreenVisibility = Notification.VISIBILITY_PUBLIC
                    setSound(soundUri, audioAttrs)
                }

                val standbyChannel = NotificationChannel(
                    STANDBY_CHANNEL_ID,
                    "خدمة الإشعارات الفورية في الخلفية",
                    NotificationManager.IMPORTANCE_MIN
                ).apply {
                    description = "يحافظ على وصول إشعارات Salim حتى عند إغلاق التطبيق"
                    setShowBadge(false)
                    enableVibration(false)
                    enableLights(false)
                    setSound(null, null)
                    lockscreenVisibility = Notification.VISIBILITY_SECRET
                }

                manager.createNotificationChannel(channelMsgs)
                manager.createNotificationChannel(privateMsgs)
                manager.createNotificationChannel(appUpdates)
                manager.createNotificationChannel(standbyChannel)
            } catch (_: Throwable) {}
        }
    }

    fun resolveChannelId(chatType: String?, messageType: String?): String {
        if (messageType == "app_update") return UPDATES_CHANNEL_ID
        if (chatType == "private") return PRIVATE_CHANNEL_ID
        return CHANNEL_ID
    }

    fun sanitizeServerUrl(rawUrl: String?): String {
        val trimmed = rawUrl?.trim().orEmpty()
        if (trimmed.isEmpty() || trimmed == "MY_APP_URL") return ""
        return try {
            val uri = Uri.parse(trimmed)
            val scheme = uri.scheme?.lowercase() ?: ""
            val host = uri.host?.lowercase() ?: ""
            if (
                scheme != "https" ||
                host.isEmpty() ||
                host == "localhost" ||
                host == "127.0.0.1" ||
                host == "0.0.0.0" ||
                host == "appassets.androidplatform.net" ||
                host.startsWith("ais-dev-") ||
                host.contains("wrwn7qrad4ng4e3ejalosp") ||
                host.contains("puwra2x2ecorh5lpokb4yk") ||
                host.contains("ais-pre-ljvmb2ezkv67qiojp5xgpk") ||
                host.endsWith(".usercontent.goog")
            ) {
                ""
            } else {
                trimmed.trimEnd('/')
            }
        } catch (_: Throwable) {
            ""
        }
    }

    fun getOrCreateDeviceId(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val existing = prefs.getString("device_id", null)
        if (!existing.isNullOrBlank()) return existing
        val generated = "and_${UUID.randomUUID().toString().replace("-", "").take(16)}"
        prefs.edit().putString("device_id", generated).apply()
        return generated
    }

    fun getServerBase(context: Context): String {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val saved = prefs.getString("remote_server_url", "")?.trim() ?: ""
        val clean = sanitizeServerUrl(saved)
        if (clean.isNotEmpty()) return clean
        if (saved.isNotEmpty()) {
            prefs.edit().putString("remote_server_url", DEFAULT_SERVER_URL).apply()
        }
        return DEFAULT_SERVER_URL
    }

    fun hasNotificationPermission(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.POST_NOTIFICATIONS
            ) == PackageManager.PERMISSION_GRANTED
        } else {
            true
        }
    }

    fun isIgnoringBatteryOptimizations(context: Context): Boolean {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            try {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                pm?.isIgnoringBatteryOptimizations(context.packageName) == true
            } catch (_: Throwable) {
                false
            }
        } else {
            true
        }
    }

    fun isBackgroundStandbyEnabled(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean("standby_enabled", true)
    }

    fun setBackgroundStandbyEnabled(context: Context, enabled: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean("standby_enabled", enabled)
            .apply()
        if (enabled) {
            startBackgroundStandbyIfEligible(context.applicationContext)
        } else {
            stopBackgroundStandby(context.applicationContext)
        }
    }

    fun shouldRunBackgroundStandby(context: Context): Boolean {
        if (!isBackgroundStandbyEnabled(context)) return false
        val uid = getActiveUserId(context)
        return uid in 1L..8_999_999L
    }

    fun getActiveUserId(context: Context): Long {
        val uidStr = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getString("active_user_id", "")?.trim() ?: ""
        return uidStr.toLongOrNull() ?: 0L
    }

    fun startBackgroundStandbyIfEligible(context: Context) {
        val appCtx = context.applicationContext
        ensureNotificationChannels(appCtx)
        if (!shouldRunBackgroundStandby(appCtx)) return
        scheduleWatchdogWork(appCtx)
        tryStartBackgroundServiceSafely(appCtx)
    }

    fun tryStartBackgroundServiceSafely(context: Context) {
        val appCtx = context.applicationContext
        if (!shouldRunBackgroundStandby(appCtx)) return
        try {
            val intent = Intent(appCtx, SalimBackgroundPushService::class.java).apply {
                action = SalimBackgroundPushService.ACTION_START
            }
            ContextCompat.startForegroundService(appCtx, intent)
        } catch (t: Throwable) {
            Log.w("SalimPushStandby", "Foreground service start deferred to WorkManager: ${t.message}")
        }
    }

    fun stopBackgroundStandby(context: Context) {
        val appCtx = context.applicationContext
        try {
            appCtx.stopService(Intent(appCtx, SalimBackgroundPushService::class.java))
        } catch (_: Throwable) {}
        try {
            WorkManager.getInstance(appCtx).cancelUniqueWork(WATCHDOG_WORK_NAME)
            WorkManager.getInstance(appCtx).cancelUniqueWork(RECOVERY_WORK_NAME)
        } catch (_: Throwable) {}
    }

    fun scheduleWatchdogWork(context: Context) {
        try {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val periodic = PeriodicWorkRequestBuilder<SalimPushWatchdogWorker>(15, TimeUnit.MINUTES)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniquePeriodicWork(
                WATCHDOG_WORK_NAME,
                ExistingPeriodicWorkPolicy.KEEP,
                periodic
            )
        } catch (_: Throwable) {}
    }

    fun scheduleImmediateRecoveryWork(context: Context) {
        try {
            val constraints = Constraints.Builder()
                .setRequiredNetworkType(NetworkType.CONNECTED)
                .build()
            val once = OneTimeWorkRequestBuilder<SalimPushWatchdogWorker>()
                .setInitialDelay(2, TimeUnit.SECONDS)
                .setConstraints(constraints)
                .build()
            WorkManager.getInstance(context.applicationContext).enqueueUniqueWork(
                RECOVERY_WORK_NAME,
                ExistingWorkPolicy.REPLACE,
                once
            )
        } catch (_: Throwable) {}
    }

    fun setAppForeground(context: Context, isForeground: Boolean) {
        context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putBoolean("is_app_foreground", isForeground)
            .putLong("foreground_updated_at", System.currentTimeMillis())
            .apply()
    }

    fun isAppForeground(context: Context): Boolean {
        return context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .getBoolean("is_app_foreground", false)
    }

    fun isSameChatCurrentlyActive(
        context: Context,
        chatType: String,
        channelId: String,
        partnerId: String
    ): Boolean {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val activeType = prefs.getString("active_chat_type", "") ?: ""
        if (chatType == "channel" && activeType == "channel") {
            val activeChannel = prefs.getString("active_channel_id", "") ?: ""
            return channelId.isNotBlank() && activeChannel == channelId
        }
        if (chatType == "private" && activeType == "private") {
            val activePartner = prefs.getString("active_partner_id", "") ?: ""
            return partnerId.isNotBlank() && activePartner == partnerId
        }
        return false
    }

    @Synchronized
    fun markMessageHandledIfNew(context: Context, messageId: String): Boolean {
        if (messageId.isBlank()) return true
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val raw = prefs.getString("recent_handled_msg_ids", "[]") ?: "[]"
        val arr = try {
            JSONArray(raw)
        } catch (_: Throwable) {
            JSONArray()
        }
        val list = ArrayList<String>()
        for (i in 0 until arr.length()) {
            val item = arr.optString(i, "")
            if (item.isNotBlank()) list.add(item)
        }
        if (list.contains(messageId)) {
            return false
        }
        list.add(messageId)
        while (list.size > 120) {
            list.removeAt(0)
        }
        val next = JSONArray()
        for (item in list) next.put(item)
        prefs.edit().putString("recent_handled_msg_ids", next.toString()).apply()
        return true
    }

    @Synchronized
    fun recordLastNotificationSyncTs(context: Context, ts: Long) {
        if (ts <= 0L) return
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val prev = prefs.getLong("last_notif_sync_ts", 0L)
        if (ts > prev) {
            prefs.edit().putLong("last_notif_sync_ts", ts).apply()
        }
    }

    fun isConversationMutedLocally(
        context: Context,
        chatType: String,
        channelId: String,
        partnerOrSenderId: String
    ): Boolean {
        return try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            if (prefs.getBoolean("notif_muted_all", false)) return true
            if (chatType == "channel" && channelId.isNotBlank()) {
                val arr = JSONArray(prefs.getString("notif_muted_channels", "[]") ?: "[]")
                for (i in 0 until arr.length()) {
                    if (arr.optString(i) == channelId) return true
                }
            }
            if (chatType == "private" && partnerOrSenderId.isNotBlank()) {
                val pNum = partnerOrSenderId.toLongOrNull()
                val arr = JSONArray(prefs.getString("notif_muted_partners", "[]") ?: "[]")
                for (i in 0 until arr.length()) {
                    if (pNum != null && arr.optLong(i) == pNum) return true
                    if (arr.optString(i) == partnerOrSenderId) return true
                }
            }
            false
        } catch (_: Throwable) {
            false
        }
    }

    fun ensureFirebaseInitialized(context: Context): Boolean {
        return try {
            if (FirebaseApp.getApps(context).isNotEmpty()) {
                true
            } else {
                val defaultApp = FirebaseApp.initializeApp(context)
                if (defaultApp != null) {
                    true
                } else {
                    val resId = context.resources.getIdentifier("google_app_id", "string", context.packageName)
                    val appId = if (resId != 0) context.getString(resId) else FIREBASE_FALLBACK_APP_ID
                    val opts = FirebaseOptions.Builder()
                        .setProjectId(FIREBASE_PROJECT_ID)
                        .setStorageBucket(FIREBASE_STORAGE_BUCKET)
                        .setGcmSenderId(FIREBASE_SENDER_ID)
                        .setApiKey(FIREBASE_API_KEY)
                        .setApplicationId(appId)
                        .build()
                    FirebaseApp.initializeApp(context, opts)
                    true
                }
            }
        } catch (t: Throwable) {
            Log.w("SalimPushStandby", "Firebase init note: ${t.message}")
            false
        }
    }

    fun getNamedFirestore(context: Context): FirebaseFirestore? {
        return try {
            if (!ensureFirebaseInitialized(context.applicationContext)) return null
            val app = FirebaseApp.getInstance()
            FirebaseFirestore.getInstance(app, FIREBASE_DATABASE_ID)
        } catch (t: Throwable) {
            Log.w("SalimPushStandby", "Firestore init note: ${t.message}")
            null
        }
    }

    fun ensureFirebaseStandby(context: Context, onTokenReady: ((String) -> Unit)? = null) {
        val appCtx = context.applicationContext
        ensureNotificationChannels(appCtx)
        startBackgroundStandbyIfEligible(appCtx)

        if (!ensureFirebaseInitialized(appCtx)) return
        try {
            FirebaseMessaging.getInstance().isAutoInitEnabled = true
            FirebaseMessaging.getInstance().token
                .addOnSuccessListener { token ->
                    if (!token.isNullOrBlank()) {
                        appCtx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                            .edit()
                            .putString("fcm_token", token)
                            .apply()
                        syncTokenToServerInBackground(appCtx, token)
                        onTokenReady?.invoke(token)
                    } else {
                        registerStandbyDeviceHeartbeat(appCtx)
                    }
                }
                .addOnFailureListener { err ->
                    Log.w("SalimPushStandby", "FCM token unavailable (${err.message}); using native standby sync.")
                    registerStandbyDeviceHeartbeat(appCtx)
                }
        } catch (t: Throwable) {
            Log.w("SalimPushStandby", "FCM standby fallback note: ${t.message}")
            registerStandbyDeviceHeartbeat(appCtx)
        }
    }

    fun handleRawCloudNotification(context: Context, docId: String, raw: Map<String, Any?>?) {
        if (raw == null) return
        val type = raw["type"]?.toString()?.trim().orEmpty()
        if (type == "fcm_device_token") return

        val activeUid = getActiveUserId(context)
        if (activeUid <= 0L) return

        val ts = (raw["timestamp"] as? Number)?.toLong() ?: 0L
        if (ts > 0L) {
            recordLastNotificationSyncTs(context, ts)
        }

        val targetAny = raw["targetUserIds"] as? List<*>
        if (targetAny != null && targetAny.isNotEmpty()) {
            var matched = false
            for (item in targetAny) {
                val idVal = when (item) {
                    is Number -> item.toLong()
                    is String -> item.trim().toLongOrNull()
                    else -> null
                }
                if (idVal == activeUid) {
                    matched = true
                    break
                }
            }
            if (!matched) return
        }

        val senderId = when (val s = raw["senderId"]) {
            is Number -> s.toLong().toString()
            is String -> s.trim()
            else -> ""
        }
        if (type != "test" && senderId.isNotBlank() && senderId == activeUid.toString()) {
            return
        }

        val title = raw["title"]?.toString()?.ifBlank { null } ?: "Salim"
        val body = raw["body"]?.toString()?.ifBlank { null } ?: "لديك رسالة جديدة"
        val rawChatType = raw["chatType"]?.toString().orEmpty()
        val channelId = raw["channelId"]?.toString().orEmpty()
        val rawPartner = when (val p = raw["partnerId"] ?: raw["privateChatWithUserId"]) {
            is Number -> p.toLong().toString()
            is String -> p.trim()
            else -> ""
        }
        val senderName = raw["senderName"]?.toString().orEmpty()
        val messageId = raw["messageId"]?.toString()?.ifBlank { null } ?: docId

        deliverIncomingNotification(
            context = context,
            title = title,
            body = body,
            rawChatType = rawChatType,
            channelId = channelId,
            partnerId = rawPartner,
            senderId = senderId,
            senderName = senderName,
            messageId = messageId,
            messageType = type
        )
    }

    fun deliverIncomingNotification(
        context: Context,
        title: String,
        body: String,
        rawChatType: String,
        channelId: String,
        partnerId: String,
        senderId: String,
        senderName: String,
        messageId: String,
        messageType: String
    ) {
        try {
            val activeUidStr = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .getString("active_user_id", "")?.trim() ?: ""
            if (senderId.isNotBlank() && activeUidStr.isNotBlank() && senderId.trim() == activeUidStr && messageType != "test") {
                return
            }

            val resolvedChatType = if (
                rawChatType == "private" ||
                messageType == "private_message" ||
                (channelId.isBlank() && (partnerId.isNotBlank() || senderId.isNotBlank()) && messageType != "app_update" && messageType != "test")
            ) {
                "private"
            } else {
                "channel"
            }
            val effectivePartnerId = partnerId.ifBlank { senderId }

            if (messageType != "test" && isConversationMutedLocally(context, resolvedChatType, channelId, effectivePartnerId)) {
                return
            }

            val dedupeKey = messageId.ifBlank { "${resolvedChatType}_${channelId}_${effectivePartnerId}_${body.hashCode()}" }
            if (!markMessageHandledIfNew(context, dedupeKey)) {
                return
            }

            // Broadcast to foreground UI so chats refresh immediately
            val fgPayload = JSONObject().apply {
                put("chatType", resolvedChatType)
                put("channelId", channelId)
                put("partnerId", effectivePartnerId)
                put("senderId", senderId)
                put("senderName", senderName)
                put("messageId", dedupeKey)
                put("type", messageType)
                put("title", title)
                put("body", body)
            }
            val fgIntent = Intent(ACTION_FCM_FOREGROUND_MESSAGE).apply {
                setPackage(context.packageName)
                putExtra("payloadJson", fgPayload.toString())
            }
            context.sendBroadcast(fgIntent)

            // Suppress OS banner ONLY when user is actively viewing that exact same conversation in foreground
            val isViewingSameChat =
                messageType != "test" &&
                isAppForeground(context) &&
                isSameChatCurrentlyActive(context, resolvedChatType, channelId, effectivePartnerId)
            if (isViewingSameChat) {
                return
            }

            if (!hasNotificationPermission(context)) return

            // Briefly hold partial wake lock while locked/dozing so sound & heads-up post reliably
            var wakeLock: PowerManager.WakeLock? = null
            try {
                val pm = context.getSystemService(Context.POWER_SERVICE) as? PowerManager
                wakeLock = pm?.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Salim:NotifPulse")
                wakeLock?.acquire(2500L)
            } catch (_: Throwable) {}

            try {
                ensureNotificationChannels(context)
                val manager = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
                val notifChannelId = resolveChannelId(resolvedChatType, messageType)

                val intent = Intent(context, MainActivity::class.java).apply {
                    flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
                    putExtra("chatType", resolvedChatType)
                    putExtra("channelId", if (resolvedChatType == "channel") channelId else "")
                    putExtra("partnerId", if (resolvedChatType == "private") effectivePartnerId else "")
                    putExtra("senderId", senderId)
                    putExtra("messageId", dedupeKey)
                    putExtra("senderName", senderName)
                }
                val reqCode = dedupeKey.hashCode()
                val pendingIntent = PendingIntent.getActivity(
                    context,
                    reqCode,
                    intent,
                    PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
                )

                val groupKey = if (resolvedChatType == "private") {
                    "salim_group_pm_$effectivePartnerId"
                } else {
                    "salim_group_ch_${channelId.ifBlank { "general" }}"
                }

                val notification = NotificationCompat.Builder(context, notifChannelId)
                    .setSmallIcon(context.applicationInfo.icon)
                    .setContentTitle(title)
                    .setContentText(body)
                    .setStyle(NotificationCompat.BigTextStyle().bigText(body))
                    .setAutoCancel(true)
                    .setPriority(NotificationCompat.PRIORITY_MAX)
                    .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                    .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                    .setGroup(groupKey)
                    .setDefaults(NotificationCompat.DEFAULT_ALL)
                    .setContentIntent(pendingIntent)
                    .build()

                manager.notify(reqCode, notification)
            } finally {
                try {
                    if (wakeLock?.isHeld == true) wakeLock.release()
                } catch (_: Throwable) {}
            }
        } catch (_: Throwable) {}
    }

    fun fetchAndDeliverMissedNotificationsSync(context: Context) {
        val activeUid = getActiveUserId(context)
        if (activeUid <= 0L) return

        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val savedTs = prefs.getLong("last_notif_sync_ts", 0L)
        val sinceTs = if (savedTs > 0L) savedTs else (System.currentTimeMillis() - 5 * 60_000L)

        // 1. Primary cloud catch-up directly from Firestore
        try {
            val db = getNamedFirestore(context)
            if (db != null) {
                val snap = Tasks.await(
                    db.collection("community_notifications")
                        .whereGreaterThan("timestamp", sinceTs)
                        .orderBy("timestamp", Query.Direction.ASCENDING)
                        .limit(40)
                        .get(),
                    12,
                    TimeUnit.SECONDS
                )
                for (doc in snap.documents) {
                    handleRawCloudNotification(context, doc.id, doc.data)
                }
            }
        } catch (_: Throwable) {}

        // 2. Secondary catch-up from backend API if JWT auth token is present
        try {
            val authToken = prefs.getString("active_auth_token", "")?.trim() ?: ""
            if (authToken.isBlank()) return
            val serverBase = getServerBase(context)
            val currentSince = prefs.getLong("last_notif_sync_ts", sinceTs)
            val endpoint = "$serverBase/api/fcm/pending-notifications?since=$currentSince&limit=30"
            val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 10000
                readTimeout = 10000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $authToken")
            }
            if (conn.responseCode in 200..299) {
                val respText = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                val root = JSONObject(respText)
                val arr = root.optJSONArray("notifications")
                if (arr != null) {
                    for (i in 0 until arr.length()) {
                        val obj = arr.optJSONObject(i) ?: continue
                        val ts = obj.optLong("timestamp", 0L)
                        if (ts > 0L) recordLastNotificationSyncTs(context, ts)
                        deliverIncomingNotification(
                            context = context,
                            title = obj.optString("title", "Salim"),
                            body = obj.optString("body", "رسالة جديدة"),
                            rawChatType = obj.optString("chatType", "channel"),
                            channelId = obj.optString("channelId", ""),
                            partnerId = obj.optString("partnerId", ""),
                            senderId = obj.optString("senderId", ""),
                            senderName = obj.optString("senderName", "Salim"),
                            messageId = obj.optString("messageId", obj.optString("id", "")),
                            messageType = obj.optString("type", "channel_important")
                        )
                    }
                }
            }
            conn.disconnect()
        } catch (_: Throwable) {}
    }

    fun syncNotificationPrefsFromServer(context: Context) {
        try {
            val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val authToken = prefs.getString("active_auth_token", "")?.trim() ?: ""
            if (authToken.isBlank()) return
            val serverBase = getServerBase(context)
            val conn = (URL("$serverBase/api/fcm/prefs").openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Accept", "application/json")
                setRequestProperty("Authorization", "Bearer $authToken")
            }
            if (conn.responseCode in 200..299) {
                val respText = BufferedReader(InputStreamReader(conn.inputStream, Charsets.UTF_8)).use { it.readText() }
                val root = JSONObject(respText)
                val p = root.optJSONObject("prefs")
                if (p != null) {
                    prefs.edit()
                        .putBoolean("notif_muted_all", p.optBoolean("mutedAll", false))
                        .putString("notif_muted_channels", (p.optJSONArray("mutedChannels") ?: JSONArray()).toString())
                        .putString("notif_muted_partners", (p.optJSONArray("mutedPartners") ?: JSONArray()).toString())
                        .apply()
                }
            }
            conn.disconnect()
        } catch (_: Throwable) {}
    }

    fun registerStandbyDeviceHeartbeat(context: Context) {
        val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val fcmTok = prefs.getString("fcm_token", "")?.trim() ?: ""
        if (fcmTok.isNotEmpty()) {
            syncTokenToServerInBackground(context, fcmTok)
            return
        }
        val devId = getOrCreateDeviceId(context)
        syncTokenToServerInBackground(context, "standby:$devId", platformOverride = "android_standby")
    }

    fun syncTokenToServerInBackground(
        context: Context,
        rawToken: String?,
        platformOverride: String? = null
    ) {
        val token = rawToken?.trim().orEmpty()
        if (token.isEmpty()) return

        thread(isDaemon = true) {
            try {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val userId = getActiveUserId(context)
                if (userId <= 0L || userId >= 9_000_000L) return@thread

                val username = prefs.getString("active_username", "")?.trim() ?: ""
                val authToken = prefs.getString("active_auth_token", "")?.trim() ?: ""
                if (authToken.isBlank()) return@thread
                val deviceId = getOrCreateDeviceId(context)
                val serverBase = getServerBase(context)
                val endpoint = "$serverBase/api/fcm/register"

                val sessionJson = JSONObject().apply {
                    put("id", userId)
                    put("username", username)
                    put("displayName", username)
                    put("role", if (userId == 1L) "owner" else "user")
                    put("isGuest", false)
                }.toString()

                val resolvedPlatform = platformOverride
                    ?: if (token.startsWith("standby:")) "android_standby" else "android"

                val bodyJson = JSONObject().apply {
                    put("token", token)
                    put("deviceId", deviceId)
                    put("platform", resolvedPlatform)
                    put("deviceModel", "${Build.MANUFACTURER} ${Build.MODEL}".trim().take(100))
                }.toString()

                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 12000
                    readTimeout = 12000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    setRequestProperty("x-salim-session", URLEncoder.encode(sessionJson, "UTF-8"))
                    setRequestProperty("Authorization", "Bearer $authToken")
                }

                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(bodyJson)
                    writer.flush()
                }
                conn.responseCode
                conn.disconnect()
            } catch (_: Throwable) {}
        }
    }

    fun unregisterTokenFromServerInBackground(
        context: Context,
        rawToken: String?,
        userIdOverride: String? = null,
        authTokenOverride: String? = null
    ) {
        thread(isDaemon = true) {
            try {
                val prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                val userIdStr = (userIdOverride ?: prefs.getString("active_user_id", "") ?: "").trim()
                val userId = userIdStr.toLongOrNull() ?: 0L
                if (userId <= 0L) return@thread

                val authToken = (authTokenOverride ?: prefs.getString("active_auth_token", "") ?: "").trim()
                if (authToken.isBlank()) return@thread
                val deviceId = getOrCreateDeviceId(context)
                val serverBase = getServerBase(context)
                val endpoint = "$serverBase/api/fcm/unregister"

                val sessionJson = JSONObject().apply {
                    put("id", userId)
                    put("isGuest", false)
                }.toString()

                val bodyJson = JSONObject().apply {
                    if (!rawToken.isNullOrBlank()) put("token", rawToken.trim())
                    put("deviceId", deviceId)
                }.toString()

                val conn = (URL(endpoint).openConnection() as HttpURLConnection).apply {
                    requestMethod = "POST"
                    connectTimeout = 10000
                    readTimeout = 10000
                    doOutput = true
                    setRequestProperty("Content-Type", "application/json; charset=utf-8")
                    setRequestProperty("x-salim-session", URLEncoder.encode(sessionJson, "UTF-8"))
                    setRequestProperty("Authorization", "Bearer $authToken")
                }
                OutputStreamWriter(conn.outputStream, Charsets.UTF_8).use { writer ->
                    writer.write(bodyJson)
                    writer.flush()
                }
                conn.responseCode
                conn.disconnect()
            } catch (_: Throwable) {}
        }
    }
}
