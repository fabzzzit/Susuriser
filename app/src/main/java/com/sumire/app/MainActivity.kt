package com.sumire.app

import android.net.Uri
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
    var system by mutableStateOf("Sos Sumire, una asistente local. Respondé en español, claro y amable. Si no sabés algo, decilo.")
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

    fun send(text: String) {
        if (busy || text.isBlank()) return
        msgs += Msg(true, text.trim())
        msgs += Msg(false, "Pensando…")
        val at = msgs.lastIndex
        val wanted = ROLES.indexOf(mode).takeIf { it >= 0 } ?: 2
        val t = temp; val max = maxTokens; val c = ctx; val s = system
        busy = true; state = "pensando"
        fun show(x: String) = ui { if (at < msgs.size) msgs[at] = Msg(false, x) }
        fun end(st: String, x: String) { show(x); ui { state = st; busy = false } }
        work.execute {
            val i = (listOf(wanted) + (0..3)).firstOrNull { file(it).exists() }
                ?: return@execute end("error", "Importá un modelo .gguf en Modelos.")
            val p = DeviceProfileManager.detect(this, c)
            val key = "$i|${p.ctx}"
            if (loaded != key) {
                loaded = ""
                if (!LlamaEngine.load(file(i).path, p.ctx, p.threads, p.batch, true, false))
                    return@execute end("error", "No pude cargar el modelo. Probá uno más chico.")
                loaded = key
            }
            val out = ByteArrayOutputStream()
            var last = 0L
            val start = System.nanoTime()
            val n = LlamaEngine.generate(s, text, t, max) { b ->
                out.write(b)
                val now = System.nanoTime()
                if (now - last > 100_000_000) {
                    last = now
                    val partial = out.toString("UTF-8")
                    show(partial); ui { state = "hablando" }
                }
            }
            val secs = (System.nanoTime() - start) / 1e9
            val mem = Debug.MemoryInfo().also { Debug.getMemoryInfo(it) }.totalPss / 1024
            if (n < 0) end("error", "No pude responder (mensaje muy largo o error del modelo).")
            else end("lista", "$out\n\n${"%.1f".format(n / secs)} tok/s · $mem MB RAM")
        }
    }

    fun save() = prefs.edit().putString("theme", theme).putFloat("temp", temp).putInt("max", maxTokens)
        .putInt("ctx", ctx).putString("system", system).apply()

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        StorageManager.init(filesDir)
        theme = prefs.getString("theme", theme)!!
        temp = prefs.getFloat("temp", temp)
        maxTokens = prefs.getInt("max", maxTokens)
        ctx = prefs.getInt("ctx", ctx)
        system = prefs.getString("system", system)!!
        for (i in 0..3) if (file(i).exists()) models[i] = prefs.getString("m$i", "Importado")!!
        setContent { SumireApp(this) }
    }

    override fun onStop() {
        super.onStop()
        save()
        work.execute { LlamaEngine.unload(); loaded = "" }
    }
}
