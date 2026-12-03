import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert } from 'react-native';
import { NavigationContainer, createNavigationContainerRef } from '@react-navigation/native';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import * as Notifications from 'expo-notifications';
import { SessionProvider, useSession } from './src/api';
import { AuthScreen, ProfileScreen } from './src/account';
import { AgendaScreen, AppointmentScreen, AppointmentSummary, BookingScreen, RequestScreen } from './src/booking';
import { CustomerScreen, CustomersScreen, ScheduleScreen, ServicesScreen } from './src/admin';
import { Body, Button, Card, ErrorText, LoadState, Row, Screen, Title, colors, dateTime, useAction, useLoad } from './src/ui';

const Stack = createNativeStackNavigator();
const nav = createNavigationContainerRef();
Notifications.setNotificationHandler({ handleNotification: async () => ({
  shouldShowBanner: true, shouldShowList: true, shouldPlaySound: false, shouldSetBadge: false,
}) });

const noticeLabels = {
  CONFIRMED: 'Horário confirmado', RESCHEDULED: 'Horário reagendado', CANCELLED: 'Horário cancelado',
  REQUESTED: 'Nova solicitação', APROVADO: 'Solicitação aprovada', RECUSADO: 'Solicitação recusada',
  EXPIRADO: 'Solicitação expirada', RETIRADO: 'Solicitação retirada', THIRD_NO_SHOW: 'Limite de faltas atingido',
  REMINDER_24: 'Lembrete de 24 horas', REMINDER_3: 'Lembrete de três horas', REMINDER_1: 'Lembrete de uma hora',
  RETURN: 'Já faz um tempo desde seu último corte registrado. Quer escolher um novo horário?',
};

function HomeScreen({ navigation }) {
  const { api, session } = useSession();
  const admin = session.user.role === 'ADMIN';
  const state = useLoad(() => admin ? api('/notifications').then(notices => ({ notices }))
    : Promise.all([api('/appointments?upcoming=true'), api('/booking-requests?pending=true'),
      api('/me/return-estimate'), api('/notifications')]).then(([appointments, requests, returns, notices]) =>
      ({ appointments, requests, returns, notices })), [admin], true);
  const unread = state.data?.notices?.filter(item => !item.readAt).length;
  const next = state.data?.appointments?.[0];
  const request = state.data?.requests?.[0];
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>{admin ? 'Barbearia' : 'AjudaBarber'}</Title>
    <Button title={admin ? 'Abrir agenda' : 'Agendar atendimento'} onPress={() => navigation.navigate(admin ? 'Agenda' : 'Booking')} />
    <Row>
      {!admin && <Button title="Ver agenda" secondary onPress={() => navigation.navigate('Agenda')} />}
      <Button title={admin ? 'Atendimentos' : 'Meus horários'} secondary onPress={() => navigation.navigate('History')} />
      <Button title={admin ? 'Solicitações' : 'Meus modelos'} secondary onPress={() => navigation.navigate(admin ? 'Requests' : 'Templates')} />
      <Button title={unread ? 'Avisos (' + unread + ')' : 'Avisos'} secondary onPress={() => navigation.navigate('Notices')} />
      <Button title="Perfil" secondary onPress={() => navigation.navigate('Profile')} />
    </Row>
    {admin && <Row>
      <Button title="Clientes" secondary onPress={() => navigation.navigate('Customers')} />
      <Button title="Serviços" secondary onPress={() => navigation.navigate('Services')} />
      <Button title="Funcionamento" secondary onPress={() => navigation.navigate('Schedule')} />
    </Row>}
    <LoadState state={state} />
    {state.data?.returns?.noShows >= 3 && <Card>
      <Body>Você possui {state.data.returns.noShows} registros de não comparecimento. Novos horários precisam da confirmação do barbeiro.</Body>
    </Card>}
    {next && <Card><Body>Próximo horário</Body><AppointmentSummary item={next} />
      <Button title="Ver detalhes" secondary onPress={() => navigation.navigate('Appointment', { id: next.id })} /></Card>}
    {request && <Card><Body>Solicitação aguardando aprovação · {dateTime(request.startAt)}</Body>
      <Button title="Ver solicitação" secondary onPress={() => navigation.navigate('Request', { id: request.id })} /></Card>}
    {state.data?.returns?.estimate && <Body>Retorno estimado para corte: {state.data.returns.estimate.nextDate.split('-').reverse().join('/')}</Body>}
  </Screen>;
}

