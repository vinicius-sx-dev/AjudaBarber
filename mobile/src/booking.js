import { useEffect, useRef, useState } from 'react';
import { Alert, Switch } from 'react-native';
import { randomUUID } from 'expo-crypto';
import { useSession } from './api';
import { Board, DayPicker } from './board';
import { Body, Button, Card, ErrorText, Field, LoadState, Row, Screen, Title, dateTime, labels, money, today, useAction, useLoad } from './ui';

const blankPerson = () => ({ isOwner: false, serviceIds: [] });
const firstComposition = [{ ...blankPerson(), isOwner: true }];

export function useMutationKey() {
  const previous = useRef(null);
  return (path, body) => {
    const fingerprint = JSON.stringify({ path, body });
    if (previous.current?.fingerprint !== fingerprint) previous.current = { fingerprint, key: randomUUID() };
    return previous.current.key;
  };
}

export function Composition({ people, setPeople, services }) {
  function patch(index, update) {
    setPeople(people.map((person, i) => i === index ? { ...person, ...update }
      : update.isOwner ? { ...person, isOwner: false } : person));
  }
  return <>
    {people.map((person, index) => <Card key={index}>
      <Row>
        <Body>{index + 1}. {person.isOwner ? 'Titular' : 'Acompanhante'}</Body>
        <Switch accessibilityLabel={'Participante ' + (index + 1) + ' é o titular'} value={person.isOwner}
          onValueChange={isOwner => patch(index, { isOwner })} />
      </Row>
      {!person.isOwner && <Field label="Apelido opcional" value={person.displayName || ''}
        onChangeText={value => patch(index, { displayName: value || undefined })} maxLength={100} />}
      <Body>Adicionar serviços na ordem de atendimento</Body>
      <Row>{services.map(service => <Button key={service.id} secondary
        title={service.name + ' · ' + service.durationMinutes + ' min · ' + money(service.priceCents)} disabled={person.serviceIds.length >= 10}
        onPress={() => patch(index, { serviceIds: [...person.serviceIds, service.id] })} />)}</Row>
      {person.serviceIds.map((id, position) => <Row key={position}>
        <Body>{position + 1}. {services.find(item => item.id === id)?.name || 'Serviço indisponível'}</Body>
        <Button title="Remover serviço" secondary onPress={() => patch(index, {
          serviceIds: person.serviceIds.filter((_, i) => i !== position),
        })} />
      </Row>)}
      {people.length > 1 && <Button title="Remover participante" secondary onPress={() => setPeople(people.filter((_, i) => i !== index))} />}
    </Card>)}
    {people.length < 6 && <Button title="Adicionar participante" secondary onPress={() => setPeople([...people, blankPerson()])} />}
  </>;
}

