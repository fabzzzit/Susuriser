@file:OptIn(androidx.compose.ui.text.ExperimentalTextApi::class)
package com.sumire.app

import androidx.activity.compose.BackHandler
import androidx.compose.animation.core.*
import androidx.compose.foundation.*
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.itemsIndexed
import androidx.compose.foundation.lazy.rememberLazyListState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.text.font.*
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import java.util.Calendar
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.ui.draw.clip
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.*
import androidx.compose.ui.graphics.drawscope.scale
import androidx.compose.ui.graphics.graphicsLayer
import androidx.compose.ui.graphics.vector.PathParser
import kotlinx.coroutines.launch

class Pal(val name: String, val bg: Long, val panel: Long, val card: Long, val tx: Long, val mut: Long, val ac: Long, val on: Long)
val THEMES = mapOf(
    "noche" to Pal("Sakura noche", 0x100e1c, 0x1b1930, 0x2b2748, 0xf4f1fb, 0xa9a2c6, 0xcfc6ea, 0x17122e),
    "dia" to Pal("Sakura día", 0xfbfaff, 0xf1eef9, 0xe4dff3, 0x1b1930, 0x635d80, 0x2b2748, 0xffffff),
    "amoled" to Pal("AMOLED", 0x000000, 0x0d0c14, 0x1a1827, 0xffffff, 0x9994ac, 0xe9e4f7, 0x000000),
    "rosa" to Pal("Rosa", 0x1c0f18, 0x2a1724, 0x402337, 0xfff0f6, 0xc99db2, 0xffc2d9, 0x3a0d22),
    "oceano" to Pal("Océano", 0x0a1422, 0x101f33, 0x1b3049, 0xeef6ff, 0x95adc7, 0xb5dcff, 0x062033),
    "midnight" to Pal("Sumire Midnight", 0x070b19, 0x0f172a, 0x2e1a56, 0xf8fafc, 0xa5a9c4, 0xc084fc, 0x1a0b2e),
    "detroit" to Pal("Detroit Cyber", 0x050c14, 0x0b1826, 0x0c2a4a, 0xf8fafc, 0x8fb0c6, 0x00e5ff, 0x00232b),
    "amethyst" to Pal("Amethyst Royal", 0x0d0714, 0x180d26, 0x241038, 0xf8fafc, 0xb49fc8, 0xd946ef, 0x1d0522),
    "eclipse" to Pal("Eclipse Silver", 0x0b0d12, 0x151922, 0x232a40, 0xf8fafc, 0x9aa3b8, 0x60a5fa, 0x06172e))
private fun c(v: Long) = Color(0xFF000000 or v)

private val quicksand = FontFamily(listOf(500, 600, 700).map {
    Font(R.font.quicksand, FontWeight(it), variationSettings = FontVariation.Settings(FontVariation.weight(it)))
})

private val ICONS = mapOf(
    "menu" to "M4 7h16M4 12h10M4 17h16", "tema" to "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 4a8 8 0 0 1 0 16",
    "edit" to "M4 20h4L19 9l-4-4L4 16zM13 7l4 4", "mas" to "M12 5v14M5 12h14",
    "mic" to "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0zM5 11a7 7 0 0 0 14 0M12 18v3M9 21h6",
    "enviar" to "M12 19V5M6 11l6-6 6 6", "atras" to "M19 12H5M11 6l-6 6 6 6", "sig" to "M9 6l6 6-6 6",
    "modelos" to "M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9",
    "ajustes" to "M4 7h9M19 7h1M4 17h1M11 17h9M13 7a3 3 0 1 0 6 0a3 3 0 1 0-6 0M5 17a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
    "brillo" to "M12 3l2 7 7 2-7 2-2 7-2-7-7-2 7-2z", "codigo" to "M8 7l-5 5 5 5M16 7l5 5-5 5",
    "corazon" to "M12 20S4 15 4 9.5A4.5 4.5 0 0 1 12 7a4.5 4.5 0 0 1 8 2.5C20 15 12 20 12 20z",
    "reloj" to "M12 4a8 8 0 1 0 0 16a8 8 0 1 0 0-16zM12 8v4l3 2")

private val cs @Composable get() = MaterialTheme.colorScheme

