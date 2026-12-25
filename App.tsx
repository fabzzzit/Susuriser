import React, { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { DocumentDirectoryPath, readDir, unlink } from '@dr.pogodin/react-native-fs';
import { initLlama, loadLlamaModelInfo, LlamaContext } from 'llama.rn';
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

export default function App() {
  const [datos, setDatos] = useState<any>(null);
  const archivos = useRef<Partial<Record<Modelo, Guardado>>>({});
  const cargados = useRef(new Map<string, LlamaContext>());
  const ocupado = useRef(false);
  const cancelado = useRef(false);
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
    const sub = AppState.addEventListener('change', e => {
      if (e === 'background' && !ocupado.current) liberar();
    });
    return () => sub.remove();
  }, []);

  type Avisar = (parcial: string, estado: string) => void;

  const cargar = async (ruta: string, config: Config, avisar: Avisar) => {
    const router = archivos.current['Ligero / Router']?.ruta;
    if (config.unModelo) {
      for (const [r, ctx] of [...cargados.current]) {
        if (r !== ruta && r !== router) { cargados.current.delete(r); await ctx.release(); }
      }
    }
    let ctx = cargados.current.get(ruta);
    if (!ctx) {
      avisar('', 'Cargando modelo…');
      ctx = await initLlama(
        { model: ruta, n_ctx: config.contexto, n_gpu_layers: 0, n_threads: config.bateria ? 4 : 6 },
        p => avisar('', `Cargando modelo… ${Math.round(p)}%`),
      );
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

  const elegir = async (pregunta: string, modo: Modelo | 'Automático', config: Config, avisar: Avisar): Promise<Guardado> => {
    const a = archivos.current;
    const opciones = [a.Inteligencia, a.Amigable, a['Código']].filter(Boolean) as Guardado[];
    const cualquiera = opciones[0] ?? a['Ligero / Router']!;
    if (modo !== 'Automático') return a[modo] ?? cualquiera;
    const router = a['Ligero / Router'];
    if (!config.router || !router || opciones.length < 2) return cualquiera;
    const ctx = await cargar(router.ruta, config, avisar);
    avisar('', 'Analizando…');
    const t = (await generar(ctx, {
      messages: [
        { role: 'system', content: 'Clasificá la consulta. Respondé solo una palabra: CODIGO, INTELIGENCIA o AMIGABLE.' },
        { role: 'user', content: pregunta },
      ],
      n_predict: 8, temperature: 0,
    }, () => {})).toUpperCase();
    const slot: Modelo = /C[OÓ]DIGO/.test(t) ? 'Código' : t.includes('AMIGABLE') ? 'Amigable' : 'Inteligencia';
    return a[slot] ?? cualquiera;
  };

  const responder = async (historial: Mensaje[], modo: Modelo | 'Automático', config: Config, avisar: Avisar) => {
    if (!Object.values(archivos.current).some(Boolean)) return 'Primero importá un modelo GGUF en ☰ → Modelos.';
    ocupado.current = true;
    cancelado.current = false;
    try {
      const modelo = await elegir(historial[historial.length - 1].texto, modo, config, avisar);
      const ctx = await cargar(modelo.ruta, config, avisar);
      avisar('', 'Pensando…');
      const texto = await generar(ctx, {
        messages: [
          { role: 'system', content: config.instrucciones },
          ...historial.slice(-6).map(m => ({ role: m.rol === 'user' ? 'user' : 'assistant', content: m.texto })),
        ],
        n_predict: config.maxTokens, temperature: config.creatividad,
      }, t => avisar(limpiar(t), 'Escribiendo…'));
      return texto || 'No pude generar una respuesta. Probá de nuevo.';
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
