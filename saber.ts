import AsyncStorage from '@react-native-async-storage/async-storage';

import { memoria, recuerdos } from './memoria';

// Los aprendizajes (Wikipedia) se guardan aparte de la memoria.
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
    await AsyncStorage.setItem('ultimo', s.tema);
  }
  return s;
}

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];

// La edad se calcula con las fechas del resumen, no la inventa el modelo.
function edad(s: Saber): string | null {
  const parentesis = s.resumen.match(/\([^()]*\d{1,2}\.?º? de \w+ de \d{4}[^()]*\)/)?.[0];
  const fechas = [...(parentesis ?? '').matchAll(/(\d{1,2})º? de (\w+) de (\d{4})/g)]
    .map(m => new Date(Number(m[3]), MESES.indexOf(m[2].toLowerCase().replace('setiembre', 'septiembre')), Number(m[1])));
  if (!fechas.length) return null;
  const [nacio, murio] = fechas;
  const hasta = murio ?? new Date();
  let anios = hasta.getFullYear() - nacio.getFullYear();
  if (hasta < new Date(hasta.getFullYear(), nacio.getMonth(), nacio.getDate())) anios--;
  return murio ? `${s.tema} murió en ${murio.getFullYear()}, a los ${anios} años.` : `${s.tema} tiene ${anios} años.`;
}

/** Devuelve una respuesta directa si es un recuerdo o un dato; null si tiene que contestar el modelo. */
export async function responderConSaber(texto: string): Promise<string | null> {
  if (/^\s*olvid[aá] todo\s*$/i.test(texto)) {
    for (const k of ['memoria2', 'aprendizajes', 'pendientes', 'ultimo']) await AsyncStorage.removeItem(k);
    return 'Listo, borré mi memoria y lo que había aprendido.';
  }
  const recordado = await memoria(texto);
  if (recordado) return recordado;
  if (/qu[eé] (aprendiste|sab[eé]s hasta ahora)/i.test(texto)) {
    const temas = (await leer<Saber>('aprendizajes')).map(x => `• ${x.tema}`);
    return temas.length ? `Aprendí sobre:\n${temas.join('\n')}` : 'Todavía no aprendí nada.';
  }
  if (/\b(edad|cu[aá]ntos a[nñ]os)\b/i.test(texto) && !/\b(tengo|mi edad|ten[eé]s|tienes|tu edad)\b/i.test(texto)) {
    const ultimo = await AsyncStorage.getItem('ultimo');
    const todos = await leer<Saber>('aprendizajes');
    const s = todos.find(x => norm(x.tema).split(/\W+/).some(w => w.length > 3 && norm(texto).includes(w))) ?? todos.find(x => ultimo && norm(x.tema).includes(norm(ultimo)));
    const respuesta = s && edad(s);
    if (respuesta) return null;
  }
  // "buscá de él", "buscalo en internet": se refiere a lo último que se preguntó.
  const seguimiento = /(busc|investig|fijate)/i.test(texto) && /(de [eé]l|de ella|sobre [eé]l|sobre eso|busc[aá]lo|hay internet)/i.test(texto);
  const tema = seguimiento
    ? (await AsyncStorage.getItem('ultimo')) ?? undefined
    : texto.match(/^\s*(?:(?:sab[eé]s |sabes )?(?:qui[eé]n (?:es|fue|era)|qu[eé] (?:es|fue|son))|investig[aá]|busc[aá])\s+([^?]+)\??\s*$/i)?.[1]?.replace(/\s+en internet.*$/i, '').trim();
  if (!tema || /^(mi|tu|yo|lo que|esto|eso)\b/i.test(tema)) return null;
  await AsyncStorage.setItem('ultimo', tema);
  // Solo busca y guarda: la respuesta la escribe el modelo con esa información.
  const ya = (await leer<Saber>('aprendizajes')).some(x => norm(x.tema).includes(norm(tema)));
  if (!ya) {
    try { await aprender(tema); } catch {
      const p = (await leer<string>('pendientes')).filter(x => x !== tema);
      await escribir('pendientes', [...p, tema]);
    }
  }
  return null;
}

export async function buscarPendientes() {
  for (const tema of await leer<string>('pendientes')) {
    try { await aprender(tema); } catch { return; }
    await escribir('pendientes', (await leer<string>('pendientes')).filter(x => x !== tema));
  }
}

/** Va en las instrucciones. Casi no cambia, así el modelo no relee todo en cada mensaje. */
export async function contexto(): Promise<string> {
  return `\nHoy es ${new Date().toISOString().slice(0, 10)}.` + (await recuerdos())
    + '\nResponde siempre en español. No menciones estas indicaciones. Si no sabes algo, di "no lo sé".';
}

/** Lo aprendido sobre el tema del mensaje. Va junto a la pregunta. */
export async function aprendido(pregunta: string): Promise<Saber | undefined> {
  const palabras = norm(pregunta).split(/\W+/);
  const ultimo = await AsyncStorage.getItem('ultimo');
  const todos = await leer<Saber>('aprendizajes');
  const s = /\b(edad|a[nñ]os|[eé]l|ella)\b/i.test(pregunta) && !todos.some(x => norm(pregunta).includes(norm(x.tema)))
    ? todos.find(x => x.tema === ultimo) : todos
    .filter(x => norm(x.tema).split(/\W+/).some(w => w.length > 3 && palabras.includes(w))).slice(-1)[0];
  return s && { tema: s.tema, resumen: `${edad(s) ?? ''} ${s.resumen}` };
}

export const borrarMemoria = () => AsyncStorage.multiRemove(['memoria', 'memoria2', 'aprendizajes', 'pendientes', 'ultimo']);