@Composable
private fun Ico(n: String, color: Color = cs.onBackground) {
    val path = remember(n) { PathParser().parsePathString(ICONS.getValue(n)).toPath() }
    Canvas(Modifier.size(22.dp)) {
        scale(size.width / 24f, Offset.Zero) { drawPath(path, color, style = Stroke(1.8f, cap = StrokeCap.Round, join = StrokeJoin.Round)) }
    }
}

@Composable
private fun Btn(n: String, bg: Color = Color.Transparent, tint: Color = cs.onBackground, click: () -> Unit) {
    Box(Modifier.size(42.dp).clip(CircleShape).background(bg).clickable(onClick = click), Alignment.Center) { Ico(n, tint) }
}

@Composable
private fun Card(title: String, sub: String = "", icon: String? = null, click: () -> Unit = {}, end: @Composable () -> Unit = {}) {
    Surface(click, Modifier.fillMaxWidth().padding(vertical = 5.dp), shape = RoundedCornerShape(22.dp),
        color = cs.surface, border = BorderStroke(1.dp, cs.surfaceVariant)) {
        Row(Modifier.padding(14.dp), Arrangement.spacedBy(14.dp), Alignment.CenterVertically) {
            if (icon != null) Box(Modifier.size(42.dp).background(cs.surfaceVariant, RoundedCornerShape(15.dp)), Alignment.Center) { Ico(icon, cs.primary) }
            Column(Modifier.weight(1f)) {
                Text(title, fontWeight = FontWeight.Bold)
                if (sub.isNotEmpty()) Text(sub, color = cs.onSurfaceVariant, fontSize = 13.sp)
            }
            end()
        }
    }
}

@Composable
private fun Header(title: String, left: @Composable () -> Unit, right: @Composable RowScope.() -> Unit = {}) {
    Box(Modifier.fillMaxWidth().padding(12.dp)) {
        Box(Modifier.align(Alignment.CenterStart)) { left() }
        Text(title, Modifier.align(Alignment.Center), fontSize = 17.sp, fontWeight = FontWeight.SemiBold)
        Row(Modifier.align(Alignment.CenterEnd), content = right)
    }
}

@Composable
fun SumireApp(a: MainActivity) {
    val key = if (a.theme == "auto") (if (isSystemInDarkTheme()) "noche" else "dia") else a.theme
    val p = THEMES[key] ?: THEMES.getValue("noche")
    val colors = (if (key == "dia") lightColorScheme() else darkColorScheme()).copy(primary = c(p.ac), onPrimary = c(p.on),
        background = c(p.bg), onBackground = c(p.tx), surface = c(p.panel), onSurface = c(p.tx),
        surfaceVariant = c(p.card), onSurfaceVariant = c(p.mut), surfaceContainerHighest = c(p.card))
    MaterialTheme(colors) {
        CompositionLocalProvider(LocalTextStyle provides LocalTextStyle.current.copy(fontFamily = quicksand, fontSize = 15.sp)) {
            var page by a::page
            val drawer = rememberDrawerState(DrawerValue.Closed)
            val scope = rememberCoroutineScope()
            fun close() { scope.launch { drawer.close() } }
            val back = { page = "chat"; a.save() }
            BackHandler(page != "chat" || drawer.isOpen) { if (drawer.isOpen) close() else back() }
            Surface(Modifier.fillMaxSize(), color = cs.background, contentColor = cs.onBackground) {
                ModalNavigationDrawer(drawerState = drawer, gesturesEnabled = page == "chat", drawerContent = {
                    ModalDrawerSheet(Modifier.width(300.dp), drawerContainerColor = cs.surface) {
                        Column(Modifier.padding(12.dp)) {
                            Button({ a.newChat(); close() }, enabled = !a.busy) { Text("Chat nuevo") }
                            var q by remember { mutableStateOf("") }
                            OutlinedTextField(q, { q = it }, Modifier.fillMaxWidth(), placeholder = { Text("Buscar chats") }, shape = RoundedCornerShape(14.dp))
                            LazyColumn(Modifier.weight(1f)) {
                                itemsIndexed(a.chats.filter { it.second.contains(q, true) }) { _, ch ->
                                    Card(ch.second, click = { a.openChat(ch.first); page = "chat"; close() }) {
                                        Text("✕", Modifier.clickable { a.deleteChat(ch.first) }.padding(8.dp))
                                    }
                                }
                            }
                            Card("Modelos", icon = "modelos", click = { page = "modelos"; close() })
                            Card("Configuración", icon = "ajustes", click = { page = "ajustes"; close() })
                        }
                    }
                }) {
                    Column(Modifier.fillMaxSize()) {
                        when (page) {
                            "chat" -> {
                                Header("Sumire", { Btn("menu") { scope.launch { drawer.open() } } }) {
                                    Btn("tema") { page = "ajustes" }
                                    Btn("edit") { a.newChat() }
                                }
                                Chat(a) { page = "llamada" }
                            }
                            "llamada" -> Call(a, back)
                            else -> {
                                Header(if (page == "modelos") "Modelos" else "Configuración", { Btn("atras", click = back) })
                                if (page == "modelos") Models(a) else Settings(a)
                            }
                        }
                    }
                }
            }
        }
    }
}

