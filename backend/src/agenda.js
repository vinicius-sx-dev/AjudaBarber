import { DateTime } from 'luxon';
import {
  canBook, canChange, eligibleStart, estimateReturn, fits, fourHours, hash, localDay,
  minute, ownHaircut, overlaps, requireRule, workingWindows, zone,
} from './core.js';

export async function lockAgenda(db, work) {
  for (let attempt = 0; ; attempt++) {
    try {
      return await db.$transaction(async tx => {
        const rows = await tx.$queryRaw`SELECT id FROM AgendaLock WHERE id = 1 FOR UPDATE`;
        if (rows.length !== 1) throw new Error('Agenda ainda não inicializada.');
        return work(tx);
      }, { isolationLevel: 'ReadCommitted', timeout: 15000, maxWait: 15000 });
    } catch (error) {
      if (!['P2034', 'P2028', 'P2024'].includes(error.code)) throw error;
      requireRule(attempt < 2, 503, 'AGENDA_BUSY', 'Agenda ocupada. Tente novamente.');
      await new Promise(resolve => setTimeout(resolve, 30 * (attempt + 1)));
    }
  }
}

export async function quote(db, people) {
  const services = await db.service.findMany({
    where: { id: { in: people.flatMap(person => person.serviceIds) }, active: true },
  });
  const byId = new Map(services.map(service => [service.id, service]));
  let totalDurationMinutes = 0;
  let totalPriceCents = 0;
  const composition = people.map(({ displayName, isOwner, serviceIds }) => ({
    displayName: displayName ?? null, isOwner, attended: null,
    services: serviceIds.map(id => {
      const service = byId.get(id);
      requireRule(service, 409, 'SERVICE_INACTIVE', 'Um serviço selecionado está indisponível.');
      const { name, durationMinutes, priceCents, isHaircut } = service;
      totalDurationMinutes += durationMinutes;
      totalPriceCents += priceCents;
      return { id, name, durationMinutes, priceCents, isHaircut };
    }),
  }));
  requireRule(totalDurationMinutes <= 1440, 422, 'DURATION', 'O atendimento excede a duração máxima.');
  return { composition, totalDurationMinutes, totalPriceCents, quoteHash: hash(JSON.stringify(composition)) };
}

export function toDraft(composition) {
  return composition.map(({ displayName, isOwner, services }) => ({
    ...(displayName ? { displayName } : {}), isOwner, serviceIds: services.map(service => service.id),
  }));
}

async function rulesFor(db, date) {
  const [settings, exception] = await Promise.all([
    db.agendaSettings.findUniqueOrThrow({ where: { id: 1 } }),
    db.dateException.findUnique({ where: { date } }),
  ]);
  return { settings, windows: workingWindows(date, settings, exception) };
}

export async function board(db, date, user, duration, now, rescheduleId) {
  if (rescheduleId) {
    requireRule(user.role === 'CLIENT', 403, 'FORBIDDEN', 'Somente o titular pode reagendar.');
    const current = await getAppointment(db, user, rescheduleId);
    requireRule(current.status === 'AGENDADO' && canChange(current.startAt, now),
      409, 'CHANGE_DEADLINE', 'A alteração exige quatro horas de antecedência.');
    duration = current.totalDurationMinutes;
  }
  const start = DateTime.fromISO(date, { zone });
  const [rules, reservations] = await Promise.all([
    rulesFor(db, date),
    db.appointment.findMany({
      where: { startAt: { lt: start.plus({ days: 1 }).toJSDate() }, endAt: { gt: start.toJSDate() }, status: { not: 'CANCELADO' } },
      orderBy: { startAt: 'asc' },
      include: { owner: { select: { name: true } } },
    }),
  ]);
  const { settings, windows } = rules;
  const available = [];
  if (duration) {
    for (let offset = 0; offset < 1440; offset += settings.slotMinutes) {
      const startAt = start.plus({ minutes: offset }).toJSDate();
      const endAt = new Date(+startAt + duration * minute);
      if (canBook(startAt, endAt, settings, windows, now) && (!rescheduleId || canChange(startAt, now))
        && !reservations.some(item => item.id !== rescheduleId && overlaps(item, { startAt, endAt }))) available.push(startAt);
    }
  }
  return {
    date, windows, slotMinutes: settings.slotMinutes, available,
    reservations: reservations.map(item => user.role === 'ADMIN' || item.ownerId === user.id
      ? appointmentView(item, user, now)
      : { startAt: item.startAt, endAt: item.endAt, status: 'OCUPADO' }),
  };
}

