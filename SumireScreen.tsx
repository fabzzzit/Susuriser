import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Alert, Animated, KeyboardAvoidingView, Modal, PanResponder, Pressable,
  ScrollView, StatusBar, StyleSheet, Switch, Text, TextInput,
  useColorScheme, useWindowDimensions, View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export type Modelo = 'Inteligencia' | 'Código' | 'Amigable' | 'Ligero / Router';
export type Mensaje = { rol: 'user' | 'sumire'; texto: string };
export type Chat = { id: string; titulo: string; mensajes: Mensaje[] };
export type Tema = 'auto' | 'noche' | 'dia' | 'amoled' | 'rosa' | 'oceano' | 'matcha';
export type Config = {
  creatividad: number; maxTokens: number; contexto: number; instrucciones: string;
  router: boolean; unModelo: boolean; bateria: boolean; historial: boolean; voz: boolean;
};

type Props = {
  onSend?: (historial: Mensaje[], modelo: Modelo | 'Automático', config: Config) => Promise<string>;
  onImport?: (modelo: Modelo) => Promise<string | null>;
  onRemove?: (modelo: Modelo) => void;
  onStop?: () => void;
  initialModels?: Partial<Record<Modelo, string>>;
  initialChats?: Chat[];
  onChatsChange?: (chats: Chat[]) => void;
  initialTheme?: Tema;
  onThemeChange?: (tema: Tema) => void;
  initialConfig?: Config;
  onConfigChange?: (config: Config) => void;
  importando?: Modelo | null;
  progresoImportacion?: number | null;
};

const FONT: string | undefined = undefined;

const TEMAS = {
  noche: { nombre: 'Violeta', bg: '#100e1c', panel: '#1b1930', card: '#2b2748', tx: '#f4f1fb', mut: '#a9a2c6', ac: '#cfc6ea', on: '#17122e' },
  dia: { nombre: 'Sakura día', bg: '#fbfaff', panel: '#f1eef9', card: '#e4dff3', tx: '#1b1930', mut: '#635d80', ac: '#2b2748', on: '#ffffff' },
  amoled: { nombre: 'AMOLED', bg: '#000000', panel: '#0d0c14', card: '#1a1827', tx: '#ffffff', mut: '#9994ac', ac: '#e9e4f7', on: '#000000' },
  rosa: { nombre: 'Sakura', bg: '#1c0f18', panel: '#2a1724', card: '#402337', tx: '#fff0f6', mut: '#c99db2', ac: '#ffc2d9', on: '#3a0d22' },
  oceano: { nombre: 'Océano', bg: '#0a1422', panel: '#101f33', card: '#1b3049', tx: '#eef6ff', mut: '#95adc7', ac: '#b5dcff', on: '#062033' },
  matcha: { nombre: 'Matcha', bg: '#f4f8ee', panel: '#e8f0dc', card: '#dbe8c8', tx: '#20301a', mut: '#56694a', ac: '#4a7a2c', on: '#ffffff' },
};

const MODELOS: [Modelo, string][] = [
  ['Inteligencia', 'Razonamiento principal'],
  ['Código', 'Programación y lógica'],
  ['Amigable', 'Charla y compañía'],
  ['Ligero / Router', 'Analiza y decide modelo y modo'],
];

const SUGERENCIAS = [
  ['✦', 'Explicame algo difícil', 'Paso a paso y simple'],
  ['⌘', 'Ayudame con código', 'Errores, ideas y lógica'],
  ['♡', 'Charlemos un rato', 'Contame cómo va todo'],
  ['◷', 'Organizá mi día', 'Tareas y prioridades'],
];

const CONFIG: Config = {
  creatividad: 0.7,
  maxTokens: 256,
  contexto: 2048,
  instrucciones: 'Sos Sumire, una asistente local. Respondé en español, claro y amable. Si no sabés algo, decilo.',
  router: true,
  unModelo: true,
  bateria: true,
  historial: true,
  voz: false,
};

const NUMEROS = [
  ['creatividad', 'Creatividad', 0, 1.5, 0.1],
  ['maxTokens', 'Largo máximo', 128, 1024, 128],
  ['contexto', 'Memoria de contexto', 1024, 2048, 1024],
] as const;

