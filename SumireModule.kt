package com.sumire

import android.content.Intent
import android.hardware.camera2.*
import android.media.AudioManager
import android.net.Uri
import android.os.Bundle
import android.speech.*
import android.speech.tts.*
import com.facebook.react.ReactPackage
import com.facebook.react.bridge.*
import com.facebook.react.uimanager.ViewManager
import java.util.Locale

class SumireModule(private val c: ReactApplicationContext) : ReactContextBaseJavaModule(c) {
  override fun getName() = "Sumire"
  private val tts: TextToSpeech by lazy { TextToSpeech(c) {} }
  private var hablando: Promise? = null
  init { c.runOnUiQueueThread { tts.language = Locale("es", "US") } }
  private var oido: SpeechRecognizer? = null
  private var escuchando: Promise? = null

  private fun lanzar(i: Intent, p: Promise) = try {
    c.startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)); p.resolve(true)
  } catch (e: Exception) { p.resolve(false) }

  @ReactMethod fun apps(p: Promise) {
    val i = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
    val lista = Arguments.createArray()
    c.packageManager.queryIntentActivities(i, 0).forEach {
      lista.pushArray(Arguments.createArray().apply {
        pushString(it.loadLabel(c.packageManager).toString()); pushString(it.activityInfo.packageName) })
    }
    p.resolve(lista)
  }

  @ReactMethod fun contactos(p: Promise) = try {
    val d = android.provider.ContactsContract.Data.CONTENT_URI
    val lista = Arguments.createArray()
    c.contentResolver.query(d, arrayOf("display_name", "data1"), "mimetype = ?",
      arrayOf("vnd.android.cursor.item/vnd.com.whatsapp.profile"), null)?.use {
      while (it.moveToNext()) lista.pushArray(Arguments.createArray().apply {
        pushString(it.getString(0) ?: ""); pushString((it.getString(1) ?: "").substringBefore("@")) })
    }
    p.resolve(lista)
  } catch (e: Exception) { p.reject(e) }

  @ReactMethod fun abrir(paquete: String, p: Promise) {
    val i = c.packageManager.getLaunchIntentForPackage(paquete)
    if (i == null) p.resolve(false) else lanzar(i, p)
  }

  @ReactMethod fun intent(accion: String, data: String?, extras: ReadableMap, p: Promise) {
    val i = Intent(accion)
    if (accion == Intent.ACTION_INSERT) i.setDataAndType(Uri.parse(data), "vnd.android.cursor.item/event")
    else if (data != null) i.data = Uri.parse(data)
    extras.toHashMap().forEach { (k, v) ->
      when {
        k.endsWith("Time") && v is Double -> i.putExtra(k, v.toLong())
        v is Double -> i.putExtra(k, v.toInt())
        v is Boolean -> i.putExtra(k, v)
        else -> i.putExtra(k, v.toString())
      }
    }
    lanzar(i, p)
  }

  @ReactMethod fun linterna(on: Boolean, p: Promise) = try {
    val m = c.getSystemService(CameraManager::class.java)
    val id = m.cameraIdList.first { m.getCameraCharacteristics(it).get(CameraCharacteristics.FLASH_INFO_AVAILABLE) == true }
    m.setTorchMode(id, on); p.resolve(true)
  } catch (e: Exception) { p.resolve(false) }

  @ReactMethod fun volumen(sube: Boolean, p: Promise) {
    val a = c.getSystemService(AudioManager::class.java)
    a.adjustStreamVolume(AudioManager.STREAM_MUSIC, if (sube) AudioManager.ADJUST_RAISE else AudioManager.ADJUST_LOWER, AudioManager.FLAG_SHOW_UI)
    p.resolve(true)
  }

  @ReactMethod fun hablar(texto: String, p: Promise) {
    hablando?.resolve(false); hablando = p
    tts.language = Locale("es", "US")
    tts.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
      override fun onStart(id: String?) {}
      override fun onDone(id: String?) { hablando?.resolve(true); hablando = null }
      @Deprecated("") override fun onError(id: String?) { onDone(id) }
    })
    if (tts.speak(texto.take(3500), TextToSpeech.QUEUE_FLUSH, null, "s") != TextToSpeech.SUCCESS) {
      hablando = null; p.resolve(false)
    }
  }

  private fun terminar(texto: String) { escuchando?.resolve(texto); escuchando = null; oido?.destroy(); oido = null }

  @ReactMethod fun escuchar(p: Promise) = c.runOnUiQueueThread {
    terminar(""); escuchando = p
    oido = SpeechRecognizer.createSpeechRecognizer(c).apply {
      setRecognitionListener(object : RecognitionListener {
        override fun onResults(r: Bundle?) = terminar(r?.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull() ?: "")
        override fun onError(e: Int) = terminar("")
        override fun onReadyForSpeech(b: Bundle?) {}
        override fun onBeginningOfSpeech() {}
        override fun onRmsChanged(v: Float) {}
        override fun onBufferReceived(b: ByteArray?) {}
        override fun onEndOfSpeech() {}
        override fun onPartialResults(b: Bundle?) {}
        override fun onEvent(t: Int, b: Bundle?) {}
      })
      startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
        .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-AR"))
    }
  }.let {}

  @ReactMethod fun callar() { tts.stop(); hablando?.resolve(false); hablando = null; c.runOnUiQueueThread { terminar("") } }
}

class SumirePackage : ReactPackage {
  @Deprecated("") override fun createNativeModules(c: ReactApplicationContext): List<NativeModule> = listOf(SumireModule(c))
  override fun createViewManagers(c: ReactApplicationContext): List<ViewManager<*, *>> = emptyList()
}
