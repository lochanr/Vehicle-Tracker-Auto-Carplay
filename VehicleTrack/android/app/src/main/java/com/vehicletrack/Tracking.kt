package com.vehicletrack

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import androidx.core.content.ContextCompat
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

// Keeps the app's process alive and shows the required notification
class LocationService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      getSystemService(NotificationManager::class.java).createNotificationChannel(
        NotificationChannel("trip", "Active trip", NotificationManager.IMPORTANCE_LOW))
    }
    val notification = NotificationCompat.Builder(this, "trip")
      .setContentTitle("Vehicle Track")
      .setContentText("Sharing your location with your trip")
      .setSmallIcon(android.R.drawable.ic_menu_mylocation)
      .setOngoing(true)
      .build()
    ServiceCompat.startForeground(this, 1, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_LOCATION)
    return START_NOT_STICKY // don't restart without the JS app behind it
  }

  override fun onTaskRemoved(rootIntent: Intent?) = stopSelf() // app swiped away
}

// What JavaScript can call: NativeModules.Tracking.start() / stop()
class TrackingModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  override fun getName() = "Tracking"

  @ReactMethod
  fun start() {
    ContextCompat.startForegroundService(context, Intent(context, LocationService::class.java))
  }

  @ReactMethod
  fun stop() {
    context.stopService(Intent(context, LocationService::class.java))
  }

  @ReactMethod
  fun update(json: String) {
    TripStore.update(json)
  }
}

// Registers the module with React Native
class TrackingPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == "Tracking") TrackingModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf("Tracking" to ReactModuleInfo("Tracking", "Tracking", false, false, false, false))
  }
}