const OPCIONES = [
  ['router', 'Router automático'],
  ['unModelo', 'Un modelo cargado a la vez'],
  ['bateria', 'Ahorro de batería'],
  ['historial', 'Guardar historial'],
] as const;

export default function SumireScreen(p: Props) {
  const oscuro = useColorScheme() !== 'light';
  const [tema, setTema] = useState<Tema>(p.initialTheme ?? 'noche');
  const c = TEMAS[tema === 'auto' ? (oscuro ? 'noche' : 'dia') : tema];
  const s = useMemo(() => estilos(c), [c]);
  const ancho = Math.min(useWindowDimensions().width * 0.82, 320);

  const [chats, setChats] = useState<Chat[]>(p.initialChats ?? []);
  const [actual, setActual] = useState<string | null>(null);
  const [texto, setTexto] = useState('');
  const [busqueda, setBusqueda] = useState('');
  const [ocupada, setOcupada] = useState(false);
  const [modo, setModo] = useState<Modelo | 'Automático'>('Automático');
  const [abierto, setAbierto] = useState(false);
  const [pagina, setPagina] = useState<'modelos' | 'ajustes' | null>(null);
  const [modelos, setModelos] = useState(p.initialModels ?? {});
  const [config, setConfig] = useState<Config>(p.initialConfig ?? CONFIG);
  const lista = useRef<ScrollView>(null);
  const anim = useRef(new Animated.Value(0)).current;
  const mensajes = chats.find(x => x.id === actual)?.mensajes ?? [];

  useEffect(() => {
    Animated.timing(anim, { toValue: abierto ? 1 : 0, duration: 220, useNativeDriver: true }).start();
  }, [abierto, anim]);

  useEffect(() => {
    if (config.historial) p.onChatsChange?.(chats);
  }, [chats, config.historial]);

  const gesto = useRef(PanResponder.create({
    onMoveShouldSetPanResponderCapture: (_, g) => Math.abs(g.dx) > 25 && Math.abs(g.dx) > Math.abs(g.dy) * 2,
    onPanResponderRelease: (_, g) => { if (Math.abs(g.dx) > 60) setAbierto(g.dx > 0); },
  })).current;

  const cambiar = (parte: Partial<Config>) => {
    const nueva = { ...config, ...parte };
    setConfig(nueva);
    p.onConfigChange?.(nueva);
  };

  const agregar = (id: string, m: Mensaje) =>
    setChats(cs => cs.map(x => (x.id === id ? { ...x, mensajes: [...x.mensajes, m] } : x)));

  const enviar = async (entrada = texto) => {
    const t = entrada.trim();
    if (!t || ocupada) return;
    if (!p.onSend) return Alert.alert('Sumire', 'Falta conectar el motor de IA (onSend).');

    const id = actual ?? String(Date.now());
    const msg: Mensaje = { rol: 'user', texto: t };
    if (actual) agregar(id, msg);
    else {
      setChats(cs => [{ id, titulo: t.slice(0, 40), mensajes: [msg] }, ...cs]);
      setActual(id);
    }
    setTexto('');
    setOcupada(true);

    try {
      const r = await p.onSend([...mensajes, msg], modo, config);
      agregar(id, { rol: 'sumire', texto: r });
    } catch (e: any) {
      agregar(id, {
        rol: 'sumire',
        texto: e?.message ? `❌ ${e.message}` : '❌ No se pudo generar la respuesta.',
      });
    } finally {
      setOcupada(false);
    }
  };

  const importar = async (m: Modelo) => {
    if (modelos[m]) {
      p.onRemove?.(m);
      return setModelos(x => ({ ...x, [m]: undefined }));
    }
    if (!p.onImport) return Alert.alert('Sumire', 'Falta conectar el selector de archivos (onImport).');
    try {
      const nombre = await p.onImport(m);
      if (nombre) setModelos(x => ({ ...x, [m]: nombre }));
    } catch {
      Alert.alert('Sumire', 'No se pudo importar el modelo.');
    }
  };

  const boton = (icono: string, label: string, onPress: () => void) => (
    <Pressable style={s.icono} onPress={onPress} accessibilityLabel={label}>
      <Text style={s.iconoTx}>{icono}</Text>
    </Pressable>
  );

  const ir = (x: 'modelos' | 'ajustes') => { setAbierto(false); setPagina(x); };
  const nuevo = () => { setActual(null); setAbierto(false); };
  const hora = new Date().getHours();
  const saludo = hora >= 5 && hora < 13 ? 'Buen día' : hora >= 13 && hora < 20 ? 'Buenas tardes' : 'Buenas noches';

  return (
    <SafeAreaView style={s.root}>
      <StatusBar barStyle={c === TEMAS.dia || c === TEMAS.matcha ? 'dark-content' : 'light-content'} backgroundColor={c.bg} />
      <KeyboardAvoidingView style={s.flex} behavior="padding" {...gesto.panHandlers}>
        <View style={s.header}>
          {boton('☰', 'Chats', () => setAbierto(true))}
          <Text style={s.titulo}>Sumire</Text>
          {boton('✎', 'Chat nuevo', nuevo)}
        </View>

        <ScrollView
          ref={lista}
          contentContainerStyle={s.chat}
          keyboardShouldPersistTaps="handled"
          onContentSizeChange={() => lista.current?.scrollToEnd()}
        >
          {mensajes.length === 0 ? (
            <View style={s.inicio}>
              <Text style={s.saludo}>{saludo}</Text>
              <Text style={s.grande}>¿Qué hacemos hoy?</Text>
              {SUGERENCIAS.map(([i, t, d]) => (
                <Pressable key={t} style={s.item} onPress={() => enviar(t)}>
                  <Text style={s.simbolo}>{i}</Text>
                  <View style={s.flex}>
                    <Text style={s.tx}>{t}</Text>
                    <Text style={s.mut}>{d}</Text>
                  </View>
                </Pressable>
              ))}
            </View>
          ) : mensajes.map((m, i) => (
            <View key={i} style={[s.burbuja, m.rol === 'user' ? s.mia : s.suya]}>
              <Text style={s.tx} selectable>{m.texto}</Text>
            </View>
          ))}

          {ocupada && (
            <View style={s.pensandoRow}>
              <Text style={s.mut}>Sumire está pensando…</Text>
              {p.onStop && (
                <Pressable style={s.stopBtn} onPress={p.onStop}>
                  <Text style={[s.tx, s.on]}>■ Detener</Text>
                </Pressable>
              )}
            </View>
          )}
        </ScrollView>

        <View style={s.caja}>
          <TextInput
            style={s.input}
            value={texto}
            onChangeText={setTexto}
            multiline
            placeholder="Escribile a Sumire"
            placeholderTextColor={c.mut}
          />
          <View style={s.fila}>
            <ScrollView horizontal showsHorizontalScrollIndicator={false}>
              {(['Automático', 'Inteligencia', 'Código', 'Amigable'] as const).map(m => (
                <Pressable key={m} style={[s.chip, modo === m && s.chipOn]} onPress={() => setModo(m)}>
                  <Text style={[s.mut, modo === m && s.on]}>{m}</Text>
                </Pressable>
              ))}
            </ScrollView>
            <Pressable
              style={s.enviar}
              onPress={() => (ocupada ? p.onStop?.() : enviar())}
              accessibilityLabel={ocupada ? 'Detener' : 'Enviar'}
            >
              <Text style={[s.iconoTx, s.on]}>{ocupada ? '■' : '↑'}</Text>
            </Pressable>
          </View>
        </View>
      </KeyboardAvoidingView>

      {abierto && <Pressable style={s.velo} onPress={() => setAbierto(false)} />}
      <Animated.View
        {...gesto.panHandlers}
        style={[s.lado, {
          width: ancho,
          transform: [{ translateX: anim.interpolate({ inputRange: [0, 1], outputRange: [-ancho, 0] }) }],
        }]}
      >
        <Pressable style={s.btn} onPress={nuevo}>
          <Text style={[s.tx, s.on]}>✎ Chat nuevo</Text>
        </Pressable>
        <TextInput
          style={s.buscar}
          value={busqueda}
          onChangeText={setBusqueda}
          placeholder="Buscar chats"
          placeholderTextColor={c.mut}
        />
        <ScrollView style={s.flex}>
          {chats.length === 0 && <Text style={s.mut}>Todavía no hay chats.</Text>}
          {chats.filter(x => x.titulo.toLowerCase().includes(busqueda.toLowerCase())).map(x => (
            <Pressable
              key={x.id}
              style={s.link}
              onPress={() => { setActual(x.id); setAbierto(false); }}
              onLongPress={() => Alert.alert('Borrar chat', x.titulo, [
                { text: 'Cancelar' },
                { text: 'Borrar este', onPress: () => { setChats(cs => cs.filter(y => y.id !== x.id)); if (actual === x.id) setActual(null); } },
                { text: 'Borrar todos', style: 'destructive', onPress: () => { setChats([]); setActual(null); } },
              ])}
            >
              <Text style={s.tx} numberOfLines={1}>{x.titulo}</Text>
            </Pressable>
          ))}
        </ScrollView>
        <Pressable style={s.link} onPress={() => ir('modelos')}>
          <Text style={s.tx}>◈ Modelos</Text>
        </Pressable>
        <Pressable style={s.link} onPress={() => ir('ajustes')}>
          <Text style={s.tx}>⚙ Configuración</Text>
        </Pressable>
      </Animated.View>

      <Modal visible={pagina !== null} animationType="slide" onRequestClose={() => setPagina(null)}>
        <SafeAreaView style={s.root}>
          <View style={s.header}>
            {boton('←', 'Volver', () => setPagina(null))}
            <Text style={s.titulo}>{pagina === 'modelos' ? 'Modelos' : 'Configuración'}</Text>
            <View style={s.icono} />
          </View>
          <ScrollView contentContainerStyle={s.pag}>
            {pagina === 'modelos' ? MODELOS.map(([m, d]) => {
              const importandoEste = p.importando === m;
              const cargado = !!modelos[m];
              const bloqueado = !!p.importando;
              const porcentaje = p.progresoImportacion != null ? Math.round(p.progresoImportacion) : 0;
              return (
                <View key={m} style={s.item}>
                  <View style={s.flex}>
                    <Text style={s.tx}>{m}</Text>
                    <Text style={s.mut}>{d}</Text>
                    <Text style={s.mut} numberOfLines={1}>
                      {importandoEste
                        ? `⏳ Importando… ${porcentaje}%`
                        : (modelos[m] ?? 'Sin importar')}
                    </Text>
                  </View>
                  <Pressable
                    style={[s.btn, bloqueado && s.btnDis]}
                    onPress={() => importar(m)}
                    disabled={bloqueado}
                  >
                    <Text style={[s.tx, s.on]}>
                      {importandoEste ? '⏳' : (cargado ? 'Quitar' : '＋ Importar')}
                    </Text>
                  </Pressable>
                </View>
              );
            }) : (
              <>
                <Text style={s.mut}>Tema</Text>
                <View style={s.temas}>
                  {(['auto', 'noche', 'dia', 'amoled', 'rosa', 'oceano', 'matcha'] as Tema[]).map(k => {
                    const t = TEMAS[k === 'auto' ? (oscuro ? 'noche' : 'dia') : k];
                    return (
                      <Pressable
                        key={k}
                        style={[s.tema, { backgroundColor: t.bg }, tema === k && s.temaOn]}
                        onPress={() => { setTema(k); p.onThemeChange?.(k); }}
                      >
                        <View style={[s.muestra, { backgroundColor: t.card }]} />
                        <View style={[s.muestra, { backgroundColor: t.ac, alignSelf: 'flex-end' }]} />
                        <Text style={[s.temaTx, { color: t.tx }]}>{k === 'auto' ? 'Automático' : t.nombre}</Text>
                      </Pressable>
                    );
                  })}
                </View>

                {NUMEROS.map(([k, n, min, max, paso]) => {
                  const mover = (d: number) =>
                    cambiar({ [k]: Math.round(Math.min(max, Math.max(min, config[k] + d)) * 10) / 10 });
                  return (
                    <View key={k} style={s.item}>
                      <View style={s.flex}>
                        <Text style={s.tx}>{n}</Text>
                        <Text style={s.mut}>{config[k]}</Text>
                      </View>
                      {boton('−', `Bajar ${n}`, () => mover(-paso))}
                      {boton('＋', `Subir ${n}`, () => mover(paso))}
                    </View>
                  );
                })}

                {OPCIONES.map(([k, n]) => (
                  <View key={k} style={s.item}>
                    <Text style={[s.tx, s.flex]}>{n}</Text>
                    <Switch
                      value={config[k]}
                      onValueChange={v => cambiar({ [k]: v })}
                      trackColor={{ true: c.ac, false: c.card }}
                    />
                  </View>
                ))}

                <Text style={s.mut}>Instrucciones para Sumire</Text>
                <TextInput
                  style={s.buscar}
                  multiline
                  value={config.instrucciones}
                  onChangeText={v => cambiar({ instrucciones: v })}
                />
              </>
            )}
          </ScrollView>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
}

const estilos = (c: (typeof TEMAS)['noche']) => StyleSheet.create({
  root: { flex: 1, backgroundColor: c.bg },
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', padding: 12 },
  titulo: { flex: 1, textAlign: 'center', color: c.tx, fontSize: 18, fontWeight: '700', fontFamily: FONT },
  icono: { width: 40, height: 40, alignItems: 'center', justifyContent: 'center' },
  iconoTx: { color: c.tx, fontSize: 22 },
  tx: { color: c.tx, fontSize: 15, lineHeight: 21, fontFamily: FONT },
  mut: { color: c.mut, fontSize: 13, fontFamily: FONT },
  on: { color: c.on },
  chat: { flexGrow: 1, padding: 16, gap: 12 },
  inicio: { flex: 1, justifyContent: 'center', gap: 10 },
  saludo: { color: c.ac, fontSize: 17, fontWeight: '600', fontFamily: FONT },
  grande: { color: c.tx, fontSize: 30, fontWeight: '700', marginBottom: 10, fontFamily: FONT },
  item: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: c.panel, borderRadius: 22, padding: 14 },
  simbolo: { color: c.ac, fontSize: 22, width: 32, textAlign: 'center' },
  burbuja: { maxWidth: '85%', paddingHorizontal: 16, paddingVertical: 11, borderRadius: 20 },
  mia: { alignSelf: 'flex-end', backgroundColor: c.card, borderBottomRightRadius: 6 },
  suya: { alignSelf: 'flex-start', backgroundColor: c.panel, borderWidth: 1, borderColor: c.card, borderBottomLeftRadius: 6 },
  pensandoRow: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: 4 },
  stopBtn: { backgroundColor: c.ac, borderRadius: 16, paddingHorizontal: 12, paddingVertical: 6 },
  caja: { margin: 12, padding: 8, borderRadius: 28, backgroundColor: c.panel, borderWidth: 1, borderColor: c.card },
  input: { color: c.tx, fontSize: 15, maxHeight: 120, paddingHorizontal: 10, fontFamily: FONT },
  fila: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  chip: { paddingHorizontal: 12, paddingVertical: 7, borderRadius: 16, backgroundColor: c.card, marginRight: 6 },
  chipOn: { backgroundColor: c.ac },
  enviar: { width: 42, height: 42, borderRadius: 21, backgroundColor: c.ac, alignItems: 'center', justifyContent: 'center' },
  velo: { ...StyleSheet.absoluteFillObject, backgroundColor: '#0008' },
  lado: { position: 'absolute', top: 0, bottom: 0, left: 0, backgroundColor: c.panel, padding: 12, paddingTop: 48, gap: 8 },
  btn: { backgroundColor: c.ac, borderRadius: 22, paddingHorizontal: 16, paddingVertical: 10 },
  btnDis: { opacity: 0.5 },
  buscar: { backgroundColor: c.card, color: c.tx, borderRadius: 16, paddingHorizontal: 14, paddingVertical: 10, fontFamily: FONT },
  link: { padding: 12, borderRadius: 14 },
  pag: { padding: 16, gap: 10 },
  temas: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 },
  tema: { width: '31%', height: 100, borderRadius: 18, borderWidth: 2, borderColor: c.card, padding: 8, gap: 6 },
  temaOn: { borderColor: c.ac, borderWidth: 3 },
  muestra: { width: '65%', height: 9, borderRadius: 9 },
  temaTx: { marginTop: 'auto', fontSize: 11, fontWeight: '700', textAlign: 'center', fontFamily: FONT },
});
