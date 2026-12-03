import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { rateLimit } from 'express-rate-limit';
import { z, ZodError } from 'zod';
import { mountAuth } from './auth.js';
import {
  appointmentView, attendance, board, changeBooking, createBooking, decideRequest, expireRequests,
  getAppointment, idempotent, lockAgenda, noShows, quote, returnEstimate, verifySchedule,
} from './agenda.js';
import {
  ApiError, composition, day, defaultPreferences, duration, id, instant, localDay, name,
  preferencesSchema, requireRule, settingsSchema, windows,
} from './core.js';
import { notificationEligible } from './notifications.js';

const service = z.object({
  name, description: z.string().max(180).nullable().optional(), durationMinutes: duration,
  priceCents: z.number().int().min(0).max(10000000), category: name, isHaircut: z.boolean(), active: z.boolean().optional(),
});
const template = z.object({ name, composition });
const version = z.object({ expectedVersion: z.number().int().positive() });
const attendanceSchema = version.extend({ attendedPositions: z.array(z.number().int().min(0).max(5)).max(6).optional() });
const booking = z.object({
  ownerId: id.optional(), composition, startAt: instant, quoteHash: z.string().regex(/^[a-f0-9]{64}$/),
  manualApproval: z.boolean().optional(),
});
const optionalReason = z.string().trim().min(1).max(180);
const paging = z.object({ page: z.coerce.number().int().min(1).max(10000).default(1), limit: z.coerce.number().int().min(1).max(100).default(30) });
const pagination = values => {
  const { page, limit } = paging.parse(values);
  return { skip: (page - 1) * limit, take: limit };
};

