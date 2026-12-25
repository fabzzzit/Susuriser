import React, { useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { keepLocalCopy, pick } from '@react-native-documents/picker';
import { initLlama, loadLlamaModelInfo, LlamaContext } from 'llama.rn';
import SumireScreen, { Config, Mensaje, Modelo } from './SumireScreen';

type Guardado = { nombre: string; ruta: string };
type CtxItem = { ctx: LlamaContext; nCtx: number };

const STOP = ['</s>', '<|end|>', '<|eot_id|>', '<|end_of_text|>', '<|im_end|>', '<|endoftext|>', '<end_of_turn>'];
const guardar = (k: string, v: unknown) => { AsyncStorage.setItem(k, JSON.stringify(v)).catch(() => {}); };

const LOAD_TIMEOUT_MS = 60000;
const ROUTER_TIMEOUT_MS = 10000;
const MAIN_TIMEOUT_MS = 90000;

const sleep = (ms: number) => new Promise<void>(r => setTimeout(r, ms));

export default function App() {
  const [datos, setDatos] = useState<any>(null);
  const [importando, setImportando] = useState<Modelo | null>(null);
  const [progresoImport, setProgresoImport] = useState<number | null>(null);

  const archivos = useRef<Partial<Record<Modelo, Guardado>>>({});
  const cargados = useRef(new Map<string, CtxItem>());
  const ocupado = useRef(false);
  const peticion = useRef<{ cancelado: boolean; ctx?: LlamaContext } | null>(null);

  const releaseSafe = async (ctx: LlamaContext) => {
    try {
      await Promise.race([
        ctx.release().catch(() => {}),
        sleep(2500),
      ]);
    } catch {}
  };

  const liberar = async (excluir: string[] = []) => {
    const tareas: Promise<void>[] = [];
    for (const [ruta, item] of [...cargados.current]) {
      if (!excluir.includes(ruta)) {
        cargados.current.delete(ruta);
        tareas.push(releaseSafe(item.ctx));
      }
    }
    if (tareas.length) await Promise.all(tareas);
  };

  const initLlamaConTimeout = async (params: any, ms: number) => {
    const promesa = initLlama(params);
    promesa.then(() => {}).catch(() => {});
    let timer: any;
    try {
      const ctx = await Promise.race([
        promesa,
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('LOAD_TIMEOUT')), ms);
        }),
      ]);
      if (timer) clearTimeout(timer);
      return ctx;
    } catch (e) {
      if (timer) clearTimeout(timer);
      if ((e as any)?.message === 'LOAD_TIMEOUT') {
        promesa.then(c => releaseSafe(c)).catch(() => {});
      }
      throw e;
    }
  };

  const completionSafe = async (
    ctx: LlamaContext,
    params: any,
    timeoutMs: number,
    cancelado: () => boolean,
  ) => {
    let timer: any;
    let timedOut = false;
    const timeoutPromise = new Promise<never>((_, reject) => {
      timer = setTimeout(async () => {
        timedOut = true;
        try { await (ctx as any).stopCompletion?.(); } catch {}
        reject(new Error('TIMEOUT'));
      }, timeoutMs);
    });

    try {
      const r = await Promise.race([ctx.completion(params), timeoutPromise]);
      if (timer) clearTimeout(timer);
      if (cancelado()) throw new Error('CANCELLED');
      return r;
    } catch (e: any) {
      if (timer) clearTimeout(timer);
      if (timedOut) throw new Error('TIMEOUT');
      throw e;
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
      if (e === 'background' && !ocupado.current) liberar().catch(() => {});
    });
    return () => sub.remove();
  }, []);

  const cargar = async (
    ruta: string,
    config: Config,
    opciones?: { nCtx?: number; nBatch?: number; nThreads?: number },
  ) => {
    const nCtx = opciones?.nCtx ?? Math.min(Math.max(1024, config.contexto), 2048);
    const nBatch = opciones?.nBatch ?? 64;
    const nThreads = opciones?.nThreads ?? (config.bateria ? 2 : 3);

    const existente = cargados.current.get(ruta);
    if (existente && existente.nCtx >= nCtx) return existente.ctx;
    if (existente) {
      cargados.current.delete(ruta);
      await releaseSafe(existente.ctx);
    }

    if (config.unModelo) await liberar([ruta]);

    console.log('🔄 Cargando modelo:', ruta, { nCtx, nBatch, nThreads });
    const ctx = await initLlamaConTimeout({
      model: ruta,
      n_ctx: nCtx,
      n_batch: nBatch,
      n_gpu_layers: 0,
      n_threads: nThreads,
      use_mmap: true,
      use_mlock: false,
    }, LOAD_TIMEOUT_MS);

    cargados.current.set(ruta, { ctx, nCtx });
    console.log('✅ Modelo listo:', ruta);
    return ctx;
  };

  const elegir = async (
    pregunta: string,
    modo: Modelo | 'Automático',
    config: Config,
    setActiveCtx: (c: LlamaContext) => void,
    cancelado: () => boolean,
  ): Promise<Guardado> => {
    const a = archivos.current;
    const importados = Object.entries(a).filter(([, v]) => !!v) as [Modelo, Guardado][];
    if (importados.length === 0) throw new Error('sin modelos');

    const cualquiera = a.Inteligencia ?? a.Amigable ?? a['Código'] ?? a['Ligero / Router']!;
    if (modo !== 'Automático') return a[modo] ?? cualquiera;

    const router = a['Ligero / Router'];
    if (!config.router || !router) return cualquiera;
    if (importados.length === 1) return cualquiera;

    let ctxRouter: LlamaContext | undefined;
    try {
      ctxRouter = await cargar(router.ruta, config, { nCtx: 512, nBatch: 32, nThreads: 2 });
      setActiveCtx(ctxRouter);
      if (cancelado()) throw new Error('CANCELLED');

      const prompt = `Clasificá la consulta del usuario en una sola palabra. Opciones: CODIGO, INTELIGENCIA o AMIGABLE.\nConsulta: ${pregunta.slice(0, 400)}\nRespuesta:`;
      const r = await completionSafe(ctxRouter, {
        prompt,
        n_predict: 6,
        temperature: 0,
        top_k: 1,
        stop: [...STOP, '\n'],
      }, ROUTER_TIMEOUT_MS, cancelado);

      const t = (r.content || r.text || '').toUpperCase();
      const slot: Modelo = /C[OÓ]DIGO/.test(t) ? 'Código' : t.includes('AMIGABLE') ? 'Amigable' : 'Inteligencia';
      console.log('🧭 Router →', slot, t.trim());
      return a[slot] ?? cualquiera;
    } catch (e: any) {
      if (e?.message === 'CANCELLED') throw e;
      if (e?.message === 'TIMEOUT' && ctxRouter) {
        for (const [k, v] of [...cargados.current]) {
          if (v.ctx === ctxRouter) {
            cargados.current.delete(k);
            releaseSafe(v.ctx).catch(() => {});
          }
        }
      }
      console.log('⚠️ Router omitido/falló:', e?.message || e);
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
    const req = { cancelado: false, ctx: undefined as LlamaContext | undefined };
    peticion.current = req;
    const setActiveCtx = (c: LlamaContext) => { if (peticion.current === req) req.ctx = c; };
    const cancelado = () => req.cancelado;
    let ctxUsado: LlamaContext | undefined;

    try {
      const modelo = await elegir(historial[historial.length - 1].texto, modo, config, setActiveCtx, cancelado);
      if (cancelado()) return '⏹️ Detenido.';

      const ctx = await cargar(modelo.ruta, config);
      ctxUsado = ctx;
      setActiveCtx(ctx);
      if (cancelado()) return '⏹️ Detenido.';

      const nCtx = Math.min(Math.max(1024, config.contexto), 2048);
      const charBudget = Math.max(1500, Math.floor(nCtx * 2.5));
      const sys = config.instrucciones.slice(0, 800);

      let usado = sys.length;
      const mensajesRecortados: Mensaje[] = [];
      for (let i = historial.length - 1; i >= 0; i--) {
        const m = historial[i];
        const textoRec = m.texto.length > 1500 ? m.texto.slice(-1500) : m.texto;
        if (usado + textoRec.length + 30 > charBudget && mensajesRecortados.length >= 1) break;
        mensajesRecortados.unshift({ ...m, texto: textoRec });
        usado += textoRec.length + 30;
      }

      const nPredict = Math.min(Math.max(64, config.maxTokens), 1024);
      const paramsBase = {
        n_predict: nPredict,
        temperature: config.creatividad,
        top_p: 0.9,
        top_k: 40,
        repeat_penalty: 1.1,
      };

      const limpiar = (x: any) =>
        (x?.content || x?.text || '').replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();

      console.log('🚀 Generando con', modelo.nombre, 'nPredict', nPredict);
      let texto = '';
      try {
        const r = await completionSafe(ctx, {
          ...paramsBase,
          messages: [
            { role: 'system', content: sys },
            ...mensajesRecortados.map(m => ({
              role: m.rol === 'user' ? 'user' : 'assistant',
              content: m.texto,
            })),
          ],
          stop: STOP,
        }, MAIN_TIMEOUT_MS, cancelado);
        texto = limpiar(r);
      } catch (e: any) {
        if (e?.message === 'CANCELLED' || e?.message === 'TIMEOUT') throw e;
        console.log('⚠️ Plantilla de chat falló, usando prompt plano:', e?.message || e);
      }

      if (!texto && !cancelado()) {
        const plano = [
          `Sistema: ${sys}`,
          ...mensajesRecortados.map(m => `${m.rol === 'user' ? 'Usuario' : 'Sumire'}: ${m.texto}`),
          'Sumire:',
        ].join('\n');
        const r2 = await completionSafe(ctx, {
          ...paramsBase,
          prompt: plano,
          stop: [...STOP, '\nUsuario:', '\nSistema:'],
        }, MAIN_TIMEOUT_MS, cancelado);
        texto = limpiar(r2);
      }

      console.log('🏁 Generación terminada');
      if (cancelado()) return '⏹️ Detenido.';
      return texto || 'No pude generar una respuesta. Probá de nuevo.';
    } catch (e: any) {
      console.error('❌ responder:', e);
      if (e?.message === 'CANCELLED') return '⏹️ Detenido.';
      if (e?.message === 'TIMEOUT' && ctxUsado) {
        for (const [k, v] of [...cargados.current]) {
          if (v.ctx === ctxUsado) {
            cargados.current.delete(k);
            releaseSafe(v.ctx).catch(() => {});
          }
        }
        return '⏱️ La generación tardó demasiado y se detuvo. Probá con un modelo más liviano o reducí el largo máximo.';
      }
      if (e?.message === 'LOAD_TIMEOUT') {
        return '⏱️ El modelo tardó demasiado en cargar. Cerrá otras apps o usá un modelo más liviano.';
      }
      return '❌ Ocurrió un error al generar la respuesta. Revisá que el modelo esté bien importado.';
    } finally {
      if (ctxUsado && peticion.current?.cancelado) {
        try { await (ctxUsado as any).stopCompletion?.(); } catch {}
      }
      if (peticion.current === req) peticion.current = null;
      ocupado.current = false;
    }
  };

  const detener = async () => {
    const p = peticion.current;
    if (!p) return;
    p.cancelado = true;
    try { await (p.ctx as any)?.stopCompletion?.(); } catch {}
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

    setImportando(slot);
    setProgresoImport(5);
    const iv = setInterval(() => {
      setProgresoImport(v => {
        if (v == null) return 5;
        if (v >= 95) return 95;
        return Math.min(95, v + Math.max(1, Math.round((95 - v) * 0.12)));
      });
    }, 400);

    try {
      const [copia] = await keepLocalCopy({
        files: [{ uri: archivo.uri, fileName: `${Date.now()}-${nombre.replace(/[^\w.-]/g, '_')}` }],
        destination: 'documentDirectory',
      });
      if (copia.status !== 'success') throw new Error((copia as any).copyError || 'No se pudo copiar');

      let ruta = decodeURIComponent(copia.localUri);
      ruta = ruta.replace(/^file:\/\//, '');
      await loadLlamaModelInfo(ruta);

      archivos.current = { ...archivos.current, [slot]: { nombre, ruta } };
      guardar('modelos', archivos.current);
      setProgresoImport(100);
      return nombre;
    } finally {
      clearInterval(iv);
      setTimeout(() => {
        setImportando(null);
        setProgresoImport(null);
      }, 400);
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
        onStop={detener}
        onRemove={slot => {
          const g = archivos.current[slot];
          delete archivos.current[slot];
          guardar('modelos', archivos.current);
          if (g) {
            for (const [ruta, item] of [...cargados.current]) {
              if (ruta === g.ruta) {
                cargados.current.delete(ruta);
                releaseSafe(item.ctx).catch(() => {});
              }
            }
          }
        }}
        initialModels={nombres}
        initialChats={datos.chats}
        onChatsChange={v => guardar('chats', v)}
        initialTheme={datos.tema}
        onThemeChange={v => guardar('tema', v)}
        initialConfig={datos.config}
        onConfigChange={v => guardar('config', v)}
        importando={importando}
        progresoImportacion={progresoImport}
      />
    </SafeAreaProvider>
  );
}
