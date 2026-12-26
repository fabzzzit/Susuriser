import AsyncStorage from '@react-native-async-storage/async-storage';
import { leerMemoria } from './memoria';

const json = async (url: string) => (await fetch(url)).json();

/** Baja el clima una vez por día y lo guarda. */
export async function actualizarClima(): Promise<any> {
  const guardado = JSON.parse((await AsyncStorage.getItem('clima')) ?? 'null');
  const ciudad: string | undefined = (await leerMemoria())['vive en'];
  if (guardado?.dia === new Date().toDateString() && guardado.pedido === (ciudad ?? '')) return guardado;
  try {
    // La ciudad que contaste; si no hay, la aproximada según tu conexión.
    const l = ciudad
      ? (await json(`https://geocoding-api.open-meteo.com/v1/search?count=1&language=es&name=${encodeURIComponent(ciudad)}`)).results[0]
      : await json('https://ipwho.is/');
    const d = (await json(`https://api.open-meteo.com/v1/forecast?latitude=${l.latitude}&longitude=${l.longitude}&timezone=auto&forecast_days=1&daily=temperature_2m_max,temperature_2m_min,precipitation_probability_max`)).daily;
    const nuevo = { dia: new Date().toDateString(), pedido: ciudad ?? '', texto: `Hoy en ${l.name ?? l.city}: entre ${Math.round(d.temperature_2m_min[0])} y ${Math.round(d.temperature_2m_max[0])} °C, ${d.precipitation_probability_max[0]}% de probabilidad de lluvia.` };
    await AsyncStorage.setItem('clima', JSON.stringify(nuevo));
    return nuevo;
  } catch {
    return guardado?.dia === new Date().toDateString() ? guardado : null;
  }
}

export async function clima(texto: string): Promise<string | null> {
  if (!/\bclima\b|va a llover|temperatura (hay|hace)|qu[eé] tiempo hace/i.test(texto)) return null;
  return (await actualizarClima())?.texto ?? 'No pude bajar el clima. Revisá tu conexión.';
}