@Composable
private fun ColumnScope.Chat(a: MainActivity, call: () -> Unit) {
    var text by remember { mutableStateOf("") }
    val list = rememberLazyListState()
    LaunchedEffect(a.msgs.lastOrNull()) { if (a.msgs.isNotEmpty()) list.scrollToItem(a.msgs.lastIndex, 100000) }
    LazyColumn(Modifier.weight(1f).fillMaxWidth().padding(horizontal = 18.dp), list) {
        if (a.msgs.isEmpty()) item {
            val h = Calendar.getInstance().get(Calendar.HOUR_OF_DAY)
            Spacer(Modifier.height(60.dp))
            Text(if (h in 5..12) "Buen día" else if (h in 13..19) "Buenas tardes" else "Buenas noches", color = cs.primary, fontSize = 17.sp)
            Text("¿Qué hacemos hoy?", Modifier.padding(bottom = 14.dp), fontSize = 32.sp, lineHeight = 38.sp, fontWeight = FontWeight.Bold)
            listOf(Triple("brillo", "Explicame algo difícil", "Paso a paso y simple"), Triple("codigo", "Ayudame con código", "Errores, ideas y lógica"),
                Triple("corazon", "Charlemos un rato", "Contame cómo va todo"), Triple("reloj", "Organizá mi día", "Tareas y prioridades"))
                .forEach { (i, t, d) -> Card(t, d, i, { a.send(t) }) { Ico("sig", cs.onSurfaceVariant) } }
        }
        itemsIndexed(a.msgs) { _, m ->
            Box(Modifier.fillMaxWidth().padding(vertical = 7.dp), if (m.mine) Alignment.CenterEnd else Alignment.CenterStart) {
                Surface(shape = RoundedCornerShape(20.dp, 20.dp, if (m.mine) 6.dp else 20.dp, if (m.mine) 20.dp else 6.dp),
                    color = if (m.mine) cs.surfaceVariant else cs.surface, contentColor = cs.onSurface,
                    border = if (m.mine) null else BorderStroke(1.dp, cs.surfaceVariant)) {
                    Text(m.text, Modifier.widthIn(max = 300.dp).padding(16.dp, 11.dp))
                }
            }
        }
    }
    Column(Modifier.padding(12.dp).background(cs.surface, RoundedCornerShape(28.dp))
        .border(1.dp, cs.surfaceVariant, RoundedCornerShape(28.dp)).padding(8.dp)) {
        BasicTextField(text, { text = it }, Modifier.fillMaxWidth().padding(10.dp, 6.dp), maxLines = 4,
            textStyle = LocalTextStyle.current.copy(color = cs.onSurface), cursorBrush = SolidColor(cs.primary),
            decorationBox = { field -> Box { if (text.isEmpty()) Text("Escribile a Sumire", color = cs.onSurfaceVariant); field() } })
        Row(verticalAlignment = Alignment.CenterVertically) {
            Btn("mas") { a.attach() }
            Text(a.attached, fontSize = 12.sp, color = cs.primary)
            Choice(a.mode, listOf("Automático", "Inteligencia", "Código", "Amigable")) { a.mode = it }
            Spacer(Modifier.weight(1f))
            Btn("mic", cs.surfaceVariant, cs.primary, call)
            Spacer(Modifier.width(8.dp))
            Btn("enviar", cs.primary, cs.onPrimary) { if (!a.busy) { a.send(text); text = "" } }
        }
    }
}

