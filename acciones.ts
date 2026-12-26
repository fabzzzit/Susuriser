import { Linking } from 'react-native';

const SITIOS: Record<string, string> = {
  youtube: 'https://www.youtube.com', chrome: 'https://www.google.com', google: 'https://www.google.com',
  whatsapp: 'whatsapp://send', instagram: 'https://www.instagram.com', tiktok: 'https://www.tiktok.com',
  spotify: 'https://open.spotify.com', facebook: 'https://www.facebook.com', gmail: 'https://mail.google.com',
  maps: 'geo:0,0?q=', mapas: 'geo:0,0?q=',
};

/** "abrí youtube", "buscá cerati en chrome". Devuelve null si el mensaje no es una orden. */
export async function accion(texto: string): Promise<string | null> {
  const t = texto.trim().replace(/[.!?]+$/, '');
  const b = t.match(/^(?:busc[aá](?:me)?)\s+(.+?)\s+en\s+(chrome|google|el navegador|youtube)$/i);
  const a = t.match(/^(?:abr[ií](?:r|me)?|abre)\s+(?:la app de |el |la )?(\w+)$/i);
  let url: string;
  let aviso: string;
  if (b) {
    const q = encodeURIComponent(b[1]);
    url = /youtube/i.test(b[2]) ? `https://www.youtube.com/results?search_query=${q}` : `https://www.google.com/search?q=${q}`;
    aviso = `Busco "${b[1]}".`;
  } else if (a) {
    const app = a[1].toLowerCase();
    if (!SITIOS[app]) return `Todavía no sé abrir ${a[1]}. Puedo abrir: ${Object.keys(SITIOS).join(', ')}.`;
    url = SITIOS[app];
    aviso = `Abriendo ${a[1]}.`;
  } else return null;
  try {
    await Linking.openURL(url);
    return aviso;
  } catch {
    return 'No pude abrirlo. Puede que la app no esté instalada.';
  }
}
