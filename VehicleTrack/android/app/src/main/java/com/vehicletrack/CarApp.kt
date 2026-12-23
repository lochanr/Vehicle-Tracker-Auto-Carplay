package com.vehicletrack

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Location
import android.os.Handler
import android.os.Looper
import android.text.SpannableString
import android.text.Spanned
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.model.*
import androidx.car.app.validation.HostValidator
import androidx.core.content.ContextCompat
import androidx.lifecycle.DefaultLifecycleObserver
import androidx.lifecycle.LifecycleOwner
import org.json.JSONObject

data class Rider(val name: String, val lat: Double, val lng: Double, val status: String)

// Holds the latest group. JavaScript writes to it, the car screen reads it.
object TripStore {
  private val main = Handler(Looper.getMainLooper())
  var riders: List<Rider> = emptyList()
    private set
  var onChange: (() -> Unit)? = null

  fun update(json: String) {
    val members = JSONObject(json).getJSONArray("members")
    val parsed = (0 until members.length())
      .map { members.getJSONObject(it) }
      .filter { it.has("lat") } // no position yet
      .map {
        Rider(it.getString("name"), it.getDouble("lat"), it.getDouble("lng"),
          if (it.optBoolean("online")) it.optString("status") else "Offline")
      }
    main.post { // the car screen must be updated on the main thread
      riders = parsed
      onChange?.invoke()
    }
  }
}

class VehicleCarService : CarAppService() {
  // Accepts any car host. Fine while developing, must be restricted before release.
  override fun createHostValidator() = HostValidator.ALLOW_ALL_HOSTS_VALIDATOR

  override fun onCreateSession(): Session = object : Session() {
    override fun onCreateScreen(intent: Intent): Screen = HomeScreen(carContext)
  }
}

class HomeScreen(carContext: CarContext) : Screen(carContext) {
  init {
    lifecycle.addObserver(object : DefaultLifecycleObserver {
      override fun onStart(owner: LifecycleOwner) {
        TripStore.onChange = { invalidate() } // invalidate() asks for a redraw
        invalidate()
      }

      override fun onStop(owner: LifecycleOwner) {
        TripStore.onChange = null
      }
    })
  }

  override fun onGetTemplate(): Template {
    val riders = TripStore.riders
    val list = ItemList.Builder().setNoItemsMessage("Start a trip on your phone")
    val leader = riders.firstOrNull()

    riders.take(6).forEach { rider -> // car screens limit list length
      val result = FloatArray(1)
      Location.distanceBetween(leader!!.lat, leader.lng, rider.lat, rider.lng, result)
      // "_" is replaced by the distance, formatted by the car
      val text = SpannableString("_ from leader · ${rider.status}")
      text.setSpan(
        DistanceSpan.create(Distance.create(result[0] / 1000.0, Distance.UNIT_KILOMETERS)),
        0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
      val place = Place.Builder(CarLocation.create(rider.lat, rider.lng))
        .setMarker(PlaceMarker.Builder().build())
        .build()
      list.addItem(Row.Builder()
        .setTitle(rider.name)
        .addText(text)
        .setMetadata(Metadata.Builder().setPlace(place).build())
        .build())
    }

    val allowed = ContextCompat.checkSelfPermission(
      carContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    return PlaceListMapTemplate.Builder()
      .setTitle("Vehicle Track")
      .setHeaderAction(Action.APP_ICON)
      .setCurrentLocationEnabled(allowed)
      .setItemList(list.build())
      .build()
  }
}
