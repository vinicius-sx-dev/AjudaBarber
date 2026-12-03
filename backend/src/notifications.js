import { randomUUID } from 'node:crypto';
import { expireRequests, lockAgenda, notice, returnEstimate } from './agenda.js';
import { defaultPreferences, local, localDay, minute, ownHaircut } from './core.js';

const fifteenMinutes = 15 * minute;
const maxAttempts = 6;
const retryAt = (now, attempts) => new Date(+now + Math.min(60, 2 ** attempts) * minute + Math.random() * 10000);

async function hasUpcomingCut(db, userId, now) {
  const where = { ownerId: userId, startAt: { gt: now } };
  const [appointments, requests] = await Promise.all([
    db.appointment.findMany({ where: { ...where, status: 'AGENDADO' }, select: { composition: true } }),
    db.bookingRequest.findMany({ where: { ...where, state: 'PENDENTE' }, select: { composition: true } }),
  ]);
  return [...appointments, ...requests].some(item => ownHaircut(item.composition));
}

export async function notificationEligible(db, event, user, now, { central = false } = {}) {
  if (event.cancelledAt || !user.active || event.recipientId !== user.id || event.scheduleAt > now) return false;
  const prefs = { ...defaultPreferences, ...user.preferences };
  if (event.kind === 'RETURN') {
    if (!prefs.returnOptIn) return false;
    if (central) return true;
    const hour = local(now).hour;
    if (hour < 9 || hour >= 19 || event.details?.lastCut !== (await returnEstimate(db, user))?.lastCut) return false;
    return !await hasUpcomingCut(db, user.id, now);
  }
  if (event.kind.startsWith('REMINDER_')) {
    const hours = event.kind.split('_')[1];
    if (!prefs[`reminders${hours}h`] || (!central && +now > +event.scheduleAt + 10 * minute)) return false;
    const item = await db.appointment.findUnique({ where: { id: event.appointmentId ?? '' } });
    return Boolean(item && item.ownerId === user.id && item.status === 'AGENDADO'
      && item.version === event.version && item.startAt > now);
  }
  return central || (prefs.transactionPush && +now - +event.scheduleAt < 86400000);
}

async function generateReturns(tx, now) {
  if (local(now).hour < 9 || local(now).hour >= 19) return;
  let cursor;
  while (true) {
    const users = await tx.user.findMany({
      where: { active: true, role: 'CLIENT', preferences: { path: '$.returnOptIn', equals: true } },
      orderBy: { id: 'asc' }, take: 50, ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
    });
    for (const user of users) {
      const estimate = await returnEstimate(tx, user);
      if (estimate && estimate.nextDate <= localDay(now) && !await hasUpcomingCut(tx, user.id, now)) {
        await notice(tx, { recipientId: user.id, kind: 'RETURN', key: estimate.lastCut, now,
          details: { lastCut: estimate.lastCut } });
      }
    }
    if (users.length < 50) return;
    cursor = users.at(-1).id;
  }
}

async function anonymize(tx, now) {
  const users = await tx.user.findMany({
    where: { deletionAt: { lte: new Date(+now - 30 * 86400000) }, email: { not: { endsWith: '@deleted.invalid' } } },
    take: 25,
  });
  for (const user of users) {
    const hasFuture = await tx.appointment.count({
      where: { ownerId: user.id, status: 'AGENDADO', endAt: { gt: now } },
    });
    if (hasFuture) continue;
    for (const table of [tx.appointment, tx.bookingRequest]) {
      const items = await table.findMany({ where: { ownerId: user.id }, select: { id: true, composition: true } });
      for (const item of items) await table.update({
        where: { id: item.id }, data: { composition: item.composition.map(person => ({ ...person, displayName: null })) },
      });
    }
    const devices = await tx.pushDevice.findMany({ where: { userId: user.id }, select: { id: true } });
    for (const device of devices) {
      const token = `revoked:${device.id}`;
      await tx.delivery.updateMany({ where: { deviceId: device.id }, data: { token } });
      await tx.pushDevice.update({ where: { id: device.id }, data: { token, installationId: device.id, active: false } });
    }
    await tx.session.deleteMany({ where: { userId: user.id } });
    await tx.passwordReset.deleteMany({ where: { userId: user.id } });
    await tx.notification.deleteMany({ where: { recipientId: user.id, deliveries: { none: {} } } });
    await tx.user.update({ where: { id: user.id }, data: { name: 'Conta excluída', email: `${user.id}@deleted.invalid`, phone: '' } });
  }
}

async function expand(db, now) {
  const due = await db.notification.findMany({
    where: { expandedAt: null, scheduleAt: { lte: now } },
    include: { recipient: { include: { devices: { where: { active: true } } } } },
    orderBy: { scheduleAt: 'asc' }, take: 100,
  });
  for (const event of due) {
    await db.$transaction(async tx => {
      const changed = await tx.notification.updateMany({
        where: { id: event.id, expandedAt: null }, data: { expandedAt: now },
      });
      if (!changed.count || !await notificationEligible(tx, event, event.recipient, now)) return;
      const deliveries = event.recipient.devices.map(device => ({
        notificationId: event.id, deviceId: device.id, token: device.token, nextAt: now,
      }));
      if (deliveries.length) await tx.delivery.createMany({ data: deliveries, skipDuplicates: true });
    });
  }
}

