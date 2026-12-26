import { NativeModules, PermissionsAndroid } from 'react-native';
const S = NativeModules.Sumire;

export const permisoMicrofono = async () =>
  (await PermissionsAndroid.request(PermissionsAndroid.PERMISSIONS.RECORD_AUDIO)) === 'granted';
export const escuchar = (): Promise<string> => S.escuchar();
// Para usar tu voz entrenada en Colab, cambiá solo esta función.
export const hablar = (texto: string): Promise<boolean> => S.hablar(texto.replace(/\(.*?\)|[*#`•]/g, ''));
export const callar = () => S.callar();
