package com.vehicletrack

import android.Manifest
import android.content.Intent
import android.content.pm.PackageManager
import android.location.Geocoder
import android.location.Location
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.text.SpannableString
import android.text.Spanned
import androidx.car.app.CarAppService
import androidx.car.app.CarContext
import androidx.car.app.CarToast
import androidx.car.app.Screen
import androidx.car.app.Session
import androidx.car.app.model.*
import androidx.car.app.validation.HostValidator
import androidx.core.content.ContextCompat
import androidx.core.graphics.drawable.IconCompat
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

  // Tap to talk; it sends itself when you stop speaking. Tap again to stop early.
  private fun talk() {
    val allowed = ContextCompat.checkSelfPermission(
      carContext, Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED
    when {
      Voice.isRecording -> Voice.finish(carContext)
      carContext.carAppApiLevel < 5 -> toast("This car does not support talking")
      !allowed -> toast("Use Hold to talk on the phone once first")
      else -> Voice.recordFromCar(carContext)
    }
    invalidate()
  }

  private fun toast(text: String) =
    CarToast.makeText(carContext, text, CarToast.LENGTH_LONG).show()

  override fun onGetTemplate(): Template {
    val riders = TripStore.riders
    val list = ItemList.Builder().setNoItemsMessage(
      if (Trip.code == null) "No active trip" else "Waiting for location")
    val leader = riders.firstOrNull()

    val target = Trip.destination
    if (target != null && leader != null) {
      val lat = target.getDouble("lat")
      val lng = target.getDouble("lng")
      val result = FloatArray(1)
      Location.distanceBetween(leader.lat, leader.lng, lat, lng, result)
      val text = SpannableString("_ away · tap to navigate")
      text.setSpan(
        DistanceSpan.create(Distance.create(result[0] / 1000.0, Distance.UNIT_KILOMETERS)),
        0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
      list.addItem(Row.Builder()
        .setTitle(target.getString("name"))
        .addText(text)
        .setMetadata(Metadata.Builder().setPlace(Place.Builder(CarLocation.create(lat, lng))
          .setMarker(PlaceMarker.Builder().setColor(CarColor.RED).build()).build()).build())
        .setOnClickListener { // hands over to Google Maps
          carContext.startCarApp(Intent(CarContext.ACTION_NAVIGATE, Uri.parse("geo:$lat,$lng")))
        }
        .build())
    }

    riders.take(if (target == null) 5 else 4).forEach { rider -> // car screens limit list length
      val result = FloatArray(1)
      Location.distanceBetween(leader!!.lat, leader.lng, rider.lat, rider.lng, result)
      // "_" is replaced by the distance, formatted by the car
      val help = rider.status == "Need help"
      val text = SpannableString("_ · " + when {
        Voice.speaker == rider.name -> "Talking now"
        help -> "NEEDS HELP"
        else -> rider.status
      })
      text.setSpan(
        DistanceSpan.create(Distance.create(result[0] / 1000.0, Distance.UNIT_KILOMETERS)),
        0, 1, Spanned.SPAN_INCLUSIVE_INCLUSIVE)
      val place = Place.Builder(CarLocation.create(rider.lat, rider.lng))
        .setMarker(PlaceMarker.Builder()
          .setLabel(rider.name.take(1).uppercase())
          .setColor(if (help) CarColor.RED else if (rider === leader) CarColor.GREEN else CarColor.BLUE)
          .build())
        .build()
      list.addItem(Row.Builder()
        .setTitle(if (rider === leader) "${rider.name} (leader)" else rider.name)
        .addText(text)
        .setMetadata(Metadata.Builder().setPlace(place).build())
        .build())
    }

    if (Trip.code != null) {
      list.addItem(Row.Builder()
        .setTitle("Leave trip")
        .setBrowsable(true)
        .setOnClickListener { Trip.stop(carContext) }
        .build())
    }

    val allowed = ContextCompat.checkSelfPermission(
      carContext, Manifest.permission.ACCESS_FINE_LOCATION) == PackageManager.PERMISSION_GRANTED

    val code = Trip.code
    val action = Action.Builder()
      .setTitle(when {
        code == null -> "Start trip"
        Voice.isRecording -> "Listening…"
        else -> "Talk"
      })
      .setOnClickListener {
        if (code != null) talk()
        else if (!allowed || !Trip.startFromCar(carContext)) {
          toast("Start one trip from your phone first")
        }
      }
      .build()

    val actions = ActionStrip.Builder().addAction(action)
    if (code != null && Trip.isLeader) {
      val icon = CarIcon.Builder(IconCompat.createWithResource(carContext, R.drawable.ic_search)).build()
      actions.addAction(Action.Builder().setIcon(icon)
        .setOnClickListener { screenManager.push(SearchScreen(carContext)) }
        .build())
    }

    return PlaceListMapTemplate.Builder()
      .setTitle(if (code == null) "Vehicle Track" else "Trip $code")
      .setActionStrip(actions.build())
      .setHeaderAction(Action.APP_ICON)
      .setCurrentLocationEnabled(allowed)
      .setItemList(list.build())
      .build()
  }
}

class SearchScreen(carContext: CarContext) : Screen(carContext) {
  private var results = ItemList.Builder().setNoItemsMessage("Type a place and press search").build()

  override fun onGetTemplate(): Template {
    val callback = object : SearchTemplate.SearchCallback {
      override fun onSearchSubmitted(searchText: String) = search(searchText)
    }
    return SearchTemplate.Builder(callback)
      .setHeaderAction(Action.BACK)
      .setSearchHint("Where to?")
      .setItemList(results)
      .build()
  }

  // Geocoder does network work, so it runs off the main thread
  private fun search(query: String) {
    Thread {
      val found = try {
        @Suppress("DEPRECATION")
        Geocoder(carContext).getFromLocationName(query, 5).orEmpty()
      } catch (e: java.io.IOException) {
        emptyList()
      }
      ContextCompat.getMainExecutor(carContext).execute {
        val list = ItemList.Builder().setNoItemsMessage("No places found")
        found.forEach { place ->
          val address = place.getAddressLine(0) ?: query
          val name = address.substringBefore(",")
          list.addItem(Row.Builder().setTitle(name).addText(address)
            .setOnClickListener {
              Trip.setDestination(name, place.latitude, place.longitude)
              screenManager.pop()
            }
            .build())
        }
        results = list.build()
        invalidate()
      }
    }.start()
  }
}
