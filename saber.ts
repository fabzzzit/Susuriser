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
    const r = await fetch(url, { signal: control.signal, headers: { 'Api-User-Agent': 'Sumire/1.0' } });
    if (!r.ok) throw new Error('sin conexión');
    const p = (await r.json()).query?.pages?.[0];
    // El título tiene que parecerse a lo preguntado, para no guardar cualquier cosa.
    const parecido = p && norm(tema).split(/\s+/).some(w => w.length > 2 && norm(p.title).includes(w));
    return parecido && p.extract ? { tema: p.title, resumen: p.extract.slice(0, 900) } : null;
  } finally {
    clearTimeout(reloj);
  }
}

async function aprender(tema: string): Promise<Saber | null> {
  const s = await wikipedia(tema);
  if (s) {
    const todos = (await leer<Saber>('aprendizajes')).filter(x => x.tema !== s.tema);
    await escribir('aprendizajes', [...todos, s]);
  }
  return s;
}

/** Devuelve una respuesta directa si es un recuerdo o un dato; null si tiene que contestar el modelo. */
export async function responderConSaber(texto: string): Promise<string | null> {
  const dato = texto.match(/^\s*(?:record[aá]|acordate|recuerda)(?: que)?\s+(.+)/i)?.[1]
    ?? (/^\s*(me llamo|mi nombre es|me gusta|vivo en|tengo \d|mi \w+ favorit)/i.test(texto) && !texto.includes('?') ? texto : null);
  if (dato) {
    const m = (await leer<string>('memoria')).filter(x => x !== dato);
    await escribir('memoria', [...m, dato].slice(-30));
    if (/^\s*(record|acordate|recuerda)/i.test(texto)) return 'Listo, lo guardé en mi memoria.';
    return null;
  }
  const tema = texto.match(/^\s*(?:(?:sab[eé]s |sabes )?(?:qui[eé]n (?:es|fue|era)|qu[eé] (?:es|fue|son))|investig[aá]|busc[aá])\s+([^?]+)\??\s*$/i)?.[1]?.trim();
  if (!tema || /^(mi|tu|yo|lo que|esto|eso)\b/i.test(tema)) return null;
  const sabido = (await leer<Saber>('aprendizajes')).find(x => norm(x.tema).includes(norm(tema)));
  if (sabido) return `${sabido.resumen}\n\n(Wikipedia: ${sabido.tema})`;
  try {
    const s = await aprender(tema);
    return s ? `${s.resumen}\n\n(Wikipedia: ${s.tema}. Lo guardé en aprendizajes.)` : 'No lo sé, y no encontré nada claro en Wikipedia.';
  } catch {
    const p = (await leer<string>('pendientes')).filter(x => x !== tema);
    await escribir('pendientes', [...p, tema]);
    return 'No lo sé todavía. Lo anoté y lo busco cuando haya Internet.';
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

export async function ver(que: 'memoria' | 'aprendizajes'): Promise<string> {
  const lista = await leer<any>(que);
  return lista.map(x => `• ${typeof x === 'string' ? x : x.tema}`).join('\n') || 'Todavía no hay nada.';
}
export const borrar = (que: 'memoria' | 'aprendizajes') => AsyncStorage.removeItem(que);
