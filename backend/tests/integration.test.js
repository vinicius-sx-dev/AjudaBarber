import { randomUUID } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { PrismaClient } from '@prisma/client';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, test, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { runNotifications } from '../src/notifications.js';

const url = process.env.TEST_DATABASE_URL;
if (url && (!/^mysql:\/\//.test(url) || !/^\/[a-zA-Z0-9_]+_test$/.test(new URL(url).pathname)
  || url === process.env.DATABASE_URL)) throw new Error('TEST_DATABASE_URL deve apontar para um banco MySQL exclusivo com sufixo _test.');
const db = url && new PrismaClient({ datasourceUrl: url });
const clockStart = '2026-01-12T12:00:00Z';
let now = new Date(clockStart);
const mailer = vi.fn(async () => {});
const secret = randomUUID() + randomUUID();
const app = db && createApp({ db, clock: () => now, secret, limits: false, mailer });
const actor = (token, target = app, issueForClock = false) => (verb, path, data, key) => {
  let call = request(target)[verb]('/api/v1' + path);
  if (token) {
    const { sub, sid } = jwt.decode(token);
    const access = issueForClock ? jwt.sign({ sid, iat: Math.floor(+now / 1000) }, secret,
      { issuer: 'ajudabarber', subject: sub, expiresIn: '15m' }) : token;
    call = call.set('Authorization', 'Bearer ' + access);
  }
  if (key) call = call.set('Idempotency-Key', key);
  if (data !== undefined) call = call.send(data);
  return call;
};
const anonymous = actor();
const getData = response => response.body.data;
const installId = randomUUID();
const password = 'SenhaTeste-987';
let admin, first, second, service, beard, composition, token1, token2;
const start = (day, time = '16:00') => `2026-01-${day}T${time}:00Z`;
const tick = time => { now = new Date(time); };

async function makeBooking(who, startAt, options = {}) {
  const selected = options.composition ?? composition;
  const quote = getData(await who('post', '/agenda/quote', { composition: selected }).expect(200));
  const body = { startAt, composition: selected, quoteHash: quote.quoteHash, ...options };
  const call = who('post', '/appointments', body, randomUUID());
  return { expect: status => call.expect(status), response: () => call.then(result => result) };

}
function register(suffix, more = {}) {
  return anonymous('post', '/auth/register', {
    name: 'Cliente ' + suffix, email: suffix + '@example.test', phone: '43999999999', password, ...more,
  });
}

