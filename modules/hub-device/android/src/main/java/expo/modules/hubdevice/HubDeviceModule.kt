package expo.modules.hubdevice

import android.app.ActivityManager
import android.app.usage.UsageStatsManager
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Build
import android.os.PowerManager
import android.os.SystemClock
import android.provider.Settings
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

/**
 * Readings for the app's "Location health" row and its heartbeat to the hub,
 * plus one-tap links to the system settings that fix what they find. Nothing
 * here reads or stores a location.
 */
class HubDeviceModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  override fun definition() = ModuleDefinition {
    Name("HubDevice")

    Function("readings") {
      val ctx = context
      val pkg = ctx.packageName
      val power = ctx.getSystemService(Context.POWER_SERVICE) as? PowerManager
      val activity = ctx.getSystemService(Context.ACTIVITY_SERVICE) as? ActivityManager
      val usage = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
        ctx.getSystemService(Context.USAGE_STATS_SERVICE) as? UsageStatsManager
      } else {
        null
      }
      val updatedAt = try {
        ctx.packageManager.getPackageInfo(pkg, 0).lastUpdateTime.toDouble()
      } catch (e: Exception) {
        null
      }
      mapOf(
        "sdk" to Build.VERSION.SDK_INT,
        "manufacturer" to Build.MANUFACTURER,
        "ignoringBatteryOptimizations" to power?.isIgnoringBatteryOptimizations(pkg),
        "backgroundRestricted" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) activity?.isBackgroundRestricted else null,
        // 10 active, 20 working set, 30 frequent, 40 rare, 45 restricted (Samsung's sleeping apps land here)
        "standbyBucket" to if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) usage?.appStandbyBucket else null,
        "bootCount" to try {
          Settings.Global.getInt(ctx.contentResolver, Settings.Global.BOOT_COUNT)
        } catch (e: Exception) {
          null
        },
        "uptimeMs" to SystemClock.elapsedRealtime().toDouble(),
        "packageUpdatedAt" to updatedAt,
        "locationOn" to HubDeviceState.locationOn(ctx),
        "native" to HubDeviceState.read(ctx),
      )
    }

    /** The system "Let Salvato Hub always run in the background?" dialog (= Unrestricted). */
    Function("openBatteryOptimization") {
      val ctx = context
      open(ctx, Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.parse("package:${ctx.packageName}"))) ||
        open(ctx, Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS)) ||
        openAppDetails(ctx)
    }

    Function("openNotificationSettings") {
      val ctx = context
      open(ctx, Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, ctx.packageName)) ||
        openAppDetails(ctx)
    }

    /** App info: Battery (Unrestricted / Optimized / Restricted) and Permissions live here. */
    Function("openAppDetails") {
      openAppDetails(context)
    }
  }

  private fun openAppDetails(ctx: Context): Boolean =
    open(ctx, Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.parse("package:${ctx.packageName}")))

  private fun open(ctx: Context, intent: Intent): Boolean {
    return try {
      val activity = appContext.currentActivity
      if (activity != null) {
        activity.startActivity(intent)
      } else {
        ctx.startActivity(intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
      }
      true
    } catch (e: Exception) {
      false
    }
  }
}
