import { useEffect, useState } from 'react';
import { Alert, Platform, Switch } from 'react-native';
import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { useSession } from './api';
import { Body, Button, Card, ErrorText, Field, LoadState, Row, Screen, Title, useAction, useLoad } from './ui';

export function AuthScreen({ route }) {
  const { authenticate, publicRequest } = useSession();
  const [mode, setMode] = useState(route.params?.token ? 'reset-password' : 'login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [token, setToken] = useState(route.params?.token || '');
  const [message, setMessage] = useState(null);
  const action = useAction();
  useEffect(() => {
    if (route.params?.token) {
      setToken(route.params.token);
      setMode('reset-password');
    }
  }, [route.params?.token]);
  const reset = mode === 'reset-password';
  const register = mode === 'register';
  const forgot = mode === 'forgot-password';
  const heading = register ? 'Criar conta' : reset ? 'Redefinir senha' : forgot ? 'Recuperar senha' : 'Entrar';
  function switchMode(next) {
    setMode(next);
    setPassword('');
    setConfirmation('');
    setMessage(null);
  }
  return <Screen>
    <Title>AjudaBarber</Title><Body>{heading}</Body>
    {register && <><Field label="Nome" value={name} onChangeText={setName} autoCapitalize="words" />
      <Field label="Telefone" value={phone} onChangeText={setPhone} keyboardType="phone-pad" /></>}
    {!reset && <Field label="E-mail" value={email} onChangeText={setEmail} keyboardType="email-address" />}
    {reset && <Field label="Código recebido" value={token} onChangeText={setToken} />}
    {!forgot && <Field label="Senha" value={password} onChangeText={setPassword} secureTextEntry />}
    {(register || reset) && <Field label="Confirmar senha" value={confirmation} onChangeText={setConfirmation} secureTextEntry />}
    <ErrorText error={action.error} />{message && <Body>{message}</Body>}
    <Button title={heading} disabled={action.busy} onPress={() => action.run(async () => {
      if ((register || reset) && password !== confirmation) throw new Error('As senhas precisam coincidir.');
      if (forgot) {
        const result = await publicRequest('/auth/forgot-password', { method: 'POST', body: { email: email.trim() } });
        setMessage(result.message);
      } else if (reset) {
        await publicRequest('/auth/reset-password', { method: 'POST', body: { token: token.trim(), password } });
        switchMode('login');
        setMessage('Senha alterada. Entre com a nova senha.');
      } else await authenticate(mode, { email: email.trim(), password, ...(register ? { name, phone } : {}) });
    })} />
    <Row>{mode !== 'login' && <Button title="Voltar ao login" secondary onPress={() => switchMode('login')} />}
      {mode === 'login' && <>
        <Button title="Criar conta" secondary onPress={() => switchMode('register')} />
        <Button title="Esqueci a senha" secondary onPress={() => switchMode('forgot-password')} />
      </>}
      {forgot && <Button title="Já tenho o código" secondary onPress={() => switchMode('reset-password')} />}
    </Row>
  </Screen>;
}

const preferences = [
  ['transactionPush', 'Push de atualizações da agenda'],
  ['reminders24h', 'Lembrete com 24 horas'],
  ['reminders3h', 'Lembrete com 3 horas'],
  ['reminders1h', 'Lembrete com 1 hora'],
  ['returnOptIn', 'Lembrete para novo corte'],
];

export function ProfileScreen() {
  const { api, logout, clearSession, installationId, session } = useSession();
  const state = useLoad(() => Promise.all([api('/me'), api('/me/notification-preferences')]), []);
  const action = useAction();
  const [profile, setProfile] = useState(null);
  const [currentPassword, setCurrentPassword] = useState('');
  const [password, setPassword] = useState('');
  const [confirmation, setConfirmation] = useState('');
  const [interval, setIntervalValue] = useState(null);
  const loaded = state.data?.[0];
  const prefs = state.data?.[1];
  const user = profile || loaded;
  const admin = session.user.role === 'ADMIN';
  const savePreference = body => action.run(async () => {
    await api('/me/notification-preferences', { method: 'PATCH', body });
    await state.refresh();
  });
  async function enablePush() {
    if (Platform.OS === 'android') await Notifications.setNotificationChannelAsync('agenda', {
      name: 'Agenda', importance: Notifications.AndroidImportance.DEFAULT,
    });
    const current = await Notifications.getPermissionsAsync();
    const perm = current.granted || !current.canAskAgain ? current : await Notifications.requestPermissionsAsync();
    if (!perm.granted) throw new Error('Ative as notificações do AjudaBarber nos ajustes do aparelho se desejar receber push.');
    const projectId = Constants.easConfig?.projectId || Constants.expoConfig?.extra?.eas?.projectId;
    if (!projectId) throw new Error('O development build precisa estar vinculado a um projeto Expo EAS.');
    const token = (await Notifications.getExpoPushTokenAsync({ projectId })).data;
    await api('/me/push-devices', { method: 'POST', body: { token, installationId, platform: Platform.OS } });
    Alert.alert('Dispositivo cadastrado', 'Os avisos seguem as preferências abaixo.');
  }
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Perfil</Title><LoadState state={state} /><ErrorText error={action.error} />
    {user && <Card>
      {['name', 'email', 'phone'].map((key, i) => <Field key={key} label={['Nome', 'E-mail', 'Telefone'][i]}
        value={user[key]} onChangeText={value => setProfile({ ...user, [key]: value })} />)}
      <Button title="Salvar perfil" disabled={action.busy} onPress={() => action.run(async () => {
        await api('/me', { method: 'PATCH', body: { name: user.name, email: user.email.trim(), phone: user.phone } });
        setProfile(null);
        await state.refresh();
      })} />
    </Card>}
    {prefs && <Card>
      <Body>Os avisos da agenda também ficam na central do app.</Body>
      <Button title="Ativar push neste aparelho" disabled={action.busy} secondary onPress={() => action.run(enablePush)} />
      {preferences.filter(([key]) => !admin || key === 'transactionPush').map(([key, label]) => <Row key={key}>
        <Body>{label}</Body><Switch accessibilityLabel={label} value={prefs[key]} disabled={action.busy}
          onValueChange={value => savePreference({ [key]: value })} />
      </Row>)}
      {!admin && <>
        <Field label="Intervalo de corte em dias (vazio para automático)" value={interval ?? String(prefs.preferredReturnDays ?? '')}
          onChangeText={setIntervalValue} keyboardType="number-pad" />
        <Button title="Salvar intervalo" disabled={action.busy} secondary onPress={() =>
          savePreference({ preferredReturnDays: (interval ?? String(prefs.preferredReturnDays ?? '')).trim()
            ? Number(interval ?? prefs.preferredReturnDays) : null })} />
      </>}
    </Card>}
    <Card>
      <Field label="Senha atual" value={currentPassword} onChangeText={setCurrentPassword} secureTextEntry />
      <Field label="Nova senha" value={password} onChangeText={setPassword} secureTextEntry />
      <Field label="Confirmar nova senha" value={confirmation} onChangeText={setConfirmation} secureTextEntry />
      <Button title="Alterar senha" secondary disabled={action.busy} onPress={() => action.run(async () => {
        if (password !== confirmation) throw new Error('As senhas precisam coincidir.');
        await api('/me/change-password', { method: 'POST', body: { currentPassword, password } });
        await clearSession();
      })} />
      {!admin && <Button title="Solicitar exclusão de conta" secondary disabled={action.busy || !currentPassword}
        onPress={() => Alert.alert('Excluir sua conta?',
          'A conta será desativada agora. Cancele antes os horários que puder, com quatro horas de antecedência. Reservas restantes continuam válidas. Dados de contato são removidos após a retenção operacional.',
          [{ text: 'Voltar' }, { text: 'Excluir', style: 'destructive', onPress: () => action.run(async () => {
            await api('/me', { method: 'DELETE', body: { password: currentPassword, confirm: true } });
            await clearSession();
          }) }])} />}
    </Card>
    <Button title="Sair" secondary disabled={action.busy} onPress={() => action.run(logout)} />
  </Screen>;
}