export function BookingScreen({ navigation, route }) {
  const { api, session } = useSession();
  const editing = route.params?.appointment;
  const template = route.params?.template;
  const modelMode = route.params?.modelMode;
  const isAdmin = session.user.role === 'ADMIN';
  const [people, setPeople] = useState(route.params?.composition || template?.composition || firstComposition);
  const [modelName, setModelName] = useState(template?.name || '');
  const [date, setDate] = useState(route.params?.date || today());
  const [ownerId, setOwnerId] = useState(route.params?.ownerId);
  const [selected, setSelected] = useState(null);
  const [approved, setApproved] = useState(false);
  const keyFor = useMutationKey();
  const action = useAction();
  const services = useLoad(() => editing ? Promise.resolve([]) : api('/services'), [editing]);
  const customers = useLoad(() => isAdmin ? api('/admin/customers?limit=100') : Promise.resolve([]), [isAdmin]);
  const customer = customers.data?.find(item => item.id === ownerId);
  const peopleKey = JSON.stringify(people);
  const quote = useLoad(() => {
    if (editing) return Promise.resolve(editing);
    if (modelMode || !people.every(person => person.serviceIds.length)) return Promise.resolve({});
    return api('/agenda/quote', { method: 'POST', body: { composition: people } });
  }, [peopleKey, editing, modelMode]);
  const duration = quote.data?.totalDurationMinutes;
  const board = useLoad(() => duration && !modelMode
    ? api('/agenda/board?date=' + encodeURIComponent(date) + '&durationMinutes=' + duration + (editing ? '&rescheduleId=' + editing.id : ''))
    : Promise.resolve({}), [date, duration, modelMode, editing?.id], true);
  const chosen = board.data?.date === date && board.data?.available?.includes(selected) ? selected : null;
  const quoteCurrent = !quote.busy && !quote.error;
  const canUseSlot = Boolean(chosen);

  useEffect(() => { setSelected(null); }, [date, peopleKey]);

  function saveModel() {
    action.run(async () => {
      const path = template ? '/templates/' + template.id : '/templates';
      await api(path, { method: template ? 'PATCH' : 'POST', body: { name: modelName, composition: people } });
      if (modelMode) navigation.goBack();
      else { setModelName(''); Alert.alert('Modelo salvo'); }
    });
  }

  function confirm() {
    const detail = quote.data.composition.map((person, index) =>
      (person.displayName || (person.isOwner ? 'Titular' : 'Participante ' + (index + 1))) + ' · '
      + person.services.map(service => service.name).join(', ')).join('\n');
    Alert.alert(editing ? 'Confirmar reagendamento' : 'Confirmar horário',
      dateTime(chosen) + ' · ' + duration + ' min · ' + money(quote.data.totalPriceCents) + '\n' + detail
      + '\nO titular pode alterar com pelo menos quatro horas de antecedência.',
      [{ text: 'Voltar', style: 'cancel' }, { text: 'Confirmar', onPress: () => action.run(async () => {
        const path = editing ? '/appointments/' + editing.id + '/reschedule' : '/appointments';
        const body = editing ? { expectedVersion: editing.version, startAt: chosen }
          : { composition: people, quoteHash: quote.data.quoteHash, startAt: chosen, ownerId, manualApproval: approved };
        try {
          const result = await api(path, { method: editing ? 'PATCH' : 'POST', body, key: keyFor(path, body) });
          Alert.alert(result.kind === 'request' ? 'Solicitação enviada' : 'Horário confirmado',
            result.kind === 'request' ? 'A vaga depende da aprovação do barbeiro e permanece disponível para outras reservas.' : undefined);
          navigation.replace(result.kind === 'request' ? 'Request' : 'Appointment', { id: result.item.id });
        } catch (error) {
          if (['QUOTE_CHANGED', 'SERVICE_INACTIVE'].includes(error.code)) {
            await services.refresh();
            await quote.refresh();
          }
          if (['SLOT_TAKEN', 'INVALID_SLOT'].includes(error.code)) {
            setSelected(null);
            await board.refresh();
          }
          throw error;
        }
      }) }],
    );
  }

  return <Screen>
    <Title>{modelMode ? 'Modelo de atendimento' : editing ? 'Reagendar' : 'Novo horário'}</Title>
    <ErrorText error={action.error} />
    {isAdmin && !editing && <>
      <Body>Selecione o cliente</Body><LoadState state={customers} />
      <Row>{customers.data?.filter(item => item.active).map(item => <Button key={item.id} title={item.name}
        secondary={ownerId !== item.id} onPress={() => { setOwnerId(item.id); setApproved(false); }} />)}</Row>
      {(customer?._count.reservations >= 3) && <Card>
        <Body>Cliente com três ou mais faltas. Autorize este horário individualmente.</Body>
        <Switch accessibilityLabel="Autorizar este horário" value={approved} onValueChange={setApproved} />
      </Card>}
    </>}
    {!editing && <>
      <LoadState state={services} />
      {services.data && <Composition people={people} setPeople={setPeople} services={services.data} />}
    </>}
    {!editing && !isAdmin && <Card>
      <Field label="Nome do modelo" value={modelName} onChangeText={setModelName} />
      <Button title="Salvar modelo" secondary disabled={!modelName.trim() || !people.every(person => person.serviceIds.length) || action.busy} onPress={saveModel} />
    </Card>}
    {!modelMode && <>
      <LoadState state={quote} />
      {duration && <Body>{duration} min · {money(quote.data.totalPriceCents)}</Body>}
      <DayPicker date={date} onChange={setDate} />
      <LoadState state={board} />
      {board.data?.date === date && <Board board={board.data}
        onPick={setSelected} chosen={chosen} duration={duration} draftLabel="Arraste seu horário" />}
      <Button title={chosen ? 'Revisar ' + dateTime(chosen) : 'Selecione um horário'} onPress={confirm}
        disabled={!canUseSlot || !quoteCurrent || action.busy || (isAdmin && (!ownerId || (customer?._count.reservations >= 3 && !approved)))} />
    </>}
  </Screen>;
}

