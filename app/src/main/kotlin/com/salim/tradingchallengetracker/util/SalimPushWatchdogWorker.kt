package com.salim.tradingchallengetracker.util

import android.content.Context
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext

class SalimPushWatchdogWorker(
    appContext: Context,
    params: WorkerParameters
) : CoroutineWorker(appContext, params) {

    override suspend fun doWork(): Result = withContext(Dispatchers.IO) {
        try {
            if (!SalimPushStandbyHelper.shouldRunBackgroundStandby(applicationContext)) {
                return@withContext Result.success()
            }

            SalimPushStandbyHelper.ensureNotificationChannels(applicationContext)
            SalimPushStandbyHelper.syncNotificationPrefsFromServer(applicationContext)
            SalimPushStandbyHelper.fetchAndDeliverMissedNotificationsSync(applicationContext)

            if (!SalimBackgroundPushService.isRunning) {
                SalimPushStandbyHelper.tryStartBackgroundServiceSafely(applicationContext)
            }
            Result.success()
        } catch (_: Throwable) {
            Result.retry()
        }
    }
}