async function verifySlot(db, startAt, totalDurationMinutes, now, ignoreId) {
  const endAt = new Date(+startAt + totalDurationMinutes * minute);
  const { settings, windows } = await rulesFor(db, localDay(startAt));
  requireRule(eligibleStart(startAt, settings, now), 422, 'INVALID_SLOT', 'Horário fora da grade ou do período de reservas.');
  requireRule(fits(startAt, endAt, windows), 409, 'SLOT_TAKEN', 'Duração excede a janela disponível.');
  const collision = await db.appointment.findFirst({ where: {
    id: ignoreId ? { not: ignoreId } : undefined,
    status: { not: 'CANCELADO' }, startAt: { lt: endAt }, endAt: { gt: startAt },
  }, select: { id: true } });
  requireRule(!collision, 409, 'SLOT_TAKEN', 'Este horário acabou de ficar indisponível.');
  return endAt;
}

export function appointmentView(item, user, now) {
  return { ...item, serverNow: now, changeDeadlineAt: new Date(+item.startAt - fourHours),
    canChange: user.role === 'CLIENT' && item.ownerId === user.id && item.status === 'AGENDADO' && canChange(item.startAt, now) };
}

export const noShows = (db, ownerId) => db.appointment.count({ where: { ownerId, status: 'NAO_COMPARECEU' } });

export async function notice(db, { recipientId, kind, key, now, appointment, details }) {
  if (!recipientId) return;
  const dedupeKey = hash(`${recipientId}:${kind}:${key}`);
  await db.notification.upsert({ where: { dedupeKey }, update: {}, create: {
    recipientId, kind, dedupeKey, scheduleAt: now,
    appointmentId: appointment?.id, version: appointment?.version, details,
  } });
}

async function adminId(db) {
  return (await db.user.findFirst({ where: { role: 'ADMIN', active: true }, select: { id: true } }))?.id;
}

async function notifyAppointment(db, item, kind, actorId, now, details = {}) {
  const key = `${item.id}:${item.version}`;
  await db.appointmentEvent.create({ data: { appointmentId: item.id, actorId, kind, details } });
  await db.notification.updateMany({ where: {
    appointmentId: item.id, kind: { startsWith: 'REMINDER_' }, cancelledAt: null,
  }, data: { cancelledAt: now } });
  if (!['CONFIRMED', 'RESCHEDULED', 'CANCELLED'].includes(kind)) return;
  const admin = await adminId(db);
  for (const recipientId of [item.ownerId, admin]) {
    await notice(db, { recipientId, kind, key, now, appointment: item, details });
  }
  if (item.status === 'AGENDADO') {
    for (const hours of [24, 3, 1]) {
      const scheduleAt = new Date(+item.startAt - hours * 60 * minute);
      if (scheduleAt > now) await notice(db, {
        recipientId: item.ownerId, kind: `REMINDER_${hours}`, key, now: scheduleAt, appointment: item,
      });
    }
  }
}

export async function idempotent(db, user, operation, key, body, now, work) {
  const where = { actorId_operation_key: { actorId: user.id, operation, key } };
  const requestHash = hash(JSON.stringify(body));
  const existing = await db.idempotencyRecord.findUnique({ where });
  if (existing && existing.expiresAt > now) {
    requireRule(existing.requestHash === requestHash, 409, 'IDEMPOTENCY_MISMATCH', 'Chave já utilizada com outros dados.');
    const table = existing.kind === 'request' ? db.bookingRequest : db.appointment;
    return { kind: existing.kind, item: await table.findUniqueOrThrow({ where: { id: existing.referenceId } }) };
  }
  const result = await work();
  const data = { requestHash, referenceId: result.item.id, kind: result.kind,
    expiresAt: new Date(+now + 7 * 1440 * minute) };
  await db.idempotencyRecord.upsert({ where, update: data,
    create: { ...where.actorId_operation_key, ...data } });
  return result;
}

async function createAppointment(db, ownerId, createdById, startAt, endAt, snapshot, now) {
  const { totalDurationMinutes, totalPriceCents, composition } = snapshot;
  const item = await db.appointment.create({ data: {
    ownerId, createdById, startAt, endAt, totalDurationMinutes, totalPriceCents, composition,
  } });
  await notifyAppointment(db, item, 'CONFIRMED', createdById, now, { startAt: startAt.toISOString() });
  return item;
}

