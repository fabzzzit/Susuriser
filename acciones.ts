import { NativeModules } from 'react-native';
const S = NativeModules.Sumire;
const norm = (t: string) => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
const ir = async (accion: string, data: string | null, extras: object, ok: string) =>
  (await S.intent(accion, data, extras)) ? ok : 'Tu celu no me dejó hacer eso.';
const ver = (url: string, ok: string) => ir('android.intent.action.VIEW', url, {}, ok);
const hora = (h: string, parte?: string) => (/tarde|noche/.test(parte ?? '') && +h < 12 ? +h + 12 : +h);

/** Solo actúa con órdenes del usuario. Lo que escribe el modelo nunca se ejecuta. */
export async function accion(texto: string): Promise<string | null> {
  const t = texto.trim().replace(/[.!?]+$/, '');
  const n = norm(t).replace(/^(sumire,? |che,? |porfa,? |por favor,? )+/, '');
  let m: RegExpMatchArray | null;

  if ((m = n.match(/^(?:pone|pon|crea|activa)(?:me)? (?:una )?alarma (?:a las |para las )?(\d{1,2})(?::(\d\d))?(.*)$/))) {
    const h = hora(m[1], m[3]);
    return ir('android.intent.action.SET_ALARM', null, { 'android.intent.extra.alarm.HOUR': h, 'android.intent.extra.alarm.MINUTES': +(m[2] ?? 0), 'android.intent.extra.alarm.SKIP_UI': true }, `Alarma a las ${h}:${m[2] ?? '00'}.`);
  }
  if ((m = n.match(/^(?:pone|pon|crea)(?:me)? (?:un )?(?:temporizador|timer) (?:de )?(\d+) (segundo|minuto|hora)/))) {
    const seg = +m[1] * (m[2] === 'hora' ? 3600 : m[2] === 'minuto' ? 60 : 1);
    return ir('android.intent.action.SET_TIMER', null, { 'android.intent.extra.alarm.LENGTH': seg, 'android.intent.extra.alarm.SKIP_UI': true }, 'Temporizador en marcha.');
  }
  if ((m = n.match(/^(?:agenda|agendame|anota en el calendario|pone en el calendario) (.+?)(?: (hoy|manana))?(?: a las (\d{1,2})(?::(\d\d))?( de la (?:tarde|noche|manana))?)?$/))) {
    const d = new Date();
    if (m[2] === 'manana') d.setDate(d.getDate() + 1);
    d.setHours(m[3] ? hora(m[3], m[5]) : 9, +(m[4] ?? 0), 0, 0);
    return ir('android.intent.action.INSERT', 'content://com.android.calendar/events', { title: m[1], beginTime: d.getTime(), endTime: d.getTime() + 3600000 }, 'Revisalo y tocá guardar.');
  }
  if ((m = t.match(/^(?:mand[aá]|envi[aá])(?:le)? (?:un )?(mensaje|whatsapp|wpp|sms|mail|correo)(?: a (\S+?))?(?: (?:diciendo|que diga|que)|:) (.+)$/i))) {
    const [, tipo, para, msg] = m;
    const q = encodeURIComponent(msg);
    if (/mail|correo/i.test(tipo)) return ir('android.intent.action.SENDTO', `mailto:${para ?? ''}?body=${q}`, {}, 'Revisá el mail y envialo.');
    const num = para?.replace(/\D/g, '') ?? '';
    if (/sms/i.test(tipo)) return ir('android.intent.action.SENDTO', `smsto:${num}`, { sms_body: msg }, 'Revisá el SMS y envialo.');
    return ver(`https://wa.me/${num}?text=${q}`, 'Elegí el chat y envialo.');
  }
  if ((m = n.match(/^(?:llama|marca)(?: al)? ([+\d][\d ]{4,})$/))) return ir('android.intent.action.DIAL', `tel:${m[1].replace(/ /g, '')}`, {}, 'Te dejé el número marcado.');
  if ((m = n.match(/^(prende|apaga|encende)(?:me)? la linterna$/))) return (await S.linterna(m[1] !== 'apaga')) ? 'Listo.' : 'No pude usar la linterna.';
  if ((m = n.match(/^(subi|baja)(?:le)? (?:el )?volumen$/))) { await S.volumen(m[1] === 'subi'); return 'Listo.'; }
  if ((m = n.match(/^(?:pone|activa|saca|quita|desactiva|apaga|prende)(?:me)? (?:el )?(wifi|modo avion|bluetooth|no molestar|ubicacion|datos)$/))) {
    const P: Record<string, string> = { wifi: 'android.settings.panel.action.WIFI', 'modo avion': 'android.settings.AIRPLANE_MODE_SETTINGS', bluetooth: 'android.settings.BLUETOOTH_SETTINGS', 'no molestar': 'android.settings.ZEN_MODE_SETTINGS', ubicacion: 'android.settings.LOCATION_SOURCE_SETTINGS', datos: 'android.settings.panel.action.INTERNET_CONNECTIVITY' };
    return ir(P[m[1]], null, {}, 'Android no me deja cambiarlo sola: te abrí el panel.');
  }
  if ((m = n.match(/^(?:instala|descarga)(?:me)? (.+?)(?: (?:en|desde) (?:la )?play ?store)?$/))) return ver(`market://search?q=${encodeURIComponent(m[1])}`, 'Te abrí Play Store: tocá Instalar.');
  if (/^(lee|revisa|mira) (mi |el )?(gmail|correo|mail)/.test(n)) {
    return (await S.abrir('com.google.android.gm')) ? 'Todavía no puedo leer tus correos; te abrí Gmail.' : 'No encontré Gmail.';
  }
  if ((m = t.match(/^busc[aá](?:me)? (.+?) en (chrome|google|youtube|play ?store|maps)$/i))) {
    const q = encodeURIComponent(m[1]);
    const d = m[2].toLowerCase();
    const url = d === 'youtube' ? `https://www.youtube.com/results?search_query=${q}` : d.startsWith('play') ? `market://search?q=${q}` : d === 'maps' ? `geo:0,0?q=${q}` : `https://www.google.com/search?q=${q}`;
    return ver(url, `Busco "${m[1]}".`);
  }
  if ((m = n.match(/^(?:abri|abre|abrir|abrime)(?: la app(?: de)?| el| la)? (.+)$/))) {
    const q = m[1];
    const apps: [string, string][] = await S.apps();
    const app = apps.find(a => norm(a[0]) === q) ?? apps.find(a => norm(a[0]).startsWith(q)) ?? apps.find(a => norm(a[0]).includes(q));
    if (!app) return `No encontré una app llamada "${q}".`;
    return (await S.abrir(app[1])) ? `Abriendo ${app[0]}.` : 'No pude abrirla.';
  }
  return null;
}
