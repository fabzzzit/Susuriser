package com.sumire.app

import android.accessibilityservice.AccessibilityService
import android.content.Context
import android.content.Intent
import android.os.Bundle
import android.graphics.PixelFormat
import android.graphics.drawable.GradientDrawable
import android.view.Gravity
import android.view.View
import android.view.WindowManager
import android.view.accessibility.AccessibilityEvent
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONObject
import java.io.File
import java.net.URL
import java.net.URLEncoder
import java.text.Normalizer

fun norm(s: String) = Normalizer.normalize(s.lowercase(), Normalizer.Form.NFD).replace(Regex("[^a-z0-9 ]"), "").trim()

fun score(q: String, name: String): Double {
    val a = norm(q); val b = norm(name)
    if (a.isEmpty() || b.isEmpty()) return 0.0
    if (a == b) return 1.0
    if (" $b ".contains(" $a ") || " $a ".contains(" $b ")) return 0.9
    var row = IntArray(b.length + 1) { it }
    for (i in 1..a.length) {
        val next = IntArray(b.length + 1); next[0] = i
        for (j in 1..b.length) next[j] = minOf(next[j - 1] + 1, row[j] + 1, row[j - 1] + if (a[i - 1] == b[j - 1]) 0 else 1)
        row = next
    }
    return 1.0 - row[b.length].toDouble() / maxOf(a.length, b.length)
}

class AssistService : AccessibilityService() {
    companion object { var on: AssistService? = null }
    override fun onServiceConnected() { on = this }
    override fun onDestroy() { on = null; super.onDestroy() }
    override fun onAccessibilityEvent(e: AccessibilityEvent?) {}
    override fun onInterrupt() {}
    private var dot: View? = null
    fun bubble(color: Int?) {
        val wm = getSystemService(WindowManager::class.java)
        if (color == null) { dot?.let { wm.removeView(it) }; dot = null; return }
        val d = resources.displayMetrics.density
        val v = dot ?: View(this).also {
            it.setOnClickListener { startActivity(Intent(this, MainActivity::class.java).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)) }
            wm.addView(it, WindowManager.LayoutParams((64 * d).toInt(), (64 * d).toInt(), WindowManager.LayoutParams.TYPE_ACCESSIBILITY_OVERLAY,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE, PixelFormat.TRANSLUCENT).apply { gravity = Gravity.END or Gravity.CENTER_VERTICAL })
            dot = it
        }
        v.background = GradientDrawable().apply {
            shape = GradientDrawable.OVAL; setStroke((5 * d).toInt(), color)
            gradientType = GradientDrawable.RADIAL_GRADIENT; gradientRadius = 32 * d
            colors = intArrayOf(color, color and 0x00FFFFFF)
        }
    }
    private fun nodes(n: AccessibilityNodeInfo?): List<AccessibilityNodeInfo> =
        if (n == null) emptyList() else listOf(n) + (0 until n.childCount).flatMap { nodes(n.getChild(it)) }
    private fun label(n: AccessibilityNodeInfo) = (n.text ?: n.contentDescription)?.toString() ?: ""
    fun read() = nodes(rootInActiveWindow).filter { it.isVisibleToUser }.map { label(it) }.filter { it.isNotBlank() }.joinToString(". ")
    fun click(name: String): String {
        val best = nodes(rootInActiveWindow).filter { it.isVisibleToUser }.maxByOrNull { score(name, label(it)) }
        if (best == null || score(name, label(best)) < 0.6) return "No veo $name en la pantalla."
        var n: AccessibilityNodeInfo? = best
        while (n != null && !n.isClickable) n = n.parent
        return if (n?.performAction(AccessibilityNodeInfo.ACTION_CLICK) == true) "Abrí ${label(best)}." else "No pude tocar $name."
    }
    fun write(text: String): String {
        val field = nodes(rootInActiveWindow).firstOrNull { it.isEditable } ?: return "No veo dónde escribir."
        val b = Bundle().apply { putCharSequence(AccessibilityNodeInfo.ACTION_ARGUMENT_SET_TEXT_CHARSEQUENCE, text) }
        return if (field.performAction(AccessibilityNodeInfo.ACTION_SET_TEXT, b)) "Listo, lo escribí." else "No pude escribir."
    }
}

object Agent {
    private const val NEED = "Primero activá el control del celular en Configuración."