describe.runIf(Boolean(db))('API, Prisma e MySQL real', () => {
  beforeAll(async () => {
    for (const table of ['delivery', 'notification', 'pushDevice', 'idempotencyRecord', 'appointmentEvent',
      'bookingRequest', 'bookingTemplate', 'appointment', 'session', 'passwordReset', 'user', 'service', 'dateException']) {
      await db[table].deleteMany();
    }
    await db.user.create({ data: { role: 'ADMIN', email: 'admin@example.test', name: 'Barbeiro',
      phone: '43999999998', passwordHash: await bcrypt.hash(password, 12) } });
    admin = actor(getData(await anonymous('post', '/auth/login', { email: 'admin@example.test', password }).expect(200)).accessToken, app, true);
    token1 = getData(await register('cliente1', { role: 'ADMIN', installationId: installId }).expect(201)).accessToken;
    token2 = getData(await register('cliente2').expect(201)).accessToken;
    first = actor(token1, app, true);
    second = actor(token2, app, true);
    const windows = [['09:00', '12:00'], ['13:00', '19:00']];
    await admin('patch', '/admin/agenda/settings', { slotMinutes: 5, bookingHorizonDays: 60,
      weekly: [...Array(6).fill(windows), []] }).expect(200);
    service = getData(await admin('post', '/admin/services', {
      name: 'Corte Social', category: 'Corte', durationMinutes: 30, priceCents: 3500, isHaircut: true,
    }).expect(200));
    beard = getData(await admin('post', '/admin/services', {
      name: 'Barba', category: 'Complemento', durationMinutes: 20, priceCents: 2500, isHaircut: false,
    }).expect(200));
    composition = [{ isOwner: true, serviceIds: [service.id] }];
  }, 20000);

  afterAll(() => db.$disconnect());

  test('cadastro concorrente e papel fixo, refresh rotativo, recuperação, expiração e logout', async () => {
    await first('get', '/me').expect(200).expect(res => expect(res.body.data.role).toBe('CLIENT'));
    const duplicate = await Promise.all([register('concorrente'), register('CONCORRENTE')]);
    expect(duplicate.map(res => res.status).sort()).toEqual([201, 409]);
    const user = await db.user.findUniqueOrThrow({ where: { email: 'concorrente@example.test' } });
    expect(user.passwordHash).not.toBe(password);
    await anonymous('post', '/auth/login', { email: user.email, password: 'incorreta' }).expect(401);
    const original = getData(duplicate.find(res => res.status === 201));
    const rotated = getData(await anonymous('post', '/auth/refresh', { refreshToken: original.refreshToken }).expect(200));
    await anonymous('post', '/auth/refresh', { refreshToken: original.refreshToken }).expect(401);
    tick(new Date(+now + 16 * 60000));
    await actor(rotated.accessToken)('get', '/me').expect(401);
    tick(clockStart);
    const exists = await anonymous('post', '/auth/forgot-password', { email: user.email }).expect(200);
    const missing = await anonymous('post', '/auth/forgot-password', { email: 'unknown@example.test' }).expect(200);
    expect(exists.body).toEqual(missing.body);
    const token = mailer.mock.calls.at(-1)[1];
    const reset = { token, password: 'OutraSenha-987' };
    await anonymous('post', '/auth/reset-password', reset).expect(200);
    await anonymous('post', '/auth/reset-password', reset).expect(400);
    await anonymous('post', '/auth/refresh', { refreshToken: rotated.refreshToken }).expect(401);
    const logged = getData(await anonymous('post', '/auth/login', { email: user.email, password: reset.password }).expect(200));
    await actor(logged.accessToken)('post', '/auth/logout').expect(200);
    await actor(logged.accessToken)('get', '/me').expect(401);
  }, 20000);

  test('grupo, total servidor, sobreposição parcial e adjacência, privacidade, modelo e versões de catálogo', async () => {
    const group = [{ isOwner: true, serviceIds: [service.id, beard.id] },
      { isOwner: false, displayName: 'Dependente', serviceIds: [service.id] }];
    const made = getData(await (await makeBooking(first, start(13), { composition: group, totalPriceCents: 1 })).expect(200)).item;
    expect([made.totalDurationMinutes, made.totalPriceCents, made.endAt]).toEqual([80, 9500, '2026-01-13T17:20:00.000Z']);
    await (await makeBooking(second, start(13, '17:00'))).expect(409);
    await (await makeBooking(second, start(13, '17:20'))).expect(200);
    await second('get', '/appointments/' + made.id).expect(404);
    const publicBoard = getData(await second('get', '/agenda/board?date=2026-01-13').expect(200));
    expect(publicBoard.reservations[0]).toEqual({ startAt: made.startAt, endAt: made.endAt, status: 'OCUPADO' });
    await admin('patch', '/appointments/' + made.id + '/reschedule', { startAt: start(15), expectedVersion: 1 }, randomUUID()).expect(403);
    await admin('post', '/appointments/' + made.id + '/cancel', { expectedVersion: 1 }, randomUUID()).expect(403);
    const model = getData(await first('post', '/templates', { name: 'Família', composition: group }).expect(200));
    await second('get', '/templates/' + model.id).expect(404);
    await second('patch', '/templates/' + model.id, { name: 'Outro' }).expect(404);
    const quoted = getData(await first('post', '/agenda/quote', { composition }).expect(200));
    await admin('patch', '/admin/services/' + service.id, { priceCents: 36.5 }).expect(400);
    await admin('patch', '/admin/services/' + service.id, { priceCents: 4000 }).expect(200);
    await first('post', '/appointments', { composition, startAt: start(15), quoteHash: quoted.quoteHash }, randomUUID())
      .expect(409).expect(res => expect(res.body.error.code).toBe('QUOTE_CHANGED'));
    await admin('patch', '/admin/services/' + beard.id, { active: false }).expect(200);
    await first('post', '/agenda/quote', { composition: group }).expect(409);
    await admin('patch', '/admin/services/' + beard.id, { active: true }).expect(200);
    expect(getData(await first('get', '/appointments/' + made.id).expect(200)).totalPriceCents).toBe(9500);
  });

  test('vinte requisições, dois pools MySQL, uma única reserva e idempotência', async () => {
    const db2 = new PrismaClient({ datasourceUrl: url });
    try {
      const app2 = createApp({ db: db2, clock: () => now, secret, limits: false });
      const quote = getData(await first('post', '/agenda/quote', { composition }).expect(200));
      const body = { composition, startAt: start(14), quoteHash: quote.quoteHash };
      const keys = Array.from({ length: 20 }, () => randomUUID());
      const responses = await Promise.all(keys.map((key, index) =>
        (index % 2 ? actor(token1, app2) : first)('post', '/appointments', body, key)));
      expect(responses.filter(res => res.status === 200)).toHaveLength(1);
      expect(responses.filter(res => res.status === 409 && res.body.error.code === 'SLOT_TAKEN')).toHaveLength(19);
      const index = responses.findIndex(res => res.status === 200);
      const replay = getData(await first('post', '/appointments', body, keys[index]).expect(200));
      expect(replay.item.id).toBe(getData(responses[index]).item.id);
      await first('post', '/appointments', { ...body, startAt: start(15) }, keys[index]).expect(409);
      expect(await db.appointment.count({ where: { startAt: new Date(body.startAt) } })).toBe(1);
    } finally {
      await db2.$disconnect();
    }
  }, 20000);

  test('prazo, versão, corrida com mudança, exceções, pausa, horizonte e cancelamento', async () => {
    const item = getData(await (await makeBooking(first, start(15))).expect(200)).item;
    await (await makeBooking(second, start(15, '14:50'))).expect(409);
    await (await makeBooking(second, start(15, '16:01'))).expect(422);
    await (await makeBooking(second, '2026-08-15T16:00:00Z')).expect(422);
    await admin('post', '/admin/agenda/exceptions', { date: '2026-01-15', windows: [] }).expect(409);
    await admin('post', '/admin/agenda/exceptions', { date: '2026-01-16', windows: [] }).expect(200);
    await (await makeBooking(second, start(16))).expect(409);
    await admin('delete', '/admin/agenda/exceptions/2026-01-16').expect(200);
    tick('2026-01-15T12:00:01Z');
    await first('post', '/appointments/' + item.id + '/cancel', { expectedVersion: 1 }, randomUUID()).expect(409);
    tick('2026-01-15T12:00:00Z');
    const path = '/appointments/' + item.id + '/reschedule';
    const key = randomUUID();
    const body = { expectedVersion: 1, startAt: start(16) };
    const [move, competing] = await Promise.all([first('patch', path, body, key), makeBooking(second, start(16)).then(result => result.response())]);
    expect([move.status, competing.status].sort()).toEqual([200, 409]);
    if (move.status === 200) {
      await first('patch', path, body, key).expect(200);
      expect(await db.appointmentEvent.count({ where: { appointmentId: item.id, kind: 'RESCHEDULED' } })).toBe(1);
    } else {
      expect((await db.appointment.findUniqueOrThrow({ where: { id: item.id } })).startAt).toEqual(new Date(item.startAt));
    }
    const version = move.status === 200 ? 2 : 1;
    await first('post', '/appointments/' + item.id + '/cancel', { expectedVersion: version }, randomUUID()).expect(200);
    expect(await db.appointmentEvent.count({ where: { appointmentId: item.id, kind: 'CANCELLED' } })).toBe(1);
    expect(await db.notification.count({ where: { appointmentId: item.id, kind: { startsWith: 'REMINDER_' }, cancelledAt: null } })).toBe(0);
    tick(clockStart);
  });

  test('faltas, pedido individual, aprovação, presença parcial e correção auditada', async () => {
    for (const [index, day] of [19, 20, 21].entries()) {
      const made = getData(await (await makeBooking(first, start(day))).expect(200));
      expect(made.kind).toBe('appointment');
      const path = '/admin/appointments/' + made.item.id;
      await admin('post', path + '/complete', { expectedVersion: 1 }, randomUUID()).expect(409);
      tick(start(day, '16:00'));
      await admin('post', path + '/no-show', { expectedVersion: 1 }, randomUUID()).expect(409);
      tick(start(day, '16:30'));
      await admin('post', path + '/no-show', { expectedVersion: 1 }, randomUUID()).expect(200);
      expect(await db.notification.count({ where: { kind: 'THIRD_NO_SHOW' } })).toBe(index === 2 ? 2 : 0);
    }
    const group = [...composition, { isOwner: false, displayName: 'Família', serviceIds: [beard.id] }];
    const pending = getData(await (await makeBooking(first, start(22), { composition: group, manualApproval: true })).expect(200));
    expect(pending.kind).toBe('request');
    await (await makeBooking(first, start(23))).expect(409);
    await second('get', '/booking-requests/' + pending.item.id).expect(404);
    expect((await db.appointment.count({ where: { startAt: new Date(start(22)) } }))).toBe(0);
    const path = '/admin/booking-requests/' + pending.item.id + '/approve';
    const accepted = getData(await admin('post', path).expect(200));
    expect(getData(await admin('post', path).expect(200)).appointmentId).toBe(accepted.appointmentId);
    tick(start(22, '16:00'));
    const endpoint = '/admin/appointments/' + accepted.appointmentId;
    await admin('post', endpoint + '/complete', { expectedVersion: 1, attendedPositions: [1] }, randomUUID()).expect(200);
    expect(getData(await first('get', '/me/return-estimate').expect(200))).toMatchObject({ estimate: null, noShows: 3 });
    tick(start(22, '16:50'));
    await admin('post', endpoint + '/correct-attendance', { expectedVersion: 2, target: 'NAO_COMPARECEU', reason: 'Registro corrigido' }, randomUUID()).expect(200);
    await admin('post', endpoint + '/correct-attendance', { expectedVersion: 3, target: 'FINALIZADO',
      attendedPositions: [0], reason: 'Titular confirmado' }, randomUUID()).expect(200);
    expect(getData(await first('get', '/me/return-estimate').expect(200))).toMatchObject({
      estimate: { lastCut: '2026-01-22', intervalDays: 30, nextDate: '2026-02-21' }, noShows: 3,
    });
    expect(await db.appointmentEvent.count({ where: { appointmentId: accepted.appointmentId, kind: 'ATTENDANCE_CORRECTED' } })).toBe(2);
    tick(clockStart);
  });

  test('corridas entre reagendamentos, fechamento e aprovação preservam a agenda', async () => {
    const item = getData(await (await makeBooking(second, start(26))).expect(200)).item;
    const endpoint = '/appointments/' + item.id + '/reschedule';
    const moved = await Promise.all([start(27), start(28)].map(startAt =>
      second('patch', endpoint, { startAt, expectedVersion: 1 }, randomUUID())));
    expect(moved.map(result => result.status).sort()).toEqual([200, 409]);
    expect((await db.appointment.findUniqueOrThrow({ where: { id: item.id } })).version).toBe(2);

    const [closing, reserving] = await Promise.all([
      admin('post', '/admin/agenda/exceptions', { date: '2026-01-29', windows: [] }),
      makeBooking(second, start(29)).then(result => result.response()),
    ]);
    expect([closing.status, reserving.status].sort()).toEqual([200, 409]);

    const pending = getData(await (await makeBooking(first, start(30))).expect(200)).item;
    const [approved, other] = await Promise.all([
      admin('post', '/admin/booking-requests/' + pending.id + '/approve'),
      makeBooking(second, start(30)).then(result => result.response()),
    ]);
    expect([approved.status, other.status].sort()).toEqual([200, 409]);
    if (other.status === 200) {
      await first('post', '/booking-requests/' + pending.id + '/withdraw').expect(200);
    }
    expect(await db.appointment.count({ where: { startAt: new Date(start(30)) } })).toBe(1);

    const expiring = getData(await (await makeBooking(first, start(31))).expect(200)).item;
    tick(start(31));
    await runNotifications({ db, clock: () => now });
    expect(getData(await first('get', '/booking-requests/' + expiring.id).expect(200)).state).toBe('EXPIRADO');
    await admin('post', '/admin/booking-requests/' + expiring.id + '/approve').expect(409);
    tick(clockStart);
  });

  test('preferência de retorno, um evento por ciclo e supressão por pedido de corte', async () => {
    await first('patch', '/me/notification-preferences', { preferredReturnDays: 15 }).expect(200);
    tick('2026-02-06T12:00:00Z');
    const work = () => runNotifications({ db, clock: () => now });
    await work();
    expect(await db.notification.count({ where: { kind: 'RETURN' } })).toBe(0);
    await first('patch', '/me/notification-preferences', { returnOptIn: true }).expect(200);
    const pending = getData(await (await makeBooking(first, '2026-02-09T16:00:00Z')).expect(200)).item;
    await work();
    expect(await db.notification.count({ where: { kind: 'RETURN' } })).toBe(0);
    await first('post', '/booking-requests/' + pending.id + '/withdraw').expect(200);
    await work();
    await work();
    expect(await db.notification.count({ where: { kind: 'RETURN' } })).toBe(1);
    await first('patch', '/me/notification-preferences', { returnOptIn: false }).expect(200);
    expect(getData(await first('get', '/notifications?limit=100').expect(200)).some(item => item.kind === 'RETURN')).toBe(false);
    tick(clockStart);
  });

  test('dois workers, recibo, dispositivo inválido, central privada e exclusão', async () => {
    const account = getData(await first('get', '/me').expect(200));
    await first('post', '/me/push-devices', { installationId: installId, platform: 'android', token: 'ExpoPushToken[test-one]' }).expect(200);
    const send = vi.fn(async () => ({ result: 'OK', ticket: randomUUID() }));
    const receipt = vi.fn(async () => 'UNREGISTERED');
    const run = () => runNotifications({ db, transport: { send, receipt }, clock: () => now, maintenance: false });
    await Promise.all([run(), run()]);
    const sent = await db.delivery.count({ where: { state: 'TICKET' } });
    expect(sent).toBeGreaterThan(0);
    expect(send).toHaveBeenCalledTimes(sent);
    expect(send.mock.calls.every(([message]) => !JSON.stringify(message).includes(account.name))).toBe(true);
    tick(new Date(+now + 16 * 60000));
    await run();
    expect(receipt).toHaveBeenCalledTimes(sent);
    expect((await db.pushDevice.findUniqueOrThrow({ where: { installationId: installId } })).active).toBe(false);
    tick(clockStart);
    const central = getData(await first('get', '/notifications').expect(200));
    expect(central.length).toBeGreaterThan(0);
    await second('get', '/notifications/' + central[0].id).expect(404);
    await second('post', '/notifications/' + central[0].id + '/read').expect(404);
    await first('post', '/notifications/' + central[0].id + '/read').expect(200);
    await first('delete', '/me', { password, confirm: true }).expect(200);
    await first('get', '/me').expect(401);
    expect(await db.appointment.count({ where: { ownerId: account.id } })).toBeGreaterThan(0);
    expect(await db.bookingTemplate.count({ where: { ownerId: account.id } })).toBe(0);
    tick('2026-04-01T12:00:00Z');
    await runNotifications({ db, clock: () => now });
    expect((await db.user.findUniqueOrThrow({ where: { id: account.id } })).name).toBe('Conta excluída');
    expect(await db.appointment.count({ where: { ownerId: account.id } })).toBeGreaterThan(0);
    tick(clockStart);
  }, 20000);
});