export async function createBooking(db, user, body, now) {
  const ownerId = user.role === 'ADMIN' ? body.ownerId : user.id;
  requireRule(ownerId, 422, 'CUSTOMER_REQUIRED', 'Selecione um cliente.');
  const owner = await db.user.findFirst({ where: { id: ownerId, role: 'CLIENT', active: true } });
  requireRule(owner, 404, 'NOT_FOUND', 'Cliente indisponível.');
  const snapshot = await quote(db, body.composition);
  requireRule(snapshot.quoteHash === body.quoteHash, 409, 'QUOTE_CHANGED', 'A cotação mudou. Revise o tempo e o valor.');
  const endAt = await verifySlot(db, body.startAt, snapshot.totalDurationMinutes, now);
  if (await noShows(db, ownerId) >= 3) {
    if (user.role === 'CLIENT') {
      await expireRequests(db, now, ownerId);
      const pending = await db.bookingRequest.findFirst({ where: { ownerId, state: 'PENDENTE' } });
      requireRule(!pending, 409, 'REQUEST_EXISTS', 'Você já tem uma solicitação pendente.');
      const item = await db.bookingRequest.create({ data: { ...snapshot, ownerId, startAt: body.startAt, endAt } });
      await notice(db, { recipientId: await adminId(db), kind: 'REQUESTED', key: item.id, now, details: { requestId: item.id } });
      return { kind: 'request', item };
    }
    requireRule(body.manualApproval, 422, 'APPROVAL_REQUIRED', 'Confirme a autorização para este horário.');
  }
  return { kind: 'appointment', item: await createAppointment(db, ownerId, user.id, body.startAt, endAt, snapshot, now) };
}

export async function getAppointment(db, user, id) {
  const item = await db.appointment.findFirst({
    where: { id, ownerId: user.role === 'CLIENT' ? user.id : undefined },
    include: { owner: { select: { name: true } } },
  });
  requireRule(item, 404, 'NOT_FOUND', 'Horário não encontrado.');
  return item;
}

export async function changeBooking(db, user, id, { expectedVersion, startAt }, action, now) {
  requireRule(user.role === 'CLIENT', 403, 'FORBIDDEN', 'Somente o cliente titular pode alterar o horário.');
  const original = await getAppointment(db, user, id);
  requireRule(original.version === expectedVersion, 409, 'STALE_VERSION', 'O horário mudou. Atualize a agenda.');
  requireRule(original.status === 'AGENDADO' && canChange(original.startAt, now),
    409, 'CHANGE_DEADLINE', 'A alteração exige pelo menos quatro horas de antecedência.');
  const details = { oldStartAt: original.startAt.toISOString(), oldEndAt: original.endAt.toISOString() };
  let data = { status: 'CANCELADO', cancelledAt: now };
  if (action === 'RESCHEDULED') {
    requireRule(canChange(startAt, now), 409, 'CHANGE_DEADLINE', 'O novo horário exige quatro horas de antecedência.');
    const endAt = await verifySlot(db, startAt, original.totalDurationMinutes, now, id);
    data = { startAt, endAt };
    details.startAt = startAt.toISOString();
    details.endAt = endAt.toISOString();
  }
  const item = await db.appointment.update({ where: { id }, data: { ...data, version: { increment: 1 } } });
  await notifyAppointment(db, item, action, user.id, now, details);
  return { kind: 'appointment', item };
}