function HistoryScreen({ navigation, route }) {
  const { api, session } = useSession();
  const requests = route.name === 'Requests';
  const admin = session.user.role === 'ADMIN';
  const [page, setPage] = useState(1);
  const [filter, setFilter] = useState(requests ? 'pending' : 'upcoming');
  const path = requests ? '/booking-requests' : '/appointments';
  const query = filter === 'all' ? '' : '&' + filter + '=true';
  const state = useLoad(() => api(path + '?page=' + page + query), [path, page, filter], true);
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>{requests ? 'Solicitações' : admin ? 'Atendimentos' : 'Meus horários'}</Title>
    <Row><Button title={requests ? 'Pendentes' : 'Próximos'} secondary={filter === 'all'}
      onPress={() => { setFilter(requests ? 'pending' : 'upcoming'); setPage(1); }} />
      <Button title="Todos" secondary={filter !== 'all'} onPress={() => { setFilter('all'); setPage(1); }} />
      {!requests && !admin && <Button title="Solicitações" secondary onPress={() => navigation.navigate('Requests')} />}</Row>
    <LoadState state={state} empty={state.data?.length === 0 && 'Nenhum registro para mostrar.'} />
    {state.data?.map(item => <Card key={item.id}>
      <AppointmentSummary item={item} />
      <Button title={requests ? 'Abrir solicitação' : 'Abrir horário'} secondary
        onPress={() => navigation.navigate(requests ? 'Request' : 'Appointment', { id: item.id })} />
    </Card>)}
    <Row>{page > 1 && <Button title="Página anterior" secondary onPress={() => setPage(page - 1)} />}
      {state.data?.length === 30 && <Button title="Próxima página" secondary onPress={() => setPage(page + 1)} />}</Row>
  </Screen>;
}

function TemplatesScreen({ navigation }) {
  const { api } = useSession();
  const [page, setPage] = useState(1);
  const state = useLoad(() => api('/templates?page=' + page), [page]);
  const action = useAction();
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Meus modelos</Title>
    <Button title="Novo modelo" onPress={() => navigation.navigate('Booking', { modelMode: true })} />
    <LoadState state={state} empty={state.data?.length === 0 && 'Você ainda não tem modelos.'} /><ErrorText error={action.error} />
    {state.data?.map(item => <Card key={item.id}>
      <Body>{item.name} · {item.composition.length} participante(s)</Body>
      <Row><Button title="Usar" onPress={() => navigation.navigate('Booking', { composition: item.composition })} />
        <Button title="Editar" secondary onPress={() => navigation.navigate('Booking', { template: item, modelMode: true })} />
        <Button title="Excluir" secondary disabled={action.busy} onPress={() => Alert.alert('Excluir modelo?', '',
          [{ text: 'Voltar' }, { text: 'Excluir', onPress: () => action.run(async () => {
            await api('/templates/' + item.id, { method: 'DELETE' });
            state.refresh();
          }) }])} /></Row>
    </Card>)}
    <Row>{page > 1 && <Button title="Página anterior" secondary onPress={() => setPage(page - 1)} />}
      {state.data?.length === 30 && <Button title="Próxima página" secondary onPress={() => setPage(page + 1)} />}</Row>
  </Screen>;
}

