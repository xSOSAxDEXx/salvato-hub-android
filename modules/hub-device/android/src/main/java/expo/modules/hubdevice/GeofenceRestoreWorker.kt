package expo.modules.hubdevice

import android.content.Context
import android.util.Log
import androidx.work.CoroutineWorker
import androidx.work.WorkerParameters
import expo.modules.interfaces.taskManager.TaskServiceProviderHelper

/**
 * Re-adds the app's geofences from what expo-task-manager saved (the places
 * the app last registered), after a restart or an app update. Idempotent:
 * Google Play location replaces geofences with the same ids, so running it
 * when they are already there only costs the usual "you're inside/outside"
 * catch-up events, which the app ignores (src/core/engine.ts).
 */
class GeofenceRestoreWorker(context: Context, params: WorkerParameters) : CoroutineWorker(context, params) {
  companion object {
    const val NAME = "salvato-geofence-restore"
    private const val TAG = "HubGeofenceRestore"
    private const val MAX_TRIES = 30 // about 7 hours of linear back-off
  }

  override suspend fun doWork(): Result {
    val ctx = applicationContext
    if (!HubDeviceState.locationOn(ctx)) {
      HubDeviceState.noteRestore(ctx, "location-off", 0)
      return if (runAttemptCount < MAX_TRIES) Result.retry() else Result.failure()
    }
    val service = TaskServiceProviderHelper.getTaskServiceImpl(ctx)
    if (service == null) {
      HubDeviceState.noteRestore(ctx, "no-task-service", 0)
      return if (runAttemptCount < MAX_TRIES) Result.retry() else Result.failure()
    }
    val consumers = try {
      service.getTaskConsumers(ctx.packageName).filter { it.taskType() == "geofencing" }
    } catch (e: Exception) {
      Log.w(TAG, "Couldn't read the saved tasks", e)
      emptyList()
    }
    if (consumers.isEmpty()) {
      // Arrive and leave is off (or was never turned on): nothing to restore.
      HubDeviceState.noteRestore(ctx, "nothing-to-restore", 0)
      return Result.success()
    }
    var restored = 0
    for (consumer in consumers) {
      try {
        // The geofencing consumer ignores the map and restarts from its task's saved regions.
        consumer.setOptions(emptyMap())
        restored++
      } catch (e: Exception) {
        Log.w(TAG, "Geofences couldn't be added again", e)
      }
    }
    HubDeviceState.noteRestore(ctx, if (restored > 0) "restored" else "failed", restored)
    return if (restored > 0 || runAttemptCount >= MAX_TRIES) Result.success() else Result.retry()
  }
}