export async function attendance(db, user, id, body, action, now) {
  const original = await getAppointment(db, user, id);
  const correcting = action === 'correct-attendance';
  const absent = action === 'no-show' || body.target === 'NAO_COMPARECEU';
  requireRule(original.version === body.expectedVersion, 409, 'STALE_VERSION', 'O horário mudou. Atualize a agenda.');
  const allowedStatus = correcting
    ? original.status === (absent ? 'FINALIZADO' : 'NAO_COMPARECEU')
    : original.status === 'AGENDADO';
  requireRule(allowedStatus && now >= (absent || correcting ? original.endAt : original.startAt),
    409, 'INVALID_ATTENDANCE', 'A situação atual do atendimento não permite esta ação.');
  const composition = original.composition.map((person, index) => ({
    ...person, attended: !absent && (body.attendedPositions?.includes(index) ?? true),
  }));
  requireRule(body.attendedPositions?.every(index => index < composition.length) ?? true,
    422, 'INVALID_PARTICIPANT', 'Selecione participantes válidos.');
  const status = composition.some(person => person.attended) ? 'FINALIZADO' : 'NAO_COMPARECEU';
  requireRule(status === (absent ? 'NAO_COMPARECEU' : 'FINALIZADO'), 422, 'INVALID_ATTENDANCE',
    'Use o registro de falta quando ninguém compareceu.');
  const previous = await noShows(db, original.ownerId);
  const item = await db.appointment.update({ where: { id }, data: { status, composition, version: { increment: 1 } } });
  await notifyAppointment(db, item, correcting ? 'ATTENDANCE_CORRECTED' : status, user.id, now, {
    from: original.status, to: status, before: original.composition.map(person => person.attended),
    after: composition.map(person => person.attended), reason: body.reason ?? null,
  });
  if (previous === 2 && status === 'NAO_COMPARECEU') {
    for (const recipientId of [item.ownerId, user.id]) {
      await notice(db, { recipientId, kind: 'THIRD_NO_SHOW', key: `${id}:${item.version}`, now, appointment: item });
    }
  }
  return { kind: 'appointment', item };
}

export async function decideRequest(db, user, id, action, reason, now) {
  const item = await db.bookingRequest.findFirst({ where: { id, ownerId: user.role === 'CLIENT' ? user.id : undefined } });
  requireRule(item, 404, 'NOT_FOUND', 'Solicitação não encontrada.');
  if (item.state === action) return item;
  requireRule(item.state === 'PENDENTE', 409, 'REQUEST_CLOSED', 'Solicitação já encerrada.');
  let appointmentId;
  if (item.startAt <= now) action = 'EXPIRADO';
  if (action === 'APROVADO') {
    const owner = await db.user.findFirst({ where: { id: item.ownerId, active: true, role: 'CLIENT' } });
    requireRule(owner, 409, 'CUSTOMER_INACTIVE', 'O cliente não está disponível.');
    const snapshot = await quote(db, toDraft(item.composition));
    requireRule(snapshot.quoteHash === item.quoteHash, 409, 'QUOTE_CHANGED', 'O serviço mudou. Solicite um novo horário.');
    const endAt = await verifySlot(db, item.startAt, item.totalDurationMinutes, now);
    appointmentId = (await createAppointment(db, item.ownerId, user.id, item.startAt, endAt, snapshot, now)).id;
  }
  const updated = await db.bookingRequest.update({ where: { id }, data: {
    state: action, decisionById: user.id, decisionAt: now, reason, appointmentId,
  } });
  await notice(db, { recipientId: item.ownerId, kind: action, key: id, now, details: { requestId: id } });
  return updated;
}

export async function expireRequests(db, now, ownerId) {
  const pending = await db.bookingRequest.findMany({
    where: { ownerId, state: 'PENDENTE', startAt: { lte: now } }, take: 100,
  });
  for (const item of pending) {
    await db.bookingRequest.update({ where: { id: item.id }, data: { state: 'EXPIRADO', decisionAt: now } });
    await notice(db, { recipientId: item.ownerId, kind: 'EXPIRADO', key: item.id, now, details: { requestId: item.id } });
  }
}

export async function verifySchedule(db, settings, now, override) {
  const [items, exceptions] = await Promise.all([
    db.appointment.findMany({ where: { endAt: { gt: now }, status: { not: 'CANCELADO' } } }),
    db.dateException.findMany(),
  ]);
  const byDate = new Map(exceptions.map(value => [value.date, value]));
  if (override) byDate.set(override.date, override.windows === null ? undefined : override);
  for (const item of items) {
    const date = localDay(item.startAt);
    requireRule(fits(item.startAt, item.endAt, workingWindows(date, settings, byDate.get(date))),
      409, 'SCHEDULE_CONFLICT', 'A mudança bloqueia um horário já confirmado.');
  }
}

export async function returnEstimate(db, user) {
  const visits = await db.appointment.findMany({ where: { ownerId: user.id, status: 'FINALIZADO' },
    orderBy: { startAt: 'desc' }, select: { startAt: true, composition: true } });
  return estimateReturn(visits.filter(visit => ownHaircut(visit.composition, true)).map(visit => visit.startAt),
    user.preferences?.preferredReturnDays);
}