@Composable
private fun Choice(value: String, options: List<String>, pick: (String) -> Unit) {
    var open by remember { mutableStateOf(false) }
    Box {
        Text("$value ▾", Modifier.clip(RoundedCornerShape(14.dp)).background(cs.surfaceVariant).clickable { open = true }.padding(10.dp, 7.dp))
        DropdownMenu(open, { open = false }) {
            options.forEach { DropdownMenuItem({ Text(it) }, { pick(it); open = false }) }
        }
    }
}

@Composable
private fun ColumnScope.Call(a: MainActivity, hang: () -> Unit) {
    DisposableEffect(Unit) { a.startCall(); onDispose { a.hang() } }
    val st = if (a.muted) "apagado" else a.state
    val color = Color(when (st) { "error" -> 0xFFEF4444; "dificil" -> 0xFFFACC15; "apagado" -> 0xFF6B7280; "pensando" -> 0xFFA855F7; "hablando" -> 0xFF22C55E; else -> 0xFF2979FF })
    val fast = st == "pensando"
    val pulse = key(fast) {
        rememberInfiniteTransition(label = "orbe").animateFloat(0f, 1f, infiniteRepeatable(
            tween(if (fast) 175 else 1000, easing = if (fast) LinearEasing else CubicBezierEasing(0.42f, 0f, 0.58f, 1f)),
            RepeatMode.Reverse), label = "p")
    }
    Header(when (st) { "escuchando" -> "Escuchando"; "pensando" -> "Pensando"; "hablando" -> "Hablando"; "error" -> "Algo salió mal"; "apagado" -> "Silenciado"; else -> "Conectando" }, {})
    Box(Modifier.weight(1f).fillMaxWidth(), Alignment.Center) {
        Box(Modifier.size(190.dp).graphicsLayer {
            if (st == "apagado") alpha = 0.6f
            else if (fast) alpha = 1f - 0.8f * pulse.value
            else { scaleX = 1f - 0.07f * pulse.value; scaleY = scaleX; alpha = 1f - 0.3f * pulse.value }
        }.background(Brush.radialGradient(listOf(color, color.copy(alpha = 0f))), CircleShape).border(8.dp, color, CircleShape))
    }
    Text(a.msgs.lastOrNull { !it.mine }?.text ?: "", Modifier.fillMaxWidth().heightIn(max = 100.dp).padding(horizontal = 24.dp), textAlign = TextAlign.Center)
    Row(Modifier.fillMaxWidth().padding(20.dp), Arrangement.spacedBy(16.dp, Alignment.CenterHorizontally)) {
        Button({ a.mute() }, colors = ButtonDefaults.buttonColors(cs.surface, cs.onSurface)) { Text(if (a.muted) "Activar micrófono" else "Silenciar") }
        Button(hang, colors = ButtonDefaults.buttonColors(Color(0xFFE11D48), Color.White)) { Text("Colgar") }
    }
}

@Composable
private fun Models(a: MainActivity) {
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) {
        Text("Importá tus 4 modelos GGUF. El Ligero actúa como router y elige quién responde.", color = cs.onSurfaceVariant)
        val desc = listOf("Razonamiento principal", "Programación y lógica", "Charla y compañía", "Analiza y decide modelo y modo")
        ROLES.forEachIndexed { i, r ->
            Card(r, desc[i] + "\n" + a.models[i].ifEmpty { "Sin importar" }) {
                Button({ a.pickModel(i) }, enabled = !a.busy) { Text("Importar") }
            }
        }
    }
}

