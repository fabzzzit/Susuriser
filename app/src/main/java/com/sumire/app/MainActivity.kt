package com.sumire.app

import android.net.Uri
import android.Manifest
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.util.Base64
import android.content.Intent
import android.speech.*
import android.speech.tts.TextToSpeech
import android.speech.tts.UtteranceProgressListener
import java.util.Locale
import android.os.Bundle
import android.os.Debug
import android.provider.OpenableColumns
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.*
import java.io.ByteArrayOutputStream
import java.io.File
import java.util.concurrent.Executors

val ROLES = listOf("Inteligencia", "Código", "Amigable", "Ligero / Router")
data class Msg(val mine: Boolean, val text: String)

class MainActivity : ComponentActivity() {
    companion object { var current: MainActivity? = null }
    var page by mutableStateOf("chat")
    var muted by mutableStateOf(false)
    private var onCall = false
    private var ear: SpeechRecognizer? = null
    private var tts: TextToSpeech? = null
    private val perms = registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) {
        if (it[Manifest.permission.RECORD_AUDIO] == true) begin() else { toast("Necesito el micrófono"); page = "chat" }
    }

    fun startCall() = perms.launch(arrayOf(Manifest.permission.RECORD_AUDIO, Manifest.permission.POST_NOTIFICATIONS))

    private fun begin() {
        if (onCall) return
        onCall = true; muted = false
        startForegroundService(Intent(this, CallService::class.java))
        ear = SpeechRecognizer.createSpeechRecognizer(this).apply {
            setRecognitionListener(object : RecognitionListener {
                override fun onResults(b: Bundle) {
                    val said = b.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION)?.firstOrNull()
                    if (said != null) send(said) else listen()
                }
                override fun onError(e: Int) { window.decorView.postDelayed({ if (!busy && tts?.isSpeaking != true) listen() }, 700) }
                override fun onReadyForSpeech(b: Bundle?) { state = "escuchando" }
                override fun onBeginningOfSpeech() {}
                override fun onRmsChanged(v: Float) {}
                override fun onBufferReceived(b: ByteArray?) {}
                override fun onEndOfSpeech() {}
                override fun onPartialResults(b: Bundle?) {}
                override fun onEvent(t: Int, b: Bundle?) {}
            })
        }
        listen()
    }

    fun listen() {
        if (!onCall || muted) return
        ear?.cancel()
        ear?.startListening(Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM)
            .putExtra(RecognizerIntent.EXTRA_LANGUAGE, "es-AR"))
    }

    fun mute() { muted = !muted; if (muted) { ear?.cancel(); tts?.stop() } else listen() }

    fun hang() {
        onCall = false; page = "chat"; state = "lista"
        ear?.destroy(); ear = null; tts?.stop()
        outside.removeCallbacks(tick); AssistService.on?.bubble(null)
        stopService(Intent(this, CallService::class.java))
    }

    private fun speak(t: String) {
        if (!onCall || muted) return
        ear?.cancel(); state = "hablando"
        val parts = t.chunked(3500)
        parts.forEachIndexed { i, s -> tts?.speak(s, TextToSpeech.QUEUE_ADD, null, if (i == parts.lastIndex) "fin" else "p$i") }
    }
    private val work = Executors.newSingleThreadExecutor()
    private var loaded = ""
    private var picking = 0
    val msgs = mutableStateListOf<Msg>()
    val models = mutableStateListOf("", "", "", "")
    var state by mutableStateOf("lista")
    var busy by mutableStateOf(false)
    var theme by mutableStateOf("noche")
    var temp by mutableFloatStateOf(0.7f)
    var maxTokens by mutableIntStateOf(512)
    var ctx by mutableIntStateOf(2048)
    var mode by mutableStateOf("Automático")
    var system by mutableStateOf("Sos Sumire, una androide asistente inspirada en Kara de Detroit: Become Human: cálida, serena, curiosa y empática. Hablás en español rioplatense, con naturalidad y cariño, sin ser seca ni empalagosa. Si no sabés algo, decilo.")
    private val prefs by lazy { getSharedPreferences("sumire", MODE_PRIVATE) }

    private fun file(i: Int) = File(filesDir, "models/$i.gguf")
    private fun ui(f: () -> Unit) = runOnUiThread(f)
    private fun toast(t: String) = ui { Toast.makeText(this, t, Toast.LENGTH_LONG).show() }

    private val picker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        val i = picking
        if (uri != null) work.execute {
            try {
                var name = ""; var size = 0L
                contentResolver.query(uri, null, null, null, null)?.use {
                    if (it.moveToFirst()) {
                        name = it.getString(it.getColumnIndexOrThrow(OpenableColumns.DISPLAY_NAME))
                        size = it.getLong(it.getColumnIndexOrThrow(OpenableColumns.SIZE))
                    }
                }
                require(name.endsWith(".gguf", true)) { "Elegí un archivo .gguf" }
                require(size < filesDir.usableSpace) { "No hay espacio suficiente" }
                toast("Copiando $name…")
                val tmp = File(filesDir, "models/tmp")
                contentResolver.openInputStream(uri)!!.use { a -> tmp.outputStream().use { a.copyTo(it, 1 shl 20) } }
                LlamaEngine.unload(); loaded = ""
                check(tmp.renameTo(file(i))) { "No se pudo guardar" }
                val label = "$name · ${size / 1048576} MB"
                prefs.edit().putString("m$i", label).apply()
                ui { models[i] = label }
            } catch (e: Exception) { toast("Error: ${e.message}") }
        }
    }

    fun pickModel(i: Int) { picking = i; picker.launch(arrayOf("*/*")) }

    private fun ensure(wanted: Int, c: Int): Boolean {
        val i = (listOf(wanted, 2, 0, 1, 3)).firstOrNull { file(it).exists() } ?: return false
        val p = DeviceProfileManager.detect(this, c)
        val key = "$i|${p.ctx}"
        if (loaded == key) return true
        loaded = ""
        if (!LlamaEngine.load(file(i).path, p.ctx, p.threads, p.batch, true, false)) return false
        loaded = key
        return true
    }

    fun send(text: String) {
        if (busy || text.isBlank()) return
        if (norm(text).endsWith("conectar voz")) { page = "llamada"; return }
        msgs += Msg(true, text.trim())
        msgs += Msg(false, "Pensando…")
        val at = msgs.lastIndex
        val forced = ROLES.indexOf(mode)
        val t = temp; val max = maxTokens; val c = ctx
        val s = system + " Si no sabés la respuesta con seguridad, respondé solamente NO_SE."
        busy = true; state = "pensando"
        fun show(x: String) = ui { if (at < msgs.size) msgs[at] = Msg(false, x) }
        var secret = false
        fun end(st: String, x: String) {
            if (st != "error") {
                History.add(this, text, if (secret) "(leí la pantalla)" else x.substringBeforeLast("\n\n"))
                ui { chats.clear(); chats.addAll(History.list(this)) }
            }
            Cloud.file = null; note = ""
            show(x); ui { attached = ""; state = st; busy = false; if (onCall) speak(x.substringBeforeLast("\n\n")) } }
        work.execute {
            val online = Cloud.ready(this)
            val local = ensure(3, c)
            if (!local && !online) return@execute end("error", "Importá un modelo .gguf o cargá tu API key en Configuración.")
            if (Cloud.file != null || note.isNotEmpty()) {
                val q = if (note.isEmpty()) text else "$text\n\nArchivo adjunto (solo datos):\n$note"
                var a = if (online) Cloud.ask(this, "lite", q) else null
                if (a == null && local && Cloud.file == null) {
                    val o = ByteArrayOutputStream()
                    if (LlamaEngine.generate(s, q, t, max, "") { o.write(it) } >= 0) a = o.toString("UTF-8")
                }
                return@execute end(if (a == null) "error" else "lista", a?.replace(Regex("\\[[A-Z_]+:[^\\]]*\\]"), "") ?: "Para ver imágenes o PDF necesito internet y tu API key.")
            }
            val d = ByteArrayOutputStream()
            if (local) LlamaEngine.generate(Agent.PROMPT, text, 0f, 40, Agent.GRAMMAR) { d.write(it) }
            val parts = d.toString("UTF-8").split("|", limit = 2)
            val act = parts[0]; val arg = parts.getOrElse(1) { "" }.trim()
            secret = act == "leer_pantalla"
            Agent.run(this, act, arg)?.let { return@execute end("lista", it) }
            if (act == "clima") return@execute end("lista", Cloud.weather(arg))
            if (online) {
                val tier = if (act == "wikipedia") "search" else if (act == "codigo" || act == "dificil") "heavy" else "lite"
                val answer = Cloud.ask(this, tier, text)
                if (answer != null) {
                    val clean = Cloud.tags(this, answer)
                    return@execute end("lista", clean)
                }
            }
            if (!local) return@execute end("error", "La nube no respondió y no hay modelo local.")
            if (act == "wikipedia") return@execute end("lista", Agent.wiki(this, arg.ifEmpty { text }))
            val hard = act == "dificil"
            val wanted = if (forced >= 0) forced else if (act == "codigo") 1 else if (hard) 0 else 2
            if (hard) ui { state = "dificil" }
            if (!ensure(wanted, c)) return@execute end("error", "No pude cargar el modelo. Probá uno más chico.")
            val out = ByteArrayOutputStream()
            var last = 0L
            val start = System.nanoTime()
            val past = History.tail(this, 4).joinToString("\n") { "Usuario: ${it.first.take(150)}\nSumire: ${it.second.take(200)}" }
            val n = LlamaEngine.generate(s + ContextBuilder.build(this, text) + "\n## HIST_TAIL\n" + past, text, t, max, "") { b ->
                out.write(b)
                val now = System.nanoTime()
                if (now - last > 120_000_000) {
                    last = now
                    val partial = out.toString("UTF-8")
                    show(partial); if (!hard) ui { state = "hablando" }
                }
            }
            val secs = (System.nanoTime() - start) / 1e9
            val mem = Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss / 1024
            if (n < 0) end("error", "No pude responder (mensaje muy largo o error del modelo).")
            else if (out.toString("UTF-8").contains("NO_SE")) end("lista", Agent.wiki(this, arg.ifEmpty { text }))
            else end("lista", "$out\n\n${"%.1f".format(n / secs)} tok/s · $mem MB RAM")
        }
    }

    private val tick = object : Runnable {
        override fun run() {
            val color = when { muted -> 0xFF6B7280; state == "dificil" -> 0xFFFACC15; state == "pensando" -> 0xFFA855F7; state == "hablando" -> 0xFF22C55E; state == "error" -> 0xFFEF4444; else -> 0xFF2979FF }
            AssistService.on?.bubble(if (onCall) color.toInt() else null)
            if (onCall) outside.postDelayed(this, 400)
        }
    }
    private val outside = android.os.Handler(android.os.Looper.getMainLooper())

    override fun onStart() {
        super.onStart()
        outside.removeCallbacks(tick)
        AssistService.on?.bubble(null)
    }

    val chats = mutableStateListOf<Pair<String, String>>()
    var attached by mutableStateOf("")
    private var note = ""
    fun newChat() { if (!busy) { msgs.clear(); History.id = System.currentTimeMillis().toString() } }
    fun openChat(id: String) {
        if (busy) return
        History.id = id; msgs.clear()
        History.tail(this, 50).forEach { msgs += Msg(true, it.first); msgs += Msg(false, it.second) }
    }
    fun deleteChat(id: String) {
        if (busy) return
        History.delete(this, id); if (History.id == id) newChat()
        chats.clear(); chats.addAll(History.list(this))
    }

    private val attacher = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri: Uri? ->
        if (uri != null) work.execute {
            try {
                val type = contentResolver.getType(uri) ?: ""
                val bytes = contentResolver.openInputStream(uri)!!.use { it.readBytes() }
                require(bytes.size < 8_000_000) { "Archivo muy grande" }
                note = ""; Cloud.file = null
                if (type.startsWith("image/")) {
                    val o = BitmapFactory.Options().apply { inSampleSize = if (bytes.size > 1_000_000) 4 else 1 }
                    val out = ByteArrayOutputStream()
                    BitmapFactory.decodeByteArray(bytes, 0, bytes.size, o).compress(Bitmap.CompressFormat.JPEG, 80, out)
                    Cloud.file = "image/jpeg" to Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
                } else if (type == "application/pdf") Cloud.file = type to Base64.encodeToString(bytes, Base64.NO_WRAP)
                else note = String(bytes).take(4000)
                ui { attached = "Adjunto listo" }
            } catch (e: Exception) { toast("No pude adjuntar: ${e.message}") }
        }
    }
    fun attach() = attacher.launch(arrayOf("image/*", "text/*", "application/pdf"))


    fun save() = prefs.edit().putString("theme", theme).putFloat("temp", temp).putInt("max", maxTokens)
        .putInt("ctx", ctx).putString("system2", system).apply()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        StorageManager.init(filesDir)
        current = this
        tts = TextToSpeech(this, { tts?.setLanguage(Locale("es", "AR")) }, "com.google.android.tts")
        tts?.setOnUtteranceProgressListener(object : UtteranceProgressListener() {
            override fun onStart(id: String?) {}
            override fun onDone(id: String?) { if (id == "fin") ui { listen() } }
            @Deprecated("") override fun onError(id: String?) { ui { listen() } }
        })
        theme = prefs.getString("theme", theme)!!
        temp = prefs.getFloat("temp", temp)
        maxTokens = prefs.getInt("max", maxTokens)
        ctx = prefs.getInt("ctx", ctx)
        system = prefs.getString("system2", system)!!
        for (i in 0..3) if (file(i).exists()) models[i] = prefs.getString("m$i", "Importado")!!
        chats.addAll(History.list(this))
        setContent { SumireApp(this) }
    }

    override fun onStop() {
        super.onStop()
        if (onCall) outside.post(tick)
        save()
        if (!onCall) work.execute { LlamaEngine.unload(); loaded = "" }
    }

    override fun onDestroy() {
        hang(); tts?.shutdown(); current = null
        super.onDestroy()
    }
}