export function createApp({ db, secret, mailer, clock = () => new Date(), allowedOrigin, production = false, trustProxy = false, limits = true }) {
  if (!secret || secret.length < 32) throw new Error('Configure JWT_SECRET com pelo menos 32 caracteres.');
  const app = express();
  const api = express.Router();
  app.disable('x-powered-by');
  if (trustProxy) app.set('trust proxy', trustProxy);
  app.use(helmet(), cors({ origin: allowedOrigin ?? false }), express.json({ limit: '32kb' }));
  if (production) app.use((req, res, next) => {
    requireRule(req.secure || req.path === '/api/v1/health', 403, 'HTTPS_REQUIRED', 'Use uma conexão HTTPS.');
    next();
  });
  app.use('/api/v1', api);
  const send = handler => async (req, res) => res.json({ data: await handler(req) });
  const admin = (req, res, next) => {
    requireRule(req.user.role === 'ADMIN', 403, 'FORBIDDEN', 'Ação exclusiva do administrador.');
    next();
  };
  const client = (req, res, next) => {
    requireRule(req.user.role === 'CLIENT', 403, 'FORBIDDEN', 'Ação exclusiva do cliente.');
    next();
  };
  const transaction = work => lockAgenda(db, work);
  const mutate = handler => send(req => transaction(async tx => {
    const user = await tx.user.findFirst({ where: { id: req.user.id, active: true } });
    requireRule(user, 401, 'UNAUTHORIZED', 'Sessão inválida.');
    return handler(tx, req, user, clock());
  }));
  const keyed = (operation, schema, handler) => mutate(async (tx, req, user, now) => {
    const key = z.string().min(8).max(100).parse(req.get('Idempotency-Key'));
    const body = schema.parse(req.body);
    const target = req.params.id === undefined ? undefined : id.parse(req.params.id);
    return idempotent(tx, user, operation, key, { target, body }, now, () => handler(tx, user, body, now, target));
  });
  const limiter = (limit, windowMs) => limits ? rateLimit({ limit, windowMs, standardHeaders: 'draft-8',
    legacyHeaders: false, handler: (_req, res) => res.status(429).json({ error: { code: 'RATE_LIMIT', message: 'Tente novamente mais tarde.' } }),
  }) : (_req, _res, next) => next();

  api.get('/health', send(async () => {
    await db.$queryRaw`SELECT 1`;
    return { status: 'ok' };
  }));
  mountAuth(api, { db, secret, clock, mailer, authLimit: limiter(30, 15 * 60000), agendaTransaction: transaction });

  api.get('/services', send(req => db.service.findMany({
    where: req.user.role === 'ADMIN' && req.query.all === 'true' ? {} : { active: true }, orderBy: { name: 'asc' },
  })));
  api.post('/admin/services', admin, mutate((tx, req) => tx.service.create({ data: service.parse(req.body) })));
  api.patch('/admin/services/:id', admin, mutate((tx, req) => tx.service.update({
    where: { id: id.parse(req.params.id) }, data: service.partial().parse(req.body),
  })));

  api.get('/admin/agenda/settings', admin, send(() => db.agendaSettings.findUniqueOrThrow({ where: { id: 1 } })));
  api.patch('/admin/agenda/settings', admin, mutate(async (tx, req, user, now) => {
    const data = settingsSchema.parse(req.body);
    await verifySchedule(tx, data, now);
    return tx.agendaSettings.update({ where: { id: 1 }, data });
  }));
  api.get('/admin/agenda/exceptions', admin, send(req => db.dateException.findMany({
    where: { date: { gte: localDay(clock()) } }, orderBy: { date: 'asc' }, ...pagination(req.query),
  })));
  api.post('/admin/agenda/exceptions', admin, mutate(async (tx, req, user, now) => {
    const data = z.object({ date: day, windows }).parse(req.body);
    requireRule(data.date >= localDay(now), 422, 'INVALID_DATE', 'Informe uma data atual ou futura.');
    await verifySchedule(tx, await tx.agendaSettings.findUniqueOrThrow({ where: { id: 1 } }), now, data);
    return tx.dateException.upsert({ where: { date: data.date }, create: data, update: { windows: data.windows } });
  }));
  api.delete('/admin/agenda/exceptions/:date', admin, mutate(async (tx, req, user, now) => {
    const date = day.parse(req.params.date);
    requireRule(date >= localDay(now), 422, 'INVALID_DATE', 'Informe uma data atual ou futura.');
    await verifySchedule(tx, await tx.agendaSettings.findUniqueOrThrow({ where: { id: 1 } }), now, { date, windows: null });
    await tx.dateException.delete({ where: { date } });
    return true;
  }));

  api.post('/agenda/quote', send(req => quote(db, composition.parse(req.body.composition))));
  const getBoard = req => {
    const query = z.object({ date: day, durationMinutes: z.coerce.number().pipe(duration).optional(), rescheduleId: id.optional() }).parse(req.query);
    return board(db, query.date, req.user, query.durationMinutes, clock(), query.rescheduleId);
  };
  api.get('/agenda/board', send(getBoard));
  api.get('/agenda/availability', send(async req => ({ available: (await getBoard(req)).available })));
  api.post('/appointments', limiter(45, 60000), keyed('create', booking, createBooking));
  api.get('/appointments', send(async req => {
    const ownerId = req.user.role === 'CLIENT' ? req.user.id : req.query.ownerId ? id.parse(req.query.ownerId) : undefined;
    const items = await db.appointment.findMany({ where: { ownerId, ...(req.query.upcoming === 'true' ? { status: 'AGENDADO', startAt: { gte: clock() } } : {}) },
      orderBy: { startAt: req.query.upcoming === 'true' ? 'asc' : 'desc' },
      include: { owner: { select: { name: true } } }, ...pagination(req.query),
    });
    return items.map(item => appointmentView(item, req.user, clock()));
  }));
  api.get('/appointments/:id', send(async req => appointmentView(await getAppointment(db, req.user, id.parse(req.params.id)), req.user, clock())));
  api.patch('/appointments/:id/reschedule', client, keyed('reschedule', version.extend({ startAt: instant }),
    (tx, user, body, now, target) => changeBooking(tx, user, target, body, 'RESCHEDULED', now)));
  api.post('/appointments/:id/cancel', client, keyed('cancel', version,
    (tx, user, body, now, target) => changeBooking(tx, user, target, body, 'CANCELLED', now)));
  for (const action of ['complete', 'no-show', 'correct-attendance']) {
    const schema = action === 'correct-attendance' ? attendanceSchema.extend({
      reason: optionalReason, target: z.enum(['FINALIZADO', 'NAO_COMPARECEU']),
    }) : attendanceSchema;
    api.post(`/admin/appointments/:id/${action}`, admin, keyed(action, schema,
      (tx, user, body, now, target) => attendance(tx, user, target, body, action, now)));
  }

  const requestScope = user => user.role === 'ADMIN' ? {} : { ownerId: user.id };
  api.get('/booking-requests', mutate(async (tx, req, user, now) => {
    await expireRequests(tx, now, requestScope(user).ownerId);
    return tx.bookingRequest.findMany({ where: { ...requestScope(user), ...(req.query.pending === 'true' ? { state: 'PENDENTE' } : {}) }, orderBy: { startAt: 'desc' },
      include: { owner: { select: { name: true } } }, ...pagination(req.query) });
  }));
  api.get('/booking-requests/:id', mutate(async (tx, req, user, now) => {
    await expireRequests(tx, now, requestScope(user).ownerId);
    return tx.bookingRequest.findFirstOrThrow({ where: { id: id.parse(req.params.id), ...requestScope(user) },
      include: { owner: { select: { name: true } } },
    });
  }));
  for (const [path, role, state] of [
    ['/booking-requests/:id/withdraw', client, 'RETIRADO'],
    ['/admin/booking-requests/:id/approve', admin, 'APROVADO'],
    ['/admin/booking-requests/:id/reject', admin, 'RECUSADO'],
  ]) api.post(path, role, mutate((tx, req, user, now) =>
    decideRequest(tx, user, id.parse(req.params.id), state, optionalReason.optional().parse(req.body?.reason), now)));

  api.get('/templates', client, send(req => db.bookingTemplate.findMany({
    where: { ownerId: req.user.id }, orderBy: { name: 'asc' }, ...pagination(req.query),
  })));
  api.post('/templates', client, mutate((tx, req, user) => tx.bookingTemplate.create({
    data: { ...template.parse(req.body), ownerId: user.id },
  })));
  const ownedTemplate = req => ({ id: id.parse(req.params.id), ownerId: req.user.id });
  api.get('/templates/:id', client, send(req => db.bookingTemplate.findUniqueOrThrow({ where: ownedTemplate(req) })));
  api.patch('/templates/:id', client, mutate((tx, req) => tx.bookingTemplate.update({
    where: ownedTemplate(req), data: template.partial().parse(req.body),
  })));
  api.delete('/templates/:id', client, mutate(async (tx, req) => {
    await tx.bookingTemplate.delete({ where: ownedTemplate(req) });
    return true;
  }));

  const customerFields = { id: true, name: true, phone: true, active: true,
    _count: { select: { reservations: { where: { status: 'NAO_COMPARECEU' } } } } };
  api.get('/admin/customers', admin, send(req => db.user.findMany({
    where: { role: 'CLIENT', name: { contains: z.string().max(100).optional().parse(req.query.search) } },
    select: customerFields, orderBy: { name: 'asc' }, ...pagination(req.query),
  })));
  api.get('/admin/customers/:id', admin, send(req => db.user.findFirstOrThrow({
    where: { id: id.parse(req.params.id), role: 'CLIENT' }, select: customerFields,
  })));
  api.get('/me/return-estimate', client, send(async req => ({
    estimate: await returnEstimate(db, req.user), noShows: await noShows(db, req.user.id),
  })));
  api.get('/me/notification-preferences', send(req => ({ ...defaultPreferences, ...req.user.preferences })));
  api.patch('/me/notification-preferences', mutate(async (tx, req, user, now) => {
    const patch = preferencesSchema.parse(req.body);
    const previous = { ...defaultPreferences, ...user.preferences };
    const preferences = { ...previous, ...patch };
    if (preferences.returnOptIn !== previous.returnOptIn) preferences.returnConsentAt = now.toISOString();
    await tx.user.update({ where: { id: user.id }, data: { preferences } });
    return preferences;
  }));
  api.post('/me/push-devices', mutate(async (tx, req, user) => {
    const input = z.object({ installationId: id, platform: z.enum(['android', 'ios']),
      token: z.string().max(191).regex(/^(Expo(nent)?PushToken)\[[\w-]+\]$/),
    }).parse(req.body);
    requireRule(input.installationId === req.session.installationId, 403, 'FORBIDDEN', 'Instalação não vinculada à sessão.');
    const previous = await tx.pushDevice.findUnique({ where: { token: input.token } });
    if (previous && previous.installationId !== input.installationId) {
      await tx.pushDevice.update({ where: { id: previous.id }, data: {
        active: false, token: `revoked:${previous.id}`,
      } });
    }
    const data = { ...input, userId: user.id, active: true };
    const device = await tx.pushDevice.upsert({ where: { installationId: input.installationId }, create: data, update: data });
    return { id: device.id };
  }));
  api.delete('/me/push-devices/:id', send(async req => {
    await db.pushDevice.updateMany({ where: { id: id.parse(req.params.id), userId: req.user.id }, data: { active: false } });
    return true;
  }));

  api.get('/notifications', send(async req => {
    const items = await db.notification.findMany({
      where: { recipientId: req.user.id, scheduleAt: { lte: clock() }, cancelledAt: null },
      orderBy: { scheduleAt: 'desc' }, ...pagination(req.query),
    });
    const visible = await Promise.all(items.map(async item =>
      await notificationEligible(db, item, req.user, clock(), { central: true }) ? item : null));
    return visible.filter(Boolean);
  }));
  api.get('/notifications/:id', send(async req => {
    const item = await db.notification.findFirst({
      where: { id: id.parse(req.params.id), recipientId: req.user.id },
    });
    requireRule(item && await notificationEligible(db, item, req.user, clock(), { central: true }),
      404, 'NOT_FOUND', 'Aviso não encontrado.');
    return item;
  }));
  api.post('/notifications/read-all', send(async req => {
    await db.notification.updateMany({ where: { recipientId: req.user.id, readAt: null, scheduleAt: { lte: clock() } },
      data: { readAt: clock() } });
    return true;
  }));
  api.post('/notifications/:id/read', send(async req => {
    const updated = await db.notification.updateMany({
      where: { id: id.parse(req.params.id), recipientId: req.user.id, scheduleAt: { lte: clock() } }, data: { readAt: clock() },
    });
    requireRule(updated.count, 404, 'NOT_FOUND', 'Aviso não encontrado.');
    return true;
  }));

  app.use((_req, res) => res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Rota não encontrada.' } }));
  app.use((error, _req, res, _next) => {
    if (error instanceof ApiError) return res.status(error.status).json({ error: { code: error.code, message: error.message } });
    if (error instanceof ZodError || error.type === 'entity.parse.failed' || error.type === 'entity.too.large') {
      return res.status(error.type === 'entity.too.large' ? 413 : 400).json({
        error: { code: 'VALIDATION', message: 'Confira os campos informados.',
          details: error.issues?.map(({ path, message }) => ({ path, message })) },
      });
    }
    if (error.code === 'P2002') return res.status(409).json({ error: { code: 'DUPLICATE', message: 'Registro já existente.' } });
    if (error.code === 'P2025') return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Registro não encontrado.' } });
    console.error('Falha interna na API', error.code ?? error.name);
    return res.status(500).json({ error: { code: 'INTERNAL', message: 'Falha interna. Tente novamente.' } });
  });
  return app;
}