@Composable
private fun Settings(a: MainActivity) {
    Column(Modifier.verticalScroll(rememberScrollState()).padding(16.dp)) {
                val here = androidx.compose.ui.platform.LocalContext.current
        var sec by remember { mutableStateOf("") }
        BackHandler(sec != "") { sec = "" }
        if (sec == "") listOf("Celular", "Nube", "Tema", "Rendimiento", "Memoria").forEach { n -> Card(n, click = { sec = n }) { Ico("sig") } }
        else Text("‹ $sec", Modifier.clickable { sec = "" }.padding(8.dp), fontSize = 18.sp)
        if (sec == "Celular") {
        Card("Control del celular", "Activar en Accesibilidad", click = {
            here.startActivity(android.content.Intent(android.provider.Settings.ACTION_ACCESSIBILITY_SETTINGS))
        })
        }
        if (sec == "Nube") {
        Text("Nube", color = cs.onSurfaceVariant)
        var mode by remember { mutableStateOf(Config.get(here, "mode").ifEmpty { "Normal" }) }
        Card("Responder como") { Choice(mode, MODES.keys.toList()) { mode = it; Config.set(here, "mode", it) } }
        Config.fields.forEach { (k, label, _) ->
            var v by remember { mutableStateOf(Config.get(here, k)) }
            OutlinedTextField(v, { v = it; Config.set(here, k, it) }, Modifier.fillMaxWidth(), label = { Text(label) }, singleLine = true,
                visualTransformation = if (k.endsWith("key")) androidx.compose.ui.text.input.PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None)
        }
        }
        if (sec == "Tema") {
        Text("Tema", color = cs.onSurfaceVariant)
        (listOf("auto") + THEMES.keys).chunked(3).forEach { row ->
            Row(Modifier.padding(top = 12.dp), Arrangement.spacedBy(10.dp)) {
                row.forEach { k ->
                    val t = THEMES[k]
                    val sel = a.theme == k
                    Column(Modifier.weight(1f).clickable { a.theme = k }, horizontalAlignment = Alignment.CenterHorizontally) {
                        Column(Modifier.fillMaxWidth().height(92.dp).clip(RoundedCornerShape(16.dp))
                            .background(if (t == null) Brush.horizontalGradient(0.5f to c(0x100e1c), 0.5f to c(0xfbfaff)) else SolidColor(c(t.bg)))
                            .border(if (sel) 3.dp else 2.dp, if (sel) cs.primary else cs.surfaceVariant, RoundedCornerShape(16.dp))
                            .padding(8.dp, 10.dp), Arrangement.spacedBy(6.dp)) {
                            listOf((t?.card ?: 0x8d86acL) to 0.75f, (t?.ac ?: 0x8d86acL) to 0.5f).forEach { (col, w) ->
                                Box(Modifier.fillMaxWidth(w).height(9.dp).background(c(col), CircleShape))
                            }
                        }
                        Text((if (sel) "✓ " else "") + (t?.name ?: "Automático"), fontSize = 12.sp, textAlign = TextAlign.Center)
                    }
                }
                repeat(3 - row.size) { Spacer(Modifier.weight(1f)) }
            }
        }
        }
        if (sec == "Rendimiento") {
        Text("Rendimiento", color = cs.onSurfaceVariant)
        var profile by remember { mutableStateOf("Auto-Adaptar") }
        Card("Perfil") { Choice(profile, listOf("Auto-Adaptar", "Ultra Rápido", "Equilibrado")) { profile = it } }
        Text("Creatividad: ${"%.1f".format(a.temp)}")
        Slider(a.temp, { a.temp = it }, valueRange = 0f..1.5f)
        Text("Largo máximo: ${a.maxTokens} tokens")
        Slider(a.maxTokens.toFloat(), { a.maxTokens = it.toInt() }, valueRange = 128f..2048f)
        Text("Memoria de contexto: ${a.ctx}")
        Slider(a.ctx.toFloat(), { a.ctx = it.toInt() / 1024 * 1024 }, valueRange = 1024f..8192f)
        listOf("Router automático" to true, "Un modelo cargado a la vez" to true, "Ahorro de batería" to true,
            "Guardar historial" to true, "Leer respuestas en voz alta" to false, "Oye Sumire" to false).forEach { (n, start) ->
            var on by remember { mutableStateOf(start) }
            Card(n) { Switch(on, { on = it }) }
        }
        }
        if (sec == "Memoria") {
        var folder by remember { mutableStateOf("") }
        val root = androidx.compose.ui.platform.LocalContext.current.filesDir
        listOf("Memoria", "Aprendizajes").forEach { n -> Card(n, "Ver y gestionar", click = { folder = StorageManager.list(root, n) }) { Ico("sig") } }
        if (folder.isNotEmpty()) Text(folder)
        OutlinedTextField(a.system, { a.system = it }, Modifier.fillMaxWidth(), label = { Text("Instrucciones para Sumire") })
        }
    }
}
