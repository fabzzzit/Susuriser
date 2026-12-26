import React, { useEffect, useRef, useState } from 'react';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { DocumentDirectoryPath, readDir, unlink } from '@dr.pogodin/react-native-fs';
import { initLlama, loadLlamaModelInfo, LlamaContext } from 'llama.rn';
import { accion } from './acciones';
import { calcular } from './calc';
import { aprender, buscarPendientes, contexto, responderConSaber } from './saber';
import SumireScreen, { Config, Mensaje, Modelo } from './SumireScreen';

type Guardado = { nombre: string; ruta: string };
const STOP = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|endoftext|>', '<end_of_turn>'];
const guardar = (k: string, v: unknown) => { AsyncStorage.setItem(k, JSON.stringify(v)).catch(() => {}); };

const limpiar = (t: string) => t.replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
const buscar = async (nombre: string) => {
  try {
    for (const d of await readDir(DocumentDirectoryPath)) {
      if (d.name === nombre) return d;
      if (d.isDirectory()) {
        const f = (await readDir(d.path)).find(x => x.name === nombre);
        if (f) return f;
      }
    }
  } catch {}
  return null;
};

// Une mensajes seguidos del mismo rol (por ejemplo, si antes hubo un error).
const alternar = (historial: Mensaje[]) => {
  const salida: { role: string; content: string }[] = [];
  for (const m of historial.slice(-5)) {
    const role = m.rol === 'user' ? 'user' : 'assistant';
    const ultimo = salida[salida.length - 1];
    if (ultimo?.role === role) ultimo.content += `\n${m.texto}`;
    else if (ultimo || role === 'user') salida.push({ role, content: m.texto.slice(0, 600) });
  }
  return salida;
};

