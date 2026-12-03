import { useState } from 'react';
import { Alert, Switch } from 'react-native';
import { useSession } from './api';
import { AppointmentSummary } from './booking';
import { Body, Button, Card, ErrorText, Field, LoadState, Row, Screen, Title, money, useAction, useLoad } from './ui';

const emptyService = { name: '', description: '', category: '', durationMinutes: '', priceCents: '', isHaircut: false, active: true };

export function ServicesScreen() {
  const { api } = useSession();
  const state = useLoad(() => api('/services?all=true'), []);
  const [form, setForm] = useState(emptyService);
  const action = useAction();
  const field = (key, label, numeric = false) => <Field label={label} value={String(form[key] ?? '')}
    keyboardType={numeric ? 'number-pad' : 'default'} onChangeText={value => setForm({ ...form, [key]: value })} />;
  function save() {
    action.run(async () => {
      const { id, ...body } = form;
      if (!/^\d+$/.test(String(body.priceCents)) || !/^\d+$/.test(String(body.durationMinutes))) {
        throw new Error('Use números inteiros para valor em centavos e duração em minutos.');
      }
      await api('/admin/services' + (id ? '/' + id : ''), { method: id ? 'PATCH' : 'POST',
        body: { ...body, durationMinutes: Number(body.durationMinutes), priceCents: Number(body.priceCents) } });
      setForm(emptyService);
      await state.refresh();
    });
  }
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Serviços</Title><LoadState state={state} />
    {state.data?.map(item => <Card key={item.id}>
      <Body>{item.name} · {item.durationMinutes} min · {money(item.priceCents)} · {item.active ? 'Ativo' : 'Inativo'}</Body>
      <Button title={'Editar ' + item.name} secondary onPress={() => setForm(item)} />
    </Card>)}
    <Card><Body>{form.id ? 'Editar serviço' : 'Novo serviço'}</Body>
      {field('name', 'Nome')}{field('description', 'Descrição')}{field('category', 'Categoria')}
      {field('durationMinutes', 'Duração em minutos', true)}{field('priceCents', 'Valor em centavos', true)}
      <Row><Body>Conta como corte</Body><Switch accessibilityLabel="Conta como corte" value={form.isHaircut}
        onValueChange={isHaircut => setForm({ ...form, isHaircut })} /></Row>
      <Row><Body>Disponível para novos horários</Body><Switch accessibilityLabel="Serviço ativo" value={form.active}
        onValueChange={active => setForm({ ...form, active })} /></Row>
      <ErrorText error={action.error} /><Row><Button title="Salvar serviço" disabled={action.busy} onPress={save} />
        {form.id && <Button title="Novo serviço" secondary onPress={() => setForm(emptyService)} />}</Row>
    </Card>
  </Screen>;
}

const weekdays = ['Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado', 'Domingo'];
const formatWindows = windows => windows.map(interval => interval.join('-')).join(', ');
const parseWindows = value => value.trim() ? value.split(',').map(item => item.trim().split('-').map(time => time.trim())) : [];

function ScheduleForm({ settings, onSave, disabled }) {
  const [weekly, setWeekly] = useState(settings.weekly.map(formatWindows));
  const [slots, setSlots] = useState(String(settings.slotMinutes));
  const [horizon, setHorizon] = useState(String(settings.bookingHorizonDays));
  return <Card>
    <Body>Informe as janelas como 09:00-12:00, 13:00-19:00. Deixe em branco nos dias fechados.</Body>
    {weekdays.map((label, i) => <Field key={label} label={label} value={weekly[i]}
      onChangeText={value => setWeekly(weekly.map((item, index) => i === index ? value : item))} />)}
    <Field label="Granularidade em minutos" value={slots} onChangeText={setSlots} keyboardType="number-pad" />
    <Field label="Horizonte em dias" value={horizon} onChangeText={setHorizon} keyboardType="number-pad" />
    <Button title="Salvar funcionamento" disabled={disabled}
      onPress={() => onSave({ weekly: weekly.map(parseWindows), slotMinutes: Number(slots), bookingHorizonDays: Number(horizon) })} />
  </Card>;
}

