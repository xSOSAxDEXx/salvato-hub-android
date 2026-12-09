package expo.modules.hubdevice

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.work.BackoffPolicy
import androidx.work.ExistingWorkPolicy
import androidx.work.OneTimeWorkRequestBuilder
import androidx.work.WorkManager
import java.util.concurrent.TimeUnit

/**
 * Android forgets every geofence when the phone restarts, and may when the
 * app is updated. expo-task-manager re-adds them from its own receiver, but
 * straight after boot location is often not ready yet and the attempt fails
 * without a word (expo-location skips it, or Google Play location refuses it).
 * This schedules a second attempt 90 seconds later that retries until
 * location is on (GeofenceRestoreWorker).
 */
class BootReceiver : BroadcastReceiver() {
  override fun onReceive(context: Context, intent: Intent) {
    val action = intent.action ?: return
    if (action != Intent.ACTION_BOOT_COMPLETED && action != Intent.ACTION_MY_PACKAGE_REPLACED) return
    HubDeviceState.noteTrigger(context, action)
    val request = OneTimeWorkRequestBuilder<GeofenceRestoreWorker>()
      .setInitialDelay(90, TimeUnit.SECONDS)
      .setBackoffCriteria(BackoffPolicy.LINEAR, 60, TimeUnit.SECONDS)
      .build()
    WorkManager.getInstance(context.applicationContext)
      .enqueueUniqueWork(GeofenceRestoreWorker.NAME, ExistingWorkPolicy.REPLACE, request)
  }
}