export function AgendaScreen({ navigation }) {
  const { api } = useSession();
  const [date, setDate] = useState(today());
  const board = useLoad(() => api('/agenda/board?date=' + encodeURIComponent(date)), [date], true);
  return <Screen refresh={board.refresh} busy={board.busy}>
    <Title>Agenda</Title><DayPicker date={date} onChange={setDate} />
    <Button title="Novo horário" onPress={() => navigation.navigate('Booking', { date })} />
    <LoadState state={board} />
    {board.data?.date === date && <Board board={board.data} onOpen={id => navigation.navigate('Appointment', { id })} />}
  </Screen>;
}

export function AppointmentSummary({ item }) {
  return <>
    <Body>{dateTime(item.startAt)} · {labels[item.status || item.state]}</Body>
    {item.owner?.name && <Body>{item.owner.name}</Body>}
    <Body>{item.totalDurationMinutes} min · {money(item.totalPriceCents)}</Body>
    {item.composition.map((person, index) => <Body key={index}>
      {person.displayName || (person.isOwner ? 'Titular' : 'Participante ' + (index + 1))} · {person.services.map(service => service.name).join(', ')}
      {person.attended === true ? ' · Presente' : person.attended === false ? ' · Ausente' : ''}
    </Body>)}
  </>;
}

