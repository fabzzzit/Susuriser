import AsyncStorage from '@react-native-async-storage/async-storage';

// "memoria": lo que contás de vos. "aprendizajes": lo que buscó en Wikipedia. Se guardan por separado.
type Saber = { tema: string; resumen: string };
const leer = async <T>(k: string): Promise<T[]> => JSON.parse((await AsyncStorage.getItem(k)) ?? '[]');
const escribir = (k: string, v: unknown[]) => AsyncStorage.setItem(k, JSON.stringify(v));
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim();

async function wikipedia(tema: string): Promise<Saber | null> {
  const url = 'https://es.wikipedia.org/w/api.php?action=query&generator=search&gsrlimit=1&prop=extracts'
    + '&exintro=1&explaintext=1&format=json&formatversion=2&gsrsearch=' + encodeURIComponent(tema);
  const control = new AbortController();
  const reloj = setTimeout(() => control.abort(), 10000);
  try {
    const r = await fetch(url, { signal: control.signal, headers: { 'User-Agent': 'Sumire/1.0 (app personal; React Native)', 'Api-User-Agent': 'Sumire/1.0' } });
    if (!r.ok) throw new Error(`Wikipedia respondió ${r.status}`);
    const p = (await r.json()).query?.pages?.[0];
    // El título tiene que parecerse a lo preguntado, para no guardar cualquier cosa.
    const parecido = p && norm(tema).split(/\s+/).some(w => w.length > 2 && norm(p.title).includes(w));
    return parecido && p.extract ? { tema: p.title, resumen: p.extract.slice(0, 900) } : null;
  } finally {
    clearTimeout(reloj);
  }
}

export async function aprender(tema: string): Promise<Saber | null> {
  const s = await wikipedia(tema);
  if (s) {
    const todos = (await leer<Saber>('aprendizajes')).filter(x => x.tema !== s.tema);
    await escribir('aprendizajes', [...todos, s]);
  }
  return s;
}

/** Devuelve una respuesta directa si es un recuerdo o un dato; null si tiene que contestar el modelo. */
export async function responderConSaber(texto: string): Promise<string | null> {
  if (/^\s*olvid[aá] todo\s*$/i.test(texto)) {
    for (const k of ['memoria', 'aprendizajes', 'pendientes', 'ultimo']) await AsyncStorage.removeItem(k);
    return 'Listo, borré mi memoria y lo que había aprendido.';
  }
  const nombre = texto.match(/(?:me llamo|mi nombre es)\s+([\p{L}]+)/iu)?.[1];
  if (nombre) {
    const m = (await leer<string>('memoria')).filter(x => !x.startsWith('El usuario se llama'));
    await escribir('memoria', [...m, `El usuario se llama ${nombre}`]);
    return `¡Mucho gusto, ${nombre[0].toUpperCase() + nombre.slice(1)}! Yo soy Sumire.`;
  }
  const dato = texto.match(/^\s*(?:record[aá]|acordate|recuerda)(?: que)?\s+(.+)/i)?.[1]
    ?? (/^\s*(me gusta|vivo en|tengo \d|mi \w+ favorit)/i.test(texto) && !texto.includes('?') ? texto : null);
  if (dato) {
    const m = (await leer<string>('memoria')).filter(x => x !== dato);
    await escribir('memoria', [...m, dato].slice(-30));
    if (/^\s*(record|acordate|recuerda)/i.test(texto)) return 'Listo, lo guardé en mi memoria.';
    return null;
  }
  // "buscá de él", "buscalo en internet": se refiere a lo último que se preguntó.
  const seguimiento = /(busc|investig|fijate)/i.test(texto) && /(de [eé]l|de ella|sobre [eé]l|sobre eso|busc[aá]lo|hay internet)/i.test(texto);
  const tema = seguimiento
    ? (await AsyncStorage.getItem('ultimo')) ?? undefined
    : texto.match(/^\s*(?:(?:sab[eé]s |sabes )?(?:qui[eé]n (?:es|fue|era)|qu[eé] (?:es|fue|son))|investig[aá]|busc[aá])\s+([^?]+)\??\s*$/i)?.[1]?.replace(/\s+en internet.*$/i, '').trim();
  if (!tema || /^(mi|tu|yo|lo que|esto|eso)\b/i.test(tema)) return null;
  await AsyncStorage.setItem('ultimo', tema);
  const sabido = (await leer<Saber>('aprendizajes')).find(x => norm(x.tema).includes(norm(tema)));
  if (sabido) return `${sabido.resumen}\n\n(Wikipedia: ${sabido.tema})`;
  try {
    const s = await aprender(tema);
    return s ? `${s.resumen}\n\n(Wikipedia: ${s.tema}. Lo guardé en aprendizajes.)` : 'No lo sé, y no encontré nada claro en Wikipedia.';
  } catch (e: any) {
    const p = (await leer<string>('pendientes')).filter(x => x !== tema);
    await escribir('pendientes', [...p, tema]);
    return `No pude conectarme a Wikipedia (${e?.message ?? e}). Lo anoté para buscarlo después.`;
  }
}

export async function buscarPendientes() {
  for (const tema of await leer<string>('pendientes')) {
    try { await aprender(tema); } catch { return; }
    await escribir('pendientes', (await leer<string>('pendientes')).filter(x => x !== tema));
  }
}

/** Lo que se agrega a las instrucciones del modelo, en cualquier chat. */
export async function contexto(pregunta: string): Promise<string> {
  const memoria = await leer<string>('memoria');
  const tema = (await leer<Saber>('aprendizajes')).filter(x => norm(pregunta).includes(norm(x.tema))).slice(-1)[0];
  return (memoria.length ? `\nDatos que te contó el usuario: ${memoria.join('. ')}` : '')
    + (tema ? `\nInformación sobre ${tema.tema}: ${tema.resumen}` : '')
    + '\nNunca inventes datos sobre personas o hechos: si no estás segura, di "no lo sé".';
}

