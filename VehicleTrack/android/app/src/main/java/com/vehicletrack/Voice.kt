package com.vehicletrack

import android.annotation.SuppressLint
import android.content.Context
import android.media.*
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.util.Base64
import androidx.car.app.CarContext
import androidx.car.app.media.CarAudioRecord
import java.util.concurrent.Executors

// Streaming push-to-talk: raw audio in 100 ms chunks. Call from the main thread.
object Voice {
  private const val RATE = 8000           // phone-call quality, small enough for mobile data
  private const val CHUNK = RATE / 10 * 2 // 100 ms of 16-bit mono, in bytes

  private const val SPEECH_LEVEL = 1500    // raise if road noise keeps the mic open
  private val main = Handler(Looper.getMainLooper())
  private val playback = Executors.newSingleThreadExecutor() // writing audio blocks
  @Volatile private var recording: Thread? = null
  private var track: AudioTrack? = null
  private var focus: AudioFocusRequest? = null
  var speaker: String? = null // who is being heard now
    private set

  @SuppressLint("MissingPermission") // the screen asks before calling this
  fun record(context: Context) {
    if (recording != null) return
    val minimum = AudioRecord.getMinBufferSize(
      RATE, AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT)
    val mic = AudioRecord(MediaRecorder.AudioSource.VOICE_COMMUNICATION, RATE,
      AudioFormat.CHANNEL_IN_MONO, AudioFormat.ENCODING_PCM_16BIT, maxOf(minimum, CHUNK * 4))
    if (mic.state != AudioRecord.STATE_INITIALIZED) {
      android.util.Log.e("Voice", "microphone did not open")
      return mic.release()
    }
    mic.startRecording()
    recording = Thread {
      val buffer = ByteArray(CHUNK)
      var chunks = 0
      while (recording === Thread.currentThread() && chunks++ < 150) { // 15 s limit
        val size = mic.read(buffer, 0, CHUNK)
        if (size <= 0) break
        val audio = Base64.encodeToString(buffer, 0, size, Base64.NO_WRAP)
        main.post { Trip.sendVoice(audio) }
      }
      android.util.Log.d("Voice", "sent $chunks chunks")
      mic.stop()
      mic.release()
    }
    recording?.start() // assigned first, because the loop checks it
  }

  val isRecording get() = recording != null

  // Uses the car's microphone (needs car API level 5 and RECORD_AUDIO)
  @SuppressLint("MissingPermission", "NewApi", "RestrictedApi")
  fun recordFromCar(car: CarContext) {
    if (recording != null) return
    val mic = CarAudioRecord.create(car)
    mic.startRecording()
    recording = Thread {
      val input = ByteArray(CarAudioRecord.AUDIO_CONTENT_BUFFER_SIZE)
      val output = java.io.ByteArrayOutputStream()
      var sent = 0
      val started = android.os.SystemClock.elapsedRealtime()
      var lastSpeech = 0L // 0 until something is said
      while (recording === Thread.currentThread() && sent < 150) {
        val size = mic.read(input, 0, input.size)
        if (size < 0) break
        // stop after 1.5 s of quiet, or 4 s if nothing was said at all
        val now = android.os.SystemClock.elapsedRealtime()
        val loud = (0 until size - 1 step 2).any {
          val sample = (input[it + 1].toInt() shl 8) or (input[it].toInt() and 0xff)
          kotlin.math.abs(sample) > SPEECH_LEVEL
        }
        if (loud) lastSpeech = now
        if (lastSpeech == 0L && now - started > 4000) break
        if (lastSpeech != 0L && now - lastSpeech > 1500) break
        // the car records at 16 kHz; keep every other sample to get 8 kHz
        for (i in 0 until size - 3 step 4) output.write(input, i, 2)
        if (output.size() >= CHUNK) {
          val audio = Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP)
          output.reset()
          sent++
          main.post { Trip.sendVoice(audio) }
        }
      }
      mic.stopRecording()
      val finished = Thread.currentThread()
      main.post { // covers the time limit and the car closing the mic
        if (recording === finished) recording = null
        Trip.notifyChange()
      }
    }
    recording?.start()
  }

  fun finish(context: Context) {
    recording = null // the recording thread sees this and stops
  }

  private var silence: Runnable? = null

  fun receive(context: Context, from: String, audio: String) {
    if (speaker != null && speaker != from) return // one voice at a time
    val player = track ?: open(context).also { track = it }
    if (speaker == null) {
      speaker = from
      Trip.notifyChange()
    }
    val bytes = Base64.decode(audio, Base64.DEFAULT)
    android.util.Log.d("Voice", "received ${bytes.size} bytes from $from")
    playback.execute { player.write(bytes, 0, bytes.size) }
    // no new chunk for a moment means they let go of the button
    silence?.let { main.removeCallbacks(it) }
    silence = Runnable { close(context) }.also { main.postDelayed(it, 800) }
  }

  private fun open(context: Context): AudioTrack {
    val attributes = AudioAttributes.Builder()
      .setUsage(AudioAttributes.USAGE_ASSISTANCE_NAVIGATION_GUIDANCE)
      .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH).build()
    if (Build.VERSION.SDK_INT >= 26) { // lower any music while they talk
      focus = AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK)
        .setAudioAttributes(attributes).build()
        .also { context.getSystemService(AudioManager::class.java).requestAudioFocus(it) }
    }
    val format = AudioFormat.Builder().setSampleRate(RATE)
      .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
      .setChannelMask(AudioFormat.CHANNEL_OUT_MONO).build()
    val minimum = AudioTrack.getMinBufferSize(
      RATE, AudioFormat.CHANNEL_OUT_MONO, AudioFormat.ENCODING_PCM_16BIT)
    return AudioTrack.Builder().setAudioAttributes(attributes).setAudioFormat(format)
      .setBufferSizeInBytes(maxOf(minimum, CHUNK * 3)).build()
      .also { it.play() }
  }

  private fun close(context: Context) {
    val player = track ?: return
    track = null
    playback.execute {
      player.stop()
      Thread.sleep(200) // let the last chunk play out
      player.release()
    }
    if (Build.VERSION.SDK_INT >= 26) {
      focus?.let { context.getSystemService(AudioManager::class.java).abandonAudioFocusRequest(it) }
    }
    speaker = null
    Trip.notifyChange()
  }
}
