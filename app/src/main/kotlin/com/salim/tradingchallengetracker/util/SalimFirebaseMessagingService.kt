package com.salim.tradingchallengetracker.util

import android.content.Context
import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class SalimFirebaseMessagingService : FirebaseMessagingService() {
    override fun onCreate() {
        super.onCreate()
        SalimPushStandbyHelper.ensureNotificationChannels(this)
    }

    override fun onNewToken(token: String) {
        super.onNewToken(token)
        android.util.Log.i("SalimFcmService", "Refreshed FCM token received (${token.take(18)}...)")
        getSharedPreferences(SalimPushStandbyHelper.PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .putString("fcm_token", token)
            .apply()
        SalimPushStandbyHelper.syncTokenToServerInBackground(applicationContext, token)
    }

    override fun onMessageReceived(remoteMessage: RemoteMessage) {
        super.onMessageReceived(remoteMessage)
        try {
            val title = remoteMessage.notification?.title
                ?: remoteMessage.data["title"]
                ?: "Salim"
            val body = remoteMessage.notification?.body
                ?: remoteMessage.data["body"]
                ?: "لديك إشعار جديد"

            val rawChatType = remoteMessage.data["chatType"] ?: ""
            val channelId = remoteMessage.data["channelId"] ?: ""
            val partnerId = remoteMessage.data["partnerId"] ?: ""
            val senderId = remoteMessage.data["senderId"] ?: ""
            val messageId = remoteMessage.data["messageId"] ?: ""
            val senderName = remoteMessage.data["senderName"] ?: ""
            val messageType = remoteMessage.data["type"] ?: ""

            SalimPushStandbyHelper.deliverIncomingNotification(
                context = applicationContext,
                title = title,
                body = body,
                rawChatType = rawChatType,
                channelId = channelId,
                partnerId = partnerId,
                senderId = senderId,
                senderName = senderName,
                messageId = messageId,
                messageType = messageType
            )

            SalimPushStandbyHelper.startBackgroundStandbyIfEligible(applicationContext)
        } catch (_: Throwable) {}
    }
}