export default function App() {
  const [datos, setDatos] = useState<any>(null);
  const archivos = useRef<Partial<Record<Modelo, Guardado>>>({});
  const cargados = useRef(new Map<string, LlamaContext>());
  const ocupado = useRef(false);
  const cancelado = useRef(false);
  const cargando = useRef(new Map<string, Promise<LlamaContext>>());
  const activo = useRef<LlamaContext | null>(null);

  const liberar = async (menos?: string) => {
    for (const [ruta, ctx] of [...cargados.current]) {
      if (ruta !== menos) {
        cargados.current.delete(ruta);
        await ctx.release();
      }
    }
  };

  useEffect(() => {
    (async () => {
      const pares = await AsyncStorage.multiGet(['modelos', 'chats', 'tema', 'config']);
      const d: any = {};
      for (const [k, v] of pares) if (v) d[k] = JSON.parse(v);
      archivos.current = d.modelos ?? {};
      setDatos(d);
    })().catch(() => setDatos({}));
  }, []);

  type Avisar = (parcial: string, estado: string) => void;

  const cargar = async (ruta: string, config: Config, avisar: Avisar) => {
    const router = archivos.current['Ligero / Router']?.ruta;
    if (config.unModelo && ruta !== router) {
      for (const [r, ctx] of [...cargados.current]) {
        if (r !== ruta && r !== router) { cargados.current.delete(r); await ctx.release(); }
      }
    }
    let ctx = cargados.current.get(ruta);
    if (!ctx) {
      avisar('', 'Cargando modelo…');
      let carga = cargando.current.get(ruta);
      if (!carga) carga = initLlama(
        { model: ruta, n_ctx: config.contexto, n_gpu_layers: 0, n_threads: 4 },
        p => avisar('', `Cargando modelo… ${Math.round(p)}%`),
      );
      cargando.current.set(ruta, carga);
      try { ctx = await carga; } finally { cargando.current.delete(ruta); }
      cargados.current.set(ruta, ctx);
    }
    if (cancelado.current) throw new Error('Detenido');
    return ctx;
  };

  // Genera mostrando el texto a medida que sale. Si pasan 3 minutos sin nada, corta.
  const generar = async (ctx: LlamaContext, params: any, alToken: (t: string) => void) => {
    activo.current = ctx;
    let colgado = false;
    let reloj: ReturnType<typeof setTimeout>;
    const vigilar = () => {
      clearTimeout(reloj);
      reloj = setTimeout(() => { colgado = true; ctx.stopCompletion(); }, 180000);
    };
    vigilar();
    let todo = '';
    try {
      const r = await ctx.completion(
        { ...params, jinja: true, enable_thinking: false, stop: STOP },
        d => { todo += d.token; vigilar(); alToken(todo); },
      );
      if (colgado) throw new Error('El modelo tardó demasiado. Probá con uno más chico.');
      return limpiar(r.content || r.text || todo);
    } finally {
      clearTimeout(reloj!);
      activo.current = null;
    }
  };

  // El modelo Ligero decide qué modelo responde y si hay que buscar el dato en Wikipedia.
  const elegir = async (pregunta: string, modo: Modelo | 'Automático', config: Config, avisar: Avisar) => {
    const a = archivos.current;
    const base = a.Inteligencia ?? a.Amigable ?? a['Código'] ?? a['Ligero / Router']!;
    if (modo !== 'Automático') return { modelo: a[modo] ?? base, buscar: false };
    const router = a['Ligero / Router'];
    if (!config.router || !router) return { modelo: base, buscar: false };
    const ctx = await cargar(router.ruta, { ...config, contexto: 1024 }, avisar);
    avisar('', 'Analizando…');
    const ejemplos = [
      ['hola, cómo andás?', 'AMIGABLE'], ['hacé un script en godot', 'CODIGO'],
      ['cuál es la capital de Japón?', 'DATO'], ['ayudame a organizar mi semana', 'INTELIGENCIA'],
      ['contame sobre Lionel Messi', 'DATO'], ['hoy tuve un mal día', 'AMIGABLE'],
    ];
    const t = (await generar(ctx, {
      messages: [
        { role: 'system', content: 'Clasificá el mensaje. Respondé una sola palabra: CODIGO, INTELIGENCIA, AMIGABLE o DATO (preguntas sobre personas, lugares o hechos).' },
        ...ejemplos.flatMap(([u, r]) => [{ role: 'user', content: u }, { role: 'assistant', content: r }]),
        { role: 'user', content: pregunta },
      ],
      n_predict: 6, temperature: 0,
    }, () => {})).toUpperCase();
    const slot: Modelo = /C[OÓ]DIGO/.test(t) ? 'Código' : t.includes('AMIGABLE') ? 'Amigable' : 'Inteligencia';
    return { modelo: a[slot] ?? base, buscar: t.includes('DATO') };
  };

  const responder = async (historial: Mensaje[], modo: Modelo | 'Automático', config: Config, avisar: Avisar) => {
    const pregunta = historial[historial.length - 1].texto;
    const orden = await accion(pregunta);
    if (orden) return orden;
    const cuenta = calcular(pregunta);
    if (cuenta) return cuenta;
    buscarPendientes().catch(() => {});
    const sabido = await responderConSaber(pregunta);
    if (sabido) return sabido;
    if (!Object.values(archivos.current).some(Boolean)) return 'Primero importá un modelo GGUF en ☰ → Modelos.';
    ocupado.current = true;
    cancelado.current = false;
    try {
      const { modelo, buscar } = await elegir(pregunta, modo, config, avisar);
      let dato = null;
      if (buscar) {
        avisar('', 'Buscando en Wikipedia…');
        const tema = pregunta.replace(/[¿?]/g, '').replace(/^\s*(contame (sobre|de)|cu[aá]l (es|fue)|d[oó]nde (est[aá]|queda)|cu[aá]ndo (naci[oó]|fue)|decime)\s+/i, '');
        dato = await aprender(tema).catch(() => null);
      }
      const esCodigo = modelo === archivos.current['Código'];
      const ctx = await cargar(modelo.ruta, config, avisar);
      avisar('', 'Pensando…');
      let tokens = 0;
      let inicio = 0;
      const texto = await generar(ctx, {
        messages: [
          { role: 'system', content: (modelo === archivos.current.Amigable ? 'Eres Sumire, una amiga. Charla en español, breve y natural.' : config.instrucciones) + (await contexto(pregunta))
            + (dato ? `\nRespondé usando solo esta información de Wikipedia sobre ${dato.tema}: ${dato.resumen}` : '') },
          ...alternar(historial),
        ],
        n_predict: config.maxTokens, temperature: esCodigo ? 0.2 : Math.min(config.creatividad, 0.4), penalty_repeat: 1.1,
      }, t => {
        tokens++;
        inicio = inicio || Date.now();
        const seg = (Date.now() - inicio) / 1000;
        avisar(limpiar(t), seg > 1 ? `Escribiendo… ${(tokens / seg).toFixed(1)} tokens/s` : 'Escribiendo…');
      });
      if (!texto) return 'No pude generar una respuesta. Probá de nuevo.';
      return dato ? `${texto}\n\n(Fuente: Wikipedia, ${dato.tema})` : texto;
    } finally {
      ocupado.current = false;
    }
  };

  const detener = () => { cancelado.current = true; activo.current?.stopCompletion(); };

  const importar = async (slot: Modelo, avisar: (pct: number) => void) => {
    let archivo;
    try {
      [archivo] = await pick({ type: ['*/*'] });
    } catch {
      return null;
    }
    const nombre = archivo.name ?? 'modelo.gguf';
    if (!nombre.toLowerCase().endsWith('.gguf')) throw new Error('No es un GGUF');
    const fileName = `${Date.now()}-${nombre.replace(/[^\w.-]/g, '_')}`;
    avisar(0);
    // La copia no informa progreso: se mide cuánto pesa el archivo de destino.
    const reloj = setInterval(async () => {
      const copiado = await buscar(fileName);
      if (copiado && archivo.size) avisar(Math.min(99, Math.floor((copiado.size / archivo.size) * 100)));
    }, 700);
    const [copia] = await keepLocalCopy({
      files: [{ uri: archivo.uri, fileName }],
      destination: 'documentDirectory',
    }).finally(() => clearInterval(reloj));
    if (copia.status !== 'success') throw new Error(copia.copyError);
    const ruta = decodeURIComponent(copia.localUri);
    await loadLlamaModelInfo(ruta);
    avisar(100);
    archivos.current = { ...archivos.current, [slot]: { nombre, ruta } };
    guardar('modelos', archivos.current);
    return nombre;
  };

  // Deja el modelo principal cargado al abrir la app, para que el primer mensaje no espere.
  useEffect(() => {
    const m = archivos.current.Inteligencia;
    if (datos && m && !ocupado.current) {
      cargar(m.ruta, { contexto: 2048, unModelo: true, ...datos.config }, () => {}).catch(() => {});
    }
  }, [datos]);

  useEffect(() => { buscarPendientes().catch(() => {}); }, []);

  if (!datos) return null;
  const nombres = Object.fromEntries(Object.entries(archivos.current).map(([k, v]) => [k, (v as Guardado).nombre]));

  return (
    <SafeAreaProvider>
      <SumireScreen
        onSend={responder}
        onStop={detener}
        onImport={importar}
        onRemove={async slot => {
          const viejo = archivos.current[slot];
          delete archivos.current[slot];
          guardar('modelos', archivos.current);
          await liberar();
          if (viejo) await unlink(viejo.ruta.replace('file://', '')).catch(() => {});
        }}
        initialModels={nombres}
        initialChats={datos.chats}
        onChatsChange={v => guardar('chats', v)}
        initialTheme={datos.tema}
        onThemeChange={v => guardar('tema', v)}
        initialConfig={datos.config}
        onConfigChange={v => guardar('config', v)}
      />
    </SafeAreaProvider>
  );
}
