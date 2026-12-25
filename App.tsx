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

export default function App() {
  const [datos, setDatos] = useState<any>(null);
  const archivos = useRef<Partial<Record<Modelo, Guardado>>>({});
  const cargados = useRef(new Map<string, LlamaContext>());
  const ocupado = useRef(false);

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

  const cargar = async (ruta: string, config: Config) => {
    if (config.unModelo) await liberar(ruta);
    const clave = ruta;
    let ctx = cargados.current.get(clave);
    if (!ctx) {
      ctx = await initLlama({ model: ruta, n_ctx: config.contexto, n_gpu_layers: 0, n_threads: config.bateria ? 2 : 4 });
      cargados.current.set(clave, ctx);
    }
    return ctx;
  };

  const elegir = async (pregunta: string, modo: Modelo | 'Automático', config: Config): Promise<Guardado> => {
    const a = archivos.current;
    const cualquiera = a.Inteligencia ?? a.Amigable ?? a['Código'] ?? a['Ligero / Router'];
    if (!cualquiera) throw new Error('sin modelos');
    if (modo !== 'Automático') return a[modo] ?? cualquiera;
    const router = a['Ligero / Router'];
    if (!config.router || !router) return cualquiera;
    const ctx = await cargar(router.ruta, config);
    const r = await ctx.completion({
      messages: [
        { role: 'system', content: 'Clasificá la consulta. Respondé solo una palabra: CODIGO, INTELIGENCIA o AMIGABLE.' },
        { role: 'user', content: pregunta },
      ],
      jinja: true, n_predict: 8, temperature: 0, stop: STOP,
    });
    const t = (r.content || r.text).toUpperCase();
    const slot: Modelo = /C[OÓ]DIGO/.test(t) ? 'Código' : t.includes('AMIGABLE') ? 'Amigable' : 'Inteligencia';
    return a[slot] ?? cualquiera;
  };

  const responder = async (historial: Mensaje[], modo: Modelo | 'Automático', config: Config) => {
    if (!Object.values(archivos.current).some(Boolean)) return 'Primero importá un modelo GGUF en ☰ → Modelos.';
    ocupado.current = true;
    try {
      const modelo = await elegir(historial[historial.length - 1].texto, modo, config);
      const ctx = await cargar(modelo.ruta, config);
      const r = await ctx.completion({
        messages: [
          { role: 'system', content: config.instrucciones },
          ...historial.slice(-8).map(m => ({ role: m.rol === 'user' ? 'user' : 'assistant', content: m.texto })),
        ],
        jinja: true, n_predict: config.maxTokens, temperature: config.creatividad, stop: STOP,
      });
      const texto = (r.content || r.text).replace(/<think>[\s\S]*?(<\/think>|$)/g, '').trim();
      return texto || 'No pude generar una respuesta. Probá de nuevo.';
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
  };

  if (!datos) return null;
  const nombres = Object.fromEntries(Object.entries(archivos.current).map(([k, v]) => [k, (v as Guardado).nombre]));

  return (
    <SafeAreaProvider>
      <SumireScreen
        onSend={responder}
        onImport={importar}
        onRemove={slot => { delete archivos.current[slot]; guardar('modelos', archivos.current); liberar(); }}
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
