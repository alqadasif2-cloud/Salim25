package com.salim.tradingchallengetracker.util

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent

class SalimUpdateReplacedReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context?, intent: Intent?) {
        if (context != null && intent?.action == Intent.ACTION_MY_PACKAGE_REPLACED) {
            val pendingResult = goAsync()
            try {
                val appCtx = context.applicationContext
                SalimPushStandbyHelper.startBackgroundStandbyIfEligible(appCtx)
                SalimPushStandbyHelper.ensureFirebaseStandby(appCtx) {
                    pendingResult.finish()
                }
            } catch (_: Throwable) {
                pendingResult.finish()
            }
        }
    }
}
