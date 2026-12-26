import AsyncStorage from '@react-native-async-storage/async-storage';

// La memoria es un diccionario: clave ("nombre", "le gusta") -> valor. La app la lee y escribe sola.
type Memoria = Record<string, string>;
export const leerMemoria = async (): Promise<Memoria> => {
  const g = JSON.parse((await AsyncStorage.getItem('memoria2')) ?? '{}');
  return g;
};
const guardar = (m: Memoria) => AsyncStorage.setItem('memoria2', JSON.stringify(m));
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');

const DATOS: [RegExp, string][] = [
  [/^(?:hola,? )?soy (?!de\b|un\b|una\b|muy\b|el\b|la\b)([a-zñ]{3,})$/, 'nombre'],
  [/\b(?:escucho|me gusta escuchar) ([^,.!?]+)/, 'escucha'],
  [/\b(?:me llamo|mi nombre es) ([a-zñ]+)/, 'nombre'],
  [/\btengo (\d{1,3}) a[ñn]os/, 'edad'],
  [/\bvivo en ([^,.!?]+)/, 'vive en'],
  [/\b(?:trabajo (?:en|de|como)|estudio) ([^,.!?]+)/, 'estudia o trabaja'],
  [/\bno me gustan? ([^,.!?]+)/, 'no le gusta'],
  [/(?<!no )\bme (?:gustan?|encantan?) ([^,.!?]+)/, 'le gusta'],
  [/\bmi cumplea[ñn]os es (?:el )?([^,.!?]+)/, 'cumpleaños'],
];
const PREGUNTAS: [RegExp, string][] = [
  [/como me llamo|cual es mi nombre|sabes mi nombre/, 'nombre'],
  [/cuantos anos tengo|que edad tengo/, 'edad'],
  [/donde vivo/, 'vive en'],
  [/que no me gusta/, 'no le gusta'],
  [/que me gusta/, 'le gusta'],
  [/cuando (es )?(mi )?cumple/, 'cumpleaños'],
];

/** Guarda lo que contás y contesta lo que preguntás sobre vos. null = sigue el modelo. */
export async function memoria(texto: string): Promise<string | null> {
  const t = texto.toLowerCase().trim();
  const nuevos: string[] = [];
  const n = norm(t).replace(/[¿?!.]/g, '').trim();
  const m = await leerMemoria();

  if (/(que (sabes|recordas) (de|sobre) mi|quien soy|me conoces)/.test(n)) {
    return Object.keys(m).length ? `Bueno, ${frase(m)}` : 'Todavía no me contaste nada sobre vos.';
  }
  const fav = n.match(/cual es mi (.+?) favorit/)?.[1];
  const clave = fav ? `${fav} favorito` : PREGUNTAS.find(([r]) => r.test(n))?.[1];
  if (clave && (texto.includes('?') || /^(como|cual|donde|que|cuantos|cuando)\b/.test(n))) {
    return m[clave] ? `Me contaste que ${clave === 'nombre' ? 'te llamás' : `tu dato "${clave}" es`} ${m[clave]}.` : 'Todavía no me lo contaste.';
  }

  const nota = t.match(/^(?:record[aá]|acordate|recuerda)(?: de)?(?: que)? (.+)/)?.[1];
  let cambios = 0;
  // Se revisa cada parte de la frase, salvo las preguntas.
  for (const parte of t.split(/[,;.!]| y (?=me |no me |vivo|tengo|trabajo|estudio|mi )/)) {
    if (parte.includes('?') && !/me llamo|mi nombre/.test(parte)) continue;
    const limpia = parte.trim();
    for (const [regla, k] of DATOS) {
      let v = limpia.match(regla)?.[1]?.trim();
      if (!v) continue;
      if (k === 'nombre') v = v[0].toUpperCase() + v.slice(1);
      if (k.includes('gusta') && m[k] && !m[k].includes(v)) v = `${m[k]}, ${v}`;
      m[k] = v;
      cambios++;
      if (k.includes('gusta')) nuevos.push(`${k === 'no le gusta' ? 'no ' : ''}te gusta ${limpia.match(regla)![1].trim()}`);
    }
    const f = limpia.match(/\bmi (.+?) favorit[oa] es (.+)/);
    if (f) { m[`${norm(f[1])} favorito`] = f[2]; cambios++; }
  }
  if (nota && !cambios) { m[`nota ${Date.now()}`] = nota; cambios++; }
  if (!cambios) return null;
  await guardar(m);
  if (nota) return 'Listo, lo guardé en mi memoria.';
  if (texto.includes('?') && !/me llamo|mi nombre/.test(t)) return null;
  if (/me llamo|mi nombre|^(hola,? )?soy /.test(t)) {
    return `¡Mucho gusto, ${m.nombre}! ${nuevos.length ? `Anoto que ${nuevos.join(' y ')}.` : 'Yo soy Sumire.'}`;
  }
  return nuevos.length && t.length < 80 ? `Anotado: ${nuevos.join(' y ')}.` : null;
}

// Arma una oración natural con lo que sabe.
function frase(m: Memoria): string {
  const partes: string[] = [];
  const F: Record<string, string> = { nombre: 'te llamás', edad: 'tu edad es', 'vive en': 'vivís en', escucha: 'escuchás', 'le gusta': 'te gusta', 'no le gusta': 'no te gusta', 'cumpleaños': 'tu cumpleaños es el', 'estudia o trabaja': 'estudiás o trabajás en' };
  for (const [k, v] of Object.entries(m)) {
    partes.push(k.startsWith('nota') ? `me pediste recordar "${v}"` : F[k] ? `${F[k]} ${v}` : `tu ${k} es ${v}`);
  }
  const ultima = partes.pop();
  return `sé que ${partes.length ? `${partes.join(', que ')} y que ` : ''}${ultima}.`;
}

export async function recuerdos(): Promise<string> {
  const lista = Object.entries(await leerMemoria()).map(([k, v]) => (k.startsWith('nota') ? v : `${k}: ${v}`));
  return lista.length ? `\nDatos de la persona que te habla (son de ella, no tuyos): ${lista.slice(-20).join('; ')}.` : '';
}