function NoticesScreen({ navigation, route }) {
  const { api } = useSession();
  const [page, setPage] = useState(1);
  const noticeId = route.params?.notificationId;
  const state = useLoad(() => noticeId ? Promise.all([api('/notifications?page=' + page), api('/notifications/' + noticeId)])
    .then(([list, target]) => [target, ...list.filter(item => item.id !== target.id)])
    : api('/notifications?page=' + page), [page, noticeId], true);
  const action = useAction();
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Avisos</Title><LoadState state={state} empty={state.data?.length === 0 && 'Nenhum aviso.'} />
    <ErrorText error={action.error} />
    {state.data?.some(item => !item.readAt) && <Button title="Marcar todos como lidos" secondary disabled={action.busy}
      onPress={() => action.run(async () => { await api('/notifications/read-all', { method: 'POST' }); await state.refresh(); })} />}
    {state.data?.map(item => <Card key={item.id}>
      <Body>{noticeLabels[item.kind] || item.kind}{item.readAt ? '' : ' · Novo'}</Body>
      <Body>{dateTime(item.scheduleAt)}{item.details?.oldStartAt ? ' · Vaga liberada em ' + dateTime(item.details.oldStartAt) : ''}</Body>
      <Button title={item.appointmentId || item.details?.requestId ? 'Ver detalhes' : item.kind === 'RETURN' ? 'Escolher horário' : 'Marcar como lido'}
        secondary disabled={action.busy} onPress={() => action.run(async () => {
          await api('/notifications/' + item.id + '/read', { method: 'POST' });
          if (item.appointmentId) navigation.navigate('Appointment', { id: item.appointmentId });
          else if (item.details?.requestId) navigation.navigate('Request', { id: item.details.requestId });
          else if (item.kind === 'RETURN') navigation.navigate('Booking');
          else await state.refresh();
        })} />
    </Card>)}
    <Row>{page > 1 && <Button title="Página anterior" secondary onPress={() => setPage(page - 1)} />}
      {state.data?.length >= 30 && <Button title="Próxima página" secondary onPress={() => setPage(page + 1)} />}</Row>
  </Screen>;
}

function Navigation() {
  const { ready, session } = useSession();
  const admin = session?.user.role === 'ADMIN';
  const handled = useRef(null);
  useEffect(() => {
    if (!session) return;
    function follow(response) {
      const notificationId = response?.notification.request.content.data?.notificationId;
      if (typeof notificationId === 'string' && nav.isReady() && handled.current !== notificationId) {
        handled.current = notificationId;
        nav.navigate('Notices', { notificationId });
        Notifications.clearLastNotificationResponseAsync().catch(() => {});
      }
    }
    const listener = Notifications.addNotificationResponseReceivedListener(follow);
    Notifications.getLastNotificationResponseAsync().then(follow).catch(() => {});
    return () => listener.remove();
  }, [session?.user.id]);
  if (!ready) return <ActivityIndicator style={{ flex: 1 }} color={colors.green} />;
  return <NavigationContainer ref={nav} linking={{ prefixes: ['ajudabarber://'], config: { screens: { Auth: 'reset' } } }}>
    <Stack.Navigator initialRouteName={session ? (admin ? 'Agenda' : 'Home') : 'Auth'} screenOptions={{ headerTintColor: colors.green }}>
      {!session ? <Stack.Screen name="Auth" component={AuthScreen} options={{ headerShown: false }} /> : <>
        {admin && <Stack.Screen name="Agenda" component={AgendaScreen} options={{
          title: 'Agenda', headerRight: () => <Button title="Menu" secondary onPress={() => nav.navigate('Home')} />,
        }} />}
        <Stack.Screen name="Home" component={HomeScreen} options={{ title: 'Início' }} />
        {!admin && <Stack.Screen name="Agenda" component={AgendaScreen} options={{ title: 'Agenda' }} />}
        <Stack.Screen name="Booking" component={BookingScreen} options={{ title: 'Reserva' }} />
        <Stack.Screen name="Appointment" component={AppointmentScreen} options={{ title: 'Atendimento' }} />
        <Stack.Screen name="History" component={HistoryScreen} options={{ title: 'Horários' }} />
        <Stack.Screen name="Requests" component={HistoryScreen} options={{ title: 'Solicitações' }} />
        <Stack.Screen name="Request" component={RequestScreen} options={{ title: 'Solicitação' }} />
        <Stack.Screen name="Notices" component={NoticesScreen} options={{ title: 'Avisos' }} />
        <Stack.Screen name="Profile" component={ProfileScreen} options={{ title: 'Perfil' }} />
        {admin ? <>
          <Stack.Screen name="Customers" component={CustomersScreen} options={{ title: 'Clientes' }} />
          <Stack.Screen name="Customer" component={CustomerScreen} options={{ title: 'Cliente' }} />
          <Stack.Screen name="Services" component={ServicesScreen} options={{ title: 'Serviços' }} />
          <Stack.Screen name="Schedule" component={ScheduleScreen} options={{ title: 'Funcionamento' }} />
        </> : <Stack.Screen name="Templates" component={TemplatesScreen} options={{ title: 'Modelos' }} />}
      </>}
    </Stack.Navigator>
  </NavigationContainer>;
}

export default function App() {
  return <SessionProvider><Navigation /></SessionProvider>;
}