export function AppointmentScreen({ route, navigation }) {
  const { api, session } = useSession();
  const path = '/appointments/' + route.params.id;
  const state = useLoad(() => api(path), [path], true);
  const item = state.data;
  const [positions, setPositions] = useState(null);
  const [reason, setReason] = useState('');
  const action = useAction();
  const keyFor = useMutationKey();
  function mutate(endpoint, title, extra = {}) {
    Alert.alert(title, 'Confirme a ação para este atendimento.', [
      { text: 'Voltar', style: 'cancel' },
      { text: 'Confirmar', onPress: () => action.run(async () => {
        const body = { expectedVersion: item.version, ...extra };
        await api(endpoint, { method: 'POST', body, key: keyFor(endpoint, body) });
        setPositions(null);
        setReason('');
        await state.refresh();
      }) },
    ]);
  }
  const admin = session.user.role === 'ADMIN';
  const scheduled = item?.status === 'AGENDADO';
  const started = item && new Date(item.startAt) <= new Date(item.serverNow);
  const ended = item && new Date(item.endAt) <= new Date(item.serverNow);
  const statuses = ['FINALIZADO', 'NAO_COMPARECEU'];
  const marking = admin && ((scheduled && started) || (ended && item.status === 'NAO_COMPARECEU'));
  const selected = positions ?? item?.composition.map((_, index) => index) ?? [];
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Atendimento</Title><LoadState state={state} /><ErrorText error={action.error} />
    {item && <>
      <Card><AppointmentSummary item={item} /></Card>
      {item.canChange && <Row>
        <Button title="Reagendar" onPress={() => navigation.navigate('Booking', { appointment: item })} />
        <Button title="Cancelar horário" secondary disabled={action.busy} onPress={() => mutate(path + '/cancel', 'Cancelar horário')} />
      </Row>}
      {!admin && scheduled && <Body>{item.canChange ? 'Alterações até ' + dateTime(item.changeDeadlineAt)
        : 'O prazo de quatro horas para alteração terminou.'}</Body>}
      {!admin && <Button title="Salvar como modelo" secondary onPress={() => navigation.navigate('Booking', {
        modelMode: true, composition: item.composition.map(person => ({ displayName: person.displayName || undefined,
          isOwner: person.isOwner, serviceIds: person.services.map(service => service.id) })),
      })} />}
      {marking && <Card><Body>Participantes atendidos</Body>{item.composition.map((person, index) =>
        <Row key={index}><Body>{person.displayName || (person.isOwner ? 'Titular' : 'Participante ' + (index + 1))}</Body>
          <Switch accessibilityLabel={'Presença do participante ' + (index + 1)} value={selected.includes(index)}
            onValueChange={value => setPositions(value ? [...selected, index] : selected.filter(i => i !== index))} /></Row>)}</Card>}
      {admin && scheduled && started && <Button title="Finalizar atendimento" disabled={action.busy || !selected.length}
        onPress={() => mutate('/admin' + path + '/complete', 'Finalizar atendimento', { attendedPositions: selected })} />}
      {admin && scheduled && ended && <Button title="Registrar não comparecimento" secondary disabled={action.busy}
        onPress={() => mutate('/admin' + path + '/no-show', 'Registrar falta de todos os participantes')} />}
      {admin && ended && statuses.includes(item.status) && <>
        <Field label="Justificativa de correção" value={reason} onChangeText={setReason} />
        <Button title="Corrigir comparecimento" secondary disabled={action.busy || !reason.trim() || (item.status === 'NAO_COMPARECEU' && !selected.length)}
          onPress={() => mutate('/admin' + path + '/correct-attendance', 'Corrigir comparecimento', {
            reason, target: item.status === 'FINALIZADO' ? 'NAO_COMPARECEU' : 'FINALIZADO', attendedPositions: selected,
          })} />
      </>}
    </>}
  </Screen>;
}

export function RequestScreen({ route }) {
  const { api, session } = useSession();
  const path = '/booking-requests/' + route.params.id;
  const state = useLoad(() => api(path), [path], true);
  const action = useAction();
  const [reason, setReason] = useState('');
  const mutate = (endpoint, title) => Alert.alert(title, 'O pedido só ocupa a agenda após aprovação.', [
    { text: 'Voltar', style: 'cancel' }, { text: 'Confirmar', onPress: () => action.run(async () => {
      await api(endpoint, { method: 'POST', body: reason.trim() ? { reason: reason.trim() } : {} });
      await state.refresh();
    }) },
  ]);
  return <Screen refresh={state.refresh} busy={state.busy}>
    <Title>Solicitação</Title><LoadState state={state} /><ErrorText error={action.error} />
    {state.data && <Card>
      <AppointmentSummary item={state.data} />
      {state.data.reason && <Body>{state.data.reason}</Body>}
      {state.data.state === 'PENDENTE' && <Body>O horário depende de aprovação e ainda pode ser ocupado.</Body>}
      {state.data.state === 'PENDENTE' && (session.user.role === 'ADMIN'
        ? <><Field label="Motivo opcional" value={reason} onChangeText={setReason} />
          <Row><Button title="Aprovar" disabled={action.busy} onPress={() => mutate('/admin' + path + '/approve', 'Aprovar horário')} />
            <Button title="Recusar" secondary disabled={action.busy} onPress={() => mutate('/admin' + path + '/reject', 'Recusar pedido')} /></Row></>
        : <Button title="Retirar solicitação" secondary disabled={action.busy} onPress={() => mutate(path + '/withdraw', 'Retirar pedido')} />)}
    </Card>}
  </Screen>;
}