function classify(response) {
  const code = response?.details?.error;
  if (response?.status === 'ok') return 'OK';
  if (code === 'DeviceNotRegistered') return 'UNREGISTERED';
  if (code === 'MessageRateExceeded') return 'RETRY';
  return 'FAILED';
}

export function expoTransport(accessToken) {
  const request = async (path, body) => {
    const response = await fetch(`https://exp.host/--/api/v2/push/${path}`, {
      method: 'POST', headers: {
        'Content-Type': 'application/json',
        ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}),
      }, body: JSON.stringify(body), signal: AbortSignal.timeout(10000),
    });
    if (response.status === 429 || response.status >= 500) return { retry: true };
    if (!response.ok) return { rejected: true };
    return response.json();
  };
  return {
    async send(message) {
      const response = await request('send', message);
      if (response.retry) return { result: 'RETRY' };
      const ticket = Array.isArray(response.data) ? response.data[0] : response.data;
      return { result: ticket?.status === 'ok' && !ticket.id ? 'FAILED' : classify(ticket), ticket: ticket?.id };
    },
    async receipt(ticket) {
      const response = await request('getReceipts', { ids: [ticket] });
      if (response.rejected) return 'FAILED';
      return response.data?.[ticket] ? classify(response.data[ticket]) : 'RETRY';
    },
  };
}

async function deliver(db, transport, clock) {
  const now = clock();
  const where = {
    state: { in: ['PENDING', 'TICKET'] },
    nextAt: { lte: now },
    OR: [{ leaseUntil: null }, { leaseUntil: { lt: now } }],
  };
  const due = await db.delivery.findMany({ where, take: 30, orderBy: { nextAt: 'asc' } });
  for (const candidate of due) {
    const leaseId = randomUUID();
    const claimed = await db.delivery.updateMany({
      where: { id: candidate.id, ...where }, data: { leaseId, leaseUntil: new Date(+clock() + 2 * minute) },
    });
    if (!claimed.count) continue;
    const delivery = await db.delivery.findUniqueOrThrow({ where: { id: candidate.id }, include: {
      device: true, notification: { include: { recipient: true } },
    } });
    const { notification: event, device, token } = delivery;
    const update = { leaseId: null, leaseUntil: null, attempts: { increment: 1 } };
    let result;
    if (delivery.state === 'TICKET') {
      try {
        result = await transport.receipt(delivery.ticket);
      } catch {
        result = 'RETRY';
      }
      if (result === 'OK') Object.assign(update, { state: 'ACCEPTED_BY_PROVIDER', receipt: 'OK' });
      else if (result === 'RETRY' && delivery.attempts < maxAttempts) update.nextAt = retryAt(clock(), delivery.attempts);
      else Object.assign(update, { state: 'FAILED', receipt: result });
    } else if (!device.active || device.userId !== event.recipientId || device.token !== token
      || !await notificationEligible(db, event, event.recipient, clock())) {
      update.state = 'SUPPRESSED';
    } else {
      try {
        const outcome = await transport.send({
          to: token, title: 'AjudaBarber',
          body: 'Abra o AjudaBarber para consultar os detalhes.', channelId: 'agenda',
          data: { notificationId: event.id }, ttl: event.kind.startsWith('REMINDER_')
            ? Math.max(0, Math.floor((+event.scheduleAt + 10 * minute - +clock()) / 1000)) : 3600,
        });
        result = outcome.result;
        if (result === 'OK') Object.assign(update, {
          state: 'TICKET', ticket: outcome.ticket, nextAt: new Date(+clock() + fifteenMinutes), attempts: 0,
        });
        else if (result === 'RETRY' && delivery.attempts + 1 < maxAttempts) update.nextAt = retryAt(clock(), delivery.attempts);
        else Object.assign(update, { state: 'FAILED', receipt: result });
      } catch {
        Object.assign(update, { state: 'FAILED', receipt: 'AMBIGUOUS_SEND' });
      }
    }
    await db.$transaction(async tx => {
      const saved = await tx.delivery.updateMany({ where: { id: delivery.id, leaseId }, data: update });
      if (saved.count && result === 'UNREGISTERED') {
        await tx.pushDevice.updateMany({ where: { id: device.id, token }, data: { active: false } });
      }
    });
  }
}

export async function runNotifications({ db, transport, clock = () => new Date(), maintenance = true }) {
  const now = clock();
  if (maintenance) {
    await lockAgenda(db, async tx => {
      await expireRequests(tx, now);
      await generateReturns(tx, now);
      await anonymize(tx, now);
      await tx.idempotencyRecord.deleteMany({ where: { expiresAt: { lte: now } } });
    });
  }
  if (transport) {
    await expand(db, now);
    await deliver(db, transport, clock);
  }
}
