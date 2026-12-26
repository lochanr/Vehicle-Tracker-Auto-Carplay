package com.vehicletrack

import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.Service
import android.content.Intent
import android.content.pm.ServiceInfo
import android.location.Geocoder
import android.os.Build
import android.os.IBinder
import androidx.core.app.NotificationCompat
import androidx.core.app.ServiceCompat
import com.facebook.react.BaseReactPackage
import com.facebook.react.bridge.Arguments
import com.facebook.react.bridge.Promise
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.bridge.ReactContextBaseJavaModule
import com.facebook.react.bridge.ReactMethod
import com.facebook.react.module.model.ReactModuleInfo
import com.facebook.react.module.model.ReactModuleInfoProvider

// Keeps the trip running while the app is off screen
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
    Trip.begin(this)
    return START_NOT_STICKY
  }

  override fun onTaskRemoved(rootIntent: Intent?) = stopSelf()

  override fun onDestroy() = Trip.end()
}

// Commands from JavaScript, and a "trip" event back to it
class TrackingModule(private val context: ReactApplicationContext) :
  ReactContextBaseJavaModule(context) {
  init {
    Trip.onChange = {
      if (context.hasActiveReactInstance()) context.emitDeviceEvent("trip", Trip.snapshot())
    }
  }

  override fun getName() = "Tracking"

  @ReactMethod
  fun start(server: String, code: String, uid: String, name: String, leader: Boolean) {
    Trip.start(context, server, code, uid, name, leader)
  }

  @ReactMethod fun stop() { Trip.stop(context) }
  @ReactMethod fun setStatus(status: String) { Trip.setStatus(status) }
  @ReactMethod fun refresh() { Trip.refresh() }

  @ReactMethod fun talkStart() { context.runOnUiQueueThread { Voice.record(context) } }
  @ReactMethod fun talkStop() { context.runOnUiQueueThread { Voice.finish(context) } }

  @ReactMethod
  fun savedName(promise: Promise) {
    promise.resolve(context.getSharedPreferences("trip", 0).getString("name", ""))
  }

  @ReactMethod
  fun setDestination(name: String, lat: Double, lng: Double) {
    Trip.setDestination(name, lat, lng)
  }

  // Geocoder does network work, so it runs off the calling thread
  @ReactMethod
  fun search(query: String, promise: Promise) {
    Thread {
      try {
        @Suppress("DEPRECATION")
        val found = Geocoder(context).getFromLocationName(query, 5).orEmpty()
        val places = Arguments.createArray()
        found.forEach {
          places.pushMap(Arguments.createMap().apply {
            putString("address", it.getAddressLine(0) ?: query)
            putDouble("lat", it.latitude)
            putDouble("lng", it.longitude)
          })
        }
        promise.resolve(places)
      } catch (e: java.io.IOException) {
        promise.reject("search", e)
      }
    }.start()
  }
}

class TrackingPackage : BaseReactPackage() {
  override fun getModule(name: String, reactContext: ReactApplicationContext): NativeModule? =
    if (name == "Tracking") TrackingModule(reactContext) else null

  override fun getReactModuleInfoProvider() = ReactModuleInfoProvider {
    mapOf("Tracking" to ReactModuleInfo("Tracking", "Tracking", false, false, false, false))
  }
}
