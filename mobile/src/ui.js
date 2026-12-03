import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, AppState, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';

export const colors = { ink: '#212925', paper: '#F6F4EE', green: '#174839', line: '#D4DAD3', white: '#FFFFFF', danger: '#851F25' };
export const shortTime = iso => new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
}).format(new Date(iso));
export const dateTime = iso => new Intl.DateTimeFormat('pt-BR', {
  timeZone: 'America/Sao_Paulo', dateStyle: 'short', timeStyle: 'short',
}).format(new Date(iso));
export const money = cents => new Intl.NumberFormat('pt-BR', { style: 'currency', currency: 'BRL' }).format(cents / 100);
export const today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'America/Sao_Paulo' }).format(new Date());
export function moveDay(day, offset) {
  const date = new Date(day + 'T12:00:00Z');
  if (!Number.isFinite(+date)) return today();
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
export const labels = { AGENDADO: 'Agendado', FINALIZADO: 'Finalizado', NAO_COMPARECEU: 'Não compareceu',
  CANCELADO: 'Cancelado', OCUPADO: 'Ocupado', PENDENTE: 'Aguardando autorização', APROVADO: 'Aprovado',
  RECUSADO: 'Recusado', EXPIRADO: 'Expirado', RETIRADO: 'Retirado' };

export function Button({ title, onPress, secondary = false, disabled = false }) {
  return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
    style={({ pressed }) => [styles.button, secondary && styles.secondary, (pressed || disabled) && { opacity: 0.65 }]}>
    <Text style={[styles.buttonText, secondary && { color: colors.green }]}>{title}</Text>
  </Pressable>;
}
export function Field({ label, flexible = false, ...props }) {
  return <View style={flexible && { flex: 1 }}>
    <Text style={styles.label}>{label}</Text>
    <TextInput style={styles.input} accessibilityLabel={label} placeholderTextColor="#5E6962"
      autoCapitalize="none" {...props} />
  </View>;
}
export function Screen({ children, refresh, busy = false }) {
  return <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled"
    refreshControl={refresh ? <RefreshControl refreshing={busy} onRefresh={refresh} /> : undefined}>{children}</ScrollView>;
}
export const Title = ({ children }) => <Text accessibilityRole="header" style={styles.title}>{children}</Text>;
export const Body = ({ children }) => <Text style={styles.body}>{children}</Text>;
export const ErrorText = ({ error }) => error ? <Text accessibilityRole="alert" style={styles.error}>{error.message || error}</Text> : null;
export const Card = ({ children }) => <View style={styles.card}>{children}</View>;
export const Row = ({ children }) => <View style={styles.row}>{children}</View>;

export function useLoad(load, dependencies, poll = false) {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(true);
  const active = useRef(false);
  const generation = useRef(0);
  const refresh = useCallback(async () => {
    const run = ++generation.current;
    setBusy(true);
    try {
      const result = await load();
      if (active.current && generation.current === run) {
        setData(result);
        setError(null);
      }
      return result;
    } catch (failure) {
      if (active.current && generation.current === run) setError(failure);
    } finally {
      if (active.current && generation.current === run) setBusy(false);
    }
  }, dependencies);

  useFocusEffect(useCallback(() => {
    active.current = true;
    refresh();
    const interval = poll ? setInterval(() => { if (AppState.currentState === 'active') refresh(); }, 30000) : null;
    const appState = poll ? AppState.addEventListener('change', state => { if (state === 'active') refresh(); }) : null;
    return () => {
      active.current = false;
      generation.current += 1;
      if (interval) clearInterval(interval);
      appState?.remove();
    };
  }, [refresh, poll]));
  return { data, error, busy, refresh };
}

export function useAction() {
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  async function run(action) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError(null);
    try { return await action(); }
    catch (error) { setError(error); }
    finally { pending.current = false; setBusy(false); }
  }
  return { error, busy, run };
}

export function LoadState({ state, empty }) {
  if (state.error) return <><ErrorText error={state.error} /><Button title="Tentar novamente" onPress={state.refresh} secondary /></>;
  if (!state.data && state.busy) return <ActivityIndicator accessibilityLabel="Carregando" color={colors.green} />;
  if (empty) return <Body>{empty}</Body>;
  return null;
}

const styles = StyleSheet.create({
  screen: { backgroundColor: colors.paper, flex: 1 },
  content: { padding: 18, gap: 13, paddingBottom: 42 },
  card: { backgroundColor: colors.white, borderRadius: 12, padding: 14, gap: 9, borderWidth: 1, borderColor: colors.line },
  row: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, alignItems: 'center' },
  button: { backgroundColor: colors.green, borderRadius: 8, minHeight: 44, paddingHorizontal: 13, paddingVertical: 9, justifyContent: 'center' },
  secondary: { backgroundColor: '#E2EAE1', borderWidth: 1, borderColor: colors.line },
  buttonText: { color: colors.white, fontSize: 15, fontWeight: '700', textAlign: 'center' },
  input: { backgroundColor: colors.white, borderColor: colors.line, borderWidth: 1, borderRadius: 8, color: colors.ink, minHeight: 46, padding: 10, fontSize: 16 },
  label: { color: colors.ink, fontWeight: '600', marginBottom: 4 },
  title: { color: colors.ink, fontSize: 27, fontWeight: '800' },
  body: { color: colors.ink, fontSize: 15, lineHeight: 21 },
  error: { color: colors.danger, fontSize: 15 },
});