    val GRAMMAR = """
root ::= act "|" arg
act ::= "abrir_app" | "abrir_chat" | "escribir" | "tocar" | "leer_pantalla" | "wikipedia" | "charla" | "codigo" | "dificil" | "clima" | "navegar" | "desinstalar"
arg ::= [^|\n]{0,80}
"""
    const val PROMPT = """Clasificá el pedido. Respondé acción|dato.
abrir_app: abrir una aplicación (dato: nombre). abrir_chat: abrir una conversación (dato: persona).
escribir: escribir texto en pantalla (dato: el texto). tocar: entrar a un botón o sección (dato: su nombre).
leer_pantalla: ver o leer lo que hay en pantalla. wikipedia: piden buscar información (dato: tema).
clima: tiempo o temperatura (dato: ciudad). navegar: cómo llegar (dato: destino).
desinstalar: borrar una aplicación (dato: nombre).
codigo: programación. dificil: razonamiento, cálculo o explicación compleja. charla: todo lo demás.
Ejemplos: "poné el guasap" -> abrir_app|whatsapp ; "andá a lo de jonas" -> abrir_chat|jonas ; "cómo estás" -> charla|"""

    fun run(c: Context, act: String, arg: String): String? {
        val s = AssistService.on
        return when (act) {
            "abrir_chat" -> if (s == null) NEED else {
                if (s.click(arg).startsWith("No ")) { open(c, "WhatsApp"); Thread.sleep(1800) } else return "Abrí el chat de $arg."
                s.click(arg)
            }
            "navegar" -> Cloud.navigate(c, arg)
            "tocar" -> if (Regex("pagar|comprar|eliminar|borrar|transferir").containsMatchIn(norm(arg))) "Eso tocalo vos, por seguridad." else s?.click(arg) ?: NEED
            "escribir" -> s?.write(arg) ?: NEED
            "leer_pantalla" -> s?.read()?.ifBlank { "No veo texto en la pantalla." } ?: NEED
            "abrir_app" -> open(c, arg)
            "desinstalar" -> uninstall(c, arg)
            else -> null
        }
    }

    private fun launchable(c: Context) = c.packageManager.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
    fun apps(c: Context) = launchable(c).joinToString(", ") { it.loadLabel(c.packageManager).toString() }.take(3000)
    private val keep = setOf("com.whatsapp", "com.whatsapp.w4b", "com.google.android.youtube", "com.android.vending", "com.sumire.app")

    private fun uninstall(c: Context, name: String): String {
        val pm = c.packageManager
        val app = launchable(c).maxByOrNull { score(name, it.loadLabel(pm).toString()) }
        if (app == null || score(name, app.loadLabel(pm).toString()) < 0.8) return "No estoy segura de cuál es $name, así que no toco nada."
        val pkg = app.activityInfo.packageName
        if (pkg in keep) return "Esa app está protegida. No la voy a borrar."
        (AssistService.on ?: c).startActivity(Intent(Intent.ACTION_DELETE, android.net.Uri.parse("package:$pkg")).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "Te abrí la confirmación para desinstalar ${app.loadLabel(pm)}. Decidís vos."
    }

    private fun open(c: Context, name: String): String {
        val pm = c.packageManager
        val apps = pm.queryIntentActivities(Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER), 0)
        val app = apps.maxByOrNull { score(name, it.loadLabel(pm).toString()) }
        if (app == null || score(name, app.loadLabel(pm).toString()) < 0.6) return "No encontré la app $name."
        val i = pm.getLaunchIntentForPackage(app.activityInfo.packageName) ?: return "No pude abrirla."
        (AssistService.on ?: c).startActivity(i.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        return "Abriendo ${app.loadLabel(pm)}."
    }

    fun wiki(c: Context, q: String): String = try {
        val url = "https://es.wikipedia.org/w/api.php?action=query&format=json&generator=search&gsrlimit=1&prop=extracts&exintro=1&explaintext=1&gsrsearch=" + URLEncoder.encode(q, "UTF-8")
        val con = URL(url).openConnection().apply { connectTimeout = 8000; readTimeout = 8000; setRequestProperty("User-Agent", "Sumire/1.0") }
        val pages = JSONObject(con.getInputStream().bufferedReader().readText()).getJSONObject("query").getJSONObject("pages")
        val page = pages.getJSONObject(pages.keys().next())
        val title = page.getString("title"); val sum = page.getString("extract").take(700)
        File(c.filesDir, "learnings/${norm(title)}.md").writeText("# $title\n$sum\n")
        "No lo sabía. Según Wikipedia ($title): $sum"
    } catch (e: Exception) { "No lo sé y no pude encontrarlo en Wikipedia." }
}
