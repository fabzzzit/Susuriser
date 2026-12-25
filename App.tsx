import React, { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { initLlama, loadLlamaModelInfo, LlamaContext } from 'llama.rn';
import SumireScreen, { Config, Mensaje, Modelo } from './SumireScreen';

type Guardado = { nombre: string; ruta: string };
const STOP = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|endoftext|>', '<end_of_turn>'];
const guardar = (k: string, v: unknown) => { AsyncStorage.setItem(k, JSON.stringify(v)).catch(() => {}); };

// 🔹 Timeout global para generación (evita "pensando" eterno)
const TIMEOUT_MS = 60000;
const ROUTER_TIMEOUT_MS = 15000;

// 🔹 Wrapper con timeout + cancelación segura
const completionConTimeout = async (
  ctx: LlamaContext,
  params: any,
  timeoutMs = TIMEOUT_MS,
): Promise<any> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let timedOut = false;

  const timeoutPromise = new Promise<never>((_, reject) => {
    timer = setTimeout(async () => {
      timedOut = true;
      try { await ctx.stopCompletion(); } catch {}
      reject(new Error('TIMEOUT'));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([ctx.completion(params), timeoutPromise]);
    if (timer) clearTimeout(timer);
    return result;
  } catch (e) {
    if (timer) clearTimeout(timer);
    if (timedOut) throw new Error('TIMEOUT');
    throw e;
  }
};

export default function App() {
  const [datos, setDatos] = useState<any>(null);
  // 🔹 Estado para indicador de importación
  const [importando, setImportando] = useState<Modelo | null>(null);
  const archivos = useRef<Partial<Record<Modelo, Guardado>>>({});
  const cargados = useRef(new Map<string, LlamaContext>());
  const ocupado = useRef(false);

  // 🔹 liberar() ahora acepta lista de rutas a excluir (no libera el contexto en uso)
  const liberar = async (excluir: string[] = []) => {
    for (const [ruta, ctx] of [...cargados.current]) {
      if (!excluir.includes(ruta)) {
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

  // 🔹 cargar() excluye la ruta actual al liberar (evita race conditions)
  const cargar = async (ruta: string, config: Config) => {
    console.log('🔄 Cargando modelo:', ruta);
    if (config.unModelo) await liberar([ruta]);
    let ctx = cargados.current.get(ruta);
    if (!ctx) {
      ctx = await initLlama({
        model: ruta,
        n_ctx: config.contexto,
        n_gpu_layers: 0,
        n_threads: config.bateria ? 2 : 4,
      });
      cargados.current.set(ruta, ctx);
    }
    console.log('✅ Modelo listo:', ruta);
    return ctx;
  };

  const elegir = async (
    pregunta: string,
    modo: Modelo | 'Automático',
    config: Config,
  ): Promise<Guardado> => {
    const a = archivos.current;
    const cualquiera = a.Inteligencia ?? a.Amigable ?? a['Código'] ?? a['Ligero / Router'];
    if (!cualquiera) throw new Error('sin modelos');
    if (modo !== 'Automático') return a[modo] ?? cualquiera;

    const router = a['Ligero / Router'];
    if (!config.router || !router) return cualquiera;

    // 🔹 Si el router falla o tarda, caemos al modelo por defecto (no colgamos la app)
    try {
      const ctx = await cargar(router.ruta, config);
      const r = await completionConTimeout(
        ctx,
        {
          messages: [
            { role: 'system', content: 'Clasificá la consulta. Respondé solo una palabra: CODIGO, INTELIGENCIA o AMIGABLE.' },
            { role: 'user', content: pregunta },
          ],
          jinja: true,
          n_predict: 8,
          temperature: 0,
          stop: STOP,
        },
        ROUTER_TIMEOUT_MS,
      );
      const t = (r.content || r.text || '').toUpperCase();
      const slot: Modelo = /C[OÓ]DIGO/.test(t)
        ? 'Código'
        : t.includes('AMIGABLE')
        ? 'Amigable'
        : 'Inteligencia';
      console.log('🧭 Router eligió:', slot, '→ texto:', t.trim());
      return a[slot] ?? cualquiera;
    } catch (e) {
      console.log('⚠️ Router falló, usando modelo por defecto:', e);
      return cualquiera;
    }
  };

  const responder = async (
    historial: Mensaje[],
    modo: Modelo | 'Automático',
    config: Config,
  ): Promise<string> => {
    if (!Object.values(archivos.current).some(Boolean)) {
      return 'Primero importá un modelo GGUF en ☰ → Modelos.';
    }
    ocupado.current = true;
    try {
      const modelo = await elegir(historial[historial.length - 1].texto, modo, config);
      const ctx = await cargar(modelo.ruta, config);
      console.log('🚀 Iniciando generación con:', modelo.nombre);

      const r = await completionConTimeout(ctx, {
        messages: [
          { role: 'system', content: config.instrucciones },
          ...historial.slice(-8).map(m => ({
            role: m.rol === 'user' ? 'user' : 'assistant',
            content: m.texto,
          })),
        ],
        jinja: true,
        n_predict: config.maxTokens,
        temperature: config.creatividad,
        stop: STOP,
      });

      console.log('🏁 Generación terminada');
      const texto = (r.content || r.text || '')
        .replace(/<think>[\s\S]*?(<\/think>|$)/g, '')
        .trim();
      return texto || 'No pude generar una respuesta. Probá de nuevo.';
    } catch (e: any) {
      console.error('❌ Error en responder:', e);
      if (e?.message === 'TIMEOUT') {
        return '⏱️ La generación tardó demasiado. Probá con un modelo más liviano o reducí el "Largo máximo" en ⚙ Configuración.';
      }
      return '❌ Ocurrió un error al generar la respuesta. Revisá que el modelo esté bien importado.';
    } finally {
      ocupado.current = false;
    }
  };

  const importar = async (slot: Modelo) => {
    let archivo;
    try {
      [archivo] = await pick({ type: ['*/*'] });
    } catch {
      return null;
    }
    const nombre = archivo.name ?? 'modelo.gguf';
    if (!nombre.toLowerCase().endsWith('.gguf')) throw new Error('No es un GGUF');

    // 🔹 Activamos indicador de importación
    setImportando(slot);
    try {
      const [copia] = await keepLocalCopy({
        files: [{ uri: archivo.uri, fileName: `${Date.now()}-${nombre.replace(/[^\w.-]/g, '_')}` }],
        destination: 'documentDirectory',
      });
      if (copia.status !== 'success') throw new Error(copia.copyError);
      const ruta = decodeURIComponent(copia.localUri);
      await loadLlamaModelInfo(ruta);
      archivos.current = { ...archivos.current, [slot]: { nombre, ruta } };
      guardar('modelos', archivos.current);
      return nombre;
    } finally {
      setImportando(null);
    }
  };

  if (!datos) return null;
  const nombres = Object.fromEntries(
    Object.entries(archivos.current).map(([k, v]) => [k, (v as Guardado).nombre]),
  );

  return (
    <SafeAreaProvider>
      <SumireScreen
        onSend={responder}
        onImport={importar}
        onRemove={slot => {
          delete archivos.current[slot];
          guardar('modelos', archivos.current);
          liberar();
        }}
        initialModels={nombres}
        initialChats={datos.chats}
        onChatsChange={v => guardar('chats', v)}
        initialTheme={datos.tema}
        onThemeChange={v => guardar('tema', v)}
        initialConfig={datos.config}
        onConfigChange={v => guardar('config', v)}
        // 🔹 Pasamos el estado de importación
        importando={importando}
      />
    </SafeAreaProvider>
  );
}
