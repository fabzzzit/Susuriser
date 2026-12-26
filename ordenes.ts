import { NativeModules, PermissionsAndroid } from 'react-native';
import type { LlamaContext } from 'llama.rn';

const S = NativeModules.Sumire;
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '').trim();

// Cuántas letras hay que cambiar para pasar de una palabra a otra.
function distancia(a: string, b: string) {
  let fila = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const nueva = [i];
    for (let j = 1; j <= b.length; j++) nueva[j] = Math.min(fila[j] + 1, nueva[j - 1] + 1, fila[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    fila = nueva;
  }
  return fila[b.length];
}
const puntaje = (nombre: string, q: string) =>
  nombre === q ? 0 : nombre.startsWith(q) ? 1 : nombre.includes(q) ? 2 : 3 + Math.min(...nombre.split(' ').map(p => distancia(p, q)));

export async function chatWhatsApp(quien: string): Promise<string> {
  if ((await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.READ_CONTACTS)) !== 'granted') return 'Necesito permiso para ver tus contactos.';
  const q = norm(quien);
  const lista: [string, string][] = await S.contactos();
  const mejor = lista.map(([n, num]) => ({ n, num, p: puntaje(norm(n), q) })).sort((a, b) => a.p - b.p)[0];
  if (!q || !mejor || mejor.p > 5) return `No encontré a "${quien}" en tus contactos de WhatsApp.`;
  const ok = await S.intent('android.intent.action.VIEW', `whatsapp://send?phone=${mejor.num}`, {});
  return ok ? `Abriendo el chat de ${mejor.n}.` : 'No pude abrir WhatsApp.';
}

/** El modelo interpreta lo que pidió el usuario. Solo recibe mensajes del usuario. */
export async function interpretar(ctx: LlamaContext, pedido: string): Promise<{ a: string; x: string }> {
  const ej = [
    ['abrime el chat de jonas en whatsapp', '{"a":"chat","x":"jonas"}'],
    ['quiero ver videos en youtube', '{"a":"abrir","x":"youtube"}'],
    ['despertame a las 7 y media', '{"a":"alarma","x":"7:30"}'],
    ['hablemos por voz', '{"a":"llamada","x":""}'],
    ['me gusta abrir regalos', '{"a":"nada","x":""}'],
  ];
  const r = await ctx.completion({
    messages: [
      { role: 'system', content: 'Convierte el pedido del usuario en una acción del celular. Si no pide una acción, usa "nada".' },
      ...ej.flatMap(([u, j]) => [{ role: 'user', content: u }, { role: 'assistant', content: j }]),
      { role: 'user', content: pedido },
    ],
    jinja: true, enable_thinking: false, temperature: 0, n_predict: 40,
    grammar: 'root ::= "{\\"a\\":\\"" a "\\",\\"x\\":\\"" x "\\"}"\na ::= "chat" | "abrir" | "alarma" | "llamada" | "instalar" | "nada"\nx ::= [^"\\\\\\n]*',
  });
  try { return JSON.parse((r.content || r.text).trim()); } catch { return { a: 'nada', x: '' }; }
}
