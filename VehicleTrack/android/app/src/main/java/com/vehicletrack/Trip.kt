package com.vehicletrack

import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.location.Location
import android.net.Uri
import android.os.Handler
import android.os.Looper
import androidx.core.content.ContextCompat
import com.google.android.gms.location.*
import okhttp3.*
import org.json.JSONArray
import org.json.JSONObject
import java.util.concurrent.TimeUnit

// The single owner of a trip. Everything here runs on the main thread.
object Trip {
  private val main = Handler(Looper.getMainLooper())
  // pings notice a dead connection, which would otherwise look open
  private val http = OkHttpClient.Builder().pingInterval(15, TimeUnit.SECONDS).build()

  private var url = ""
  private var code: String? = null
  private var uid = ""
  private var status = "Driving"
  private var members = JSONArray()
  private var connected = false
  private var socket: WebSocket? = null
  private var position: Location? = null
  private var gps: FusedLocationProviderClient? = null
  var onChange: (() -> Unit)? = null

  private val reconnect = Runnable { connect() }
  private val locations = object : LocationCallback() {
    override fun onLocationResult(result: LocationResult) {
      position = result.lastLocation ?: return
      if (socket == null) connect() else send()
    }
  }

  fun start(context: Context, server: String, tripCode: String, id: String,
            name: String, leader: Boolean) = main.post {
    code = tripCode
    uid = id
    status = "Driving"
    url = "$server/ws/$tripCode/$id?name=${Uri.encode(name)}&leader=${if (leader) 1 else 0}"
    ContextCompat.startForegroundService(context, Intent(context, LocationService::class.java))
    notifyChange()
  }

  fun stop(context: Context) = main.post {
    context.stopService(Intent(context, LocationService::class.java))
  }

  fun setStatus(value: String) = main.post {
    status = value
    send()
    notifyChange()
  }

  fun refresh() = main.post { notifyChange() }

  fun snapshot(): String = JSONObject()
    .put("code", code ?: JSONObject.NULL).put("uid", uid).put("status", status)
    .put("connected", connected).put("members", members).toString()

  // Called by the service. The app has already asked for location permission.
  @SuppressLint("MissingPermission")
  fun begin(context: Context) {
    gps?.removeLocationUpdates(locations)
    val client = LocationServices.getFusedLocationProviderClient(context)
    gps = client
    client.lastLocation.addOnSuccessListener { // quick first position
      if (position == null && code != null) { position = it; send() }
    }
    val request = LocationRequest.Builder(Priority.PRIORITY_HIGH_ACCURACY, 3000)
      .setMinUpdateIntervalMillis(2000).build()
    client.requestLocationUpdates(request, locations, Looper.getMainLooper())
    connect()
  }

  fun end() {
    code = null
    gps?.removeLocationUpdates(locations)
    main.removeCallbacks(reconnect)
    socket?.close(1000, null)
    socket = null
    position = null
    connected = false
    members = JSONArray()
    TripStore.update("""{"members":[]}""")
    notifyChange()
  }

  private fun connect() {
    if (code == null) return
    main.removeCallbacks(reconnect)
    socket?.cancel()
    socket = http.newWebSocket(Request.Builder().url(url).build(), object : WebSocketListener() {
      override fun onOpen(webSocket: WebSocket, response: Response) = onCurrent(webSocket) {
        connected = true
        send()
        notifyChange()
      }

      override fun onMessage(webSocket: WebSocket, text: String) = onCurrent(webSocket) {
        members = JSONObject(text).getJSONArray("members")
        TripStore.update(text) // car screen
        notifyChange()         // phone screen
      }

      override fun onClosed(webSocket: WebSocket, code: Int, reason: String) = lost(webSocket)
      override fun onFailure(webSocket: WebSocket, t: Throwable, response: Response?) {
        android.util.Log.e("Trip", "socket failed, HTTP ${response?.code}", t)
        lost(webSocket)
      }
    })
  }

  // Socket callbacks arrive on a background thread; ignore replaced sockets
  private fun onCurrent(webSocket: WebSocket, action: () -> Unit) {
    main.post { if (webSocket === socket) action() }
  }

  private fun lost(webSocket: WebSocket) = onCurrent(webSocket) {
    socket = null
    connected = false
    notifyChange()
    main.postDelayed(reconnect, 2000)
  }

  private fun send() {
    val here = position ?: return
    if (!connected) return
    socket?.send(JSONObject().put("lat", here.latitude).put("lng", here.longitude)
      .put("status", status).toString())
  }

  private fun notifyChange() { onChange?.invoke() }
}
