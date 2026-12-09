package expo.modules.hubdevice

import android.content.Context
import android.location.LocationManager
import android.os.Build

/**
 * What the boot receiver and the restore worker did, kept in the app's own
 * SharedPreferences so the JavaScript side can show it ("Location health")
 * and report it to the hub. No locations are stored here.
 */
internal object HubDeviceState {
  private const val PREFS = "salvato-hub-device"

  private fun prefs(ctx: Context) = ctx.applicationContext.getSharedPreferences(PREFS, Context.MODE_PRIVATE)

  fun noteTrigger(ctx: Context, action: String) {
    prefs(ctx).edit()
      .putString("trigger", action.substringAfterLast('.'))
      .putLong("triggerAt", System.currentTimeMillis())
      .apply()
  }

  fun noteRestore(ctx: Context, result: String, count: Int) {
    prefs(ctx).edit()
      .putString("restoreResult", result)
      .putInt("restoreCount", count)
      .putLong("restoreAt", System.currentTimeMillis())
      .apply()
  }

  fun read(ctx: Context): Map<String, Any?> {
    val p = prefs(ctx)
    return mapOf(
      "trigger" to p.getString("trigger", null),
      "triggerAt" to p.getLong("triggerAt", 0L).takeIf { it > 0 }?.toDouble(),
      "restoreResult" to p.getString("restoreResult", null),
      "restoreCount" to p.getInt("restoreCount", 0),
      "restoreAt" to p.getLong("restoreAt", 0L).takeIf { it > 0 }?.toDouble(),
    )
  }

  /** Location turned on in quick settings (any provider). */
  fun locationOn(ctx: Context): Boolean {
    val lm = ctx.getSystemService(Context.LOCATION_SERVICE) as? LocationManager ?: return false
    return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
      lm.isLocationEnabled
    } else {
      lm.isProviderEnabled(LocationManager.GPS_PROVIDER) || lm.isProviderEnabled(LocationManager.NETWORK_PROVIDER)
    }
  }
}