export function ScheduleScreen() {
  const { api } = useSession();
  const path = '/admin/agenda/';
  const state = useLoad(() => Promise.all([api(path + 'settings'), api(path + 'exceptions')]), []);
  const action = useAction();
  const [date, setDate] = useState('');
  const [intervals, setIntervals] = useState('');
  const mutate = (route, method, body) => action.run(async () => {
    await api(path + route, { method, body });
    await state.refresh();
  });
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Funcionamento</Title><LoadState state={state} /><ErrorText error={action.error} />
    {state.data && <ScheduleForm settings={state.data[0]} disabled={action.busy}
      onSave={body => mutate('settings', 'PATCH', body)} />}
    <Card>
      <Body>Exceções substituem as janelas do dia. Deixe as janelas vazias para fechar o dia.</Body>
      <Field label="Data da exceção (AAAA-MM-DD)" value={date} onChangeText={setDate} />
      <Field label="Janelas da exceção" value={intervals} onChangeText={setIntervals} />
      <Button title="Salvar exceção" disabled={action.busy}
        onPress={() => mutate('exceptions', 'POST', { date, windows: parseWindows(intervals) })} />
    </Card>
    {state.data?.[1].map(item => <Card key={item.date}>
      <Body>{item.date} · {formatWindows(item.windows) || 'Fechado'}</Body>
      <Row><Button title="Editar exceção" secondary onPress={() => { setDate(item.date); setIntervals(formatWindows(item.windows)); }} />
        <Button title="Remover exceção" secondary disabled={action.busy} onPress={() => Alert.alert('Remover exceção?',
          'O dia voltará ao funcionamento semanal.', [{ text: 'Voltar' }, { text: 'Remover', onPress: () => mutate('exceptions/' + item.date, 'DELETE') }])} /></Row>
    </Card>)}
  </Screen>;
}

export function CustomersScreen({ navigation }) {
  const { api } = useSession();
  const [typed, setTyped] = useState('');
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const state = useLoad(() => api('/admin/customers?search=' + encodeURIComponent(search) + '&page=' + page), [search, page]);
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Clientes</Title>
    <Field label="Buscar por nome" value={typed} onChangeText={setTyped} onSubmitEditing={() => { setSearch(typed); setPage(1); }} />
    <Button title="Buscar" onPress={() => { setSearch(typed); setPage(1); }} />
    <LoadState state={state} empty={state.data?.length === 0 && 'Nenhum cliente encontrado.'} />
    {state.data?.map(item => <Card key={item.id}>
      <Body>{item.name}{item.active ? '' : ' · Conta desativada'}</Body>
      <Body>{item._count.reservations} faltas{item._count.reservations >= 3 ? ' · Exige autorização' : ''}</Body>
      <Button title="Abrir cliente" onPress={() => navigation.navigate('Customer', { id: item.id })} secondary />
    </Card>)}
    <Row>{page > 1 && <Button title="Página anterior" secondary onPress={() => setPage(page - 1)} />}
      {state.data?.length === 30 && <Button title="Próxima página" secondary onPress={() => setPage(page + 1)} />}</Row>
  </Screen>;
}

export function CustomerScreen({ route, navigation }) {
  const { api } = useSession();
  const id = route.params.id;
  const state = useLoad(() => Promise.all([api('/admin/customers/' + id), api('/appointments?ownerId=' + id)]), [id]);
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Cliente</Title><LoadState state={state} />
    {state.data && <>
      <Card><Body>{state.data[0].name} · {state.data[0].phone}</Body>
        <Body>{state.data[0]._count.reservations} faltas</Body>
        {state.data[0].active && <Button title="Criar horário" onPress={() => navigation.navigate('Booking', { ownerId: id })} />}
      </Card>
      {state.data[1].map(item => <Card key={item.id}><AppointmentSummary item={item} />
        <Button title="Abrir horário" secondary onPress={() => navigation.navigate('Appointment', { id: item.id })} /></Card>)}
    </>}
  </Screen>;
}
