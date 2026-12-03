import { randomBytes } from 'node:crypto';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import nodemailer from 'nodemailer';
import { z } from 'zod';
import { hash, id, name, requireRule } from './core.js';

export const email = z.email().max(191).transform(value => value.toLowerCase());
export const phone = z.string().trim().regex(/^\+?[\d\s()-]{8,25}$/).refine(value => value.replace(/\D/g, '').length >= 8);
export const password = z.string().min(8).refine(value => Buffer.byteLength(value) <= 72, 'Use no máximo 72 bytes.');
const suppliedPassword = z.string().min(1).max(72).refine(value => Buffer.byteLength(value) <= 72);
const opaque = z.string().regex(/^[a-f0-9]{64}$/);
const installation = id.optional();
const randomToken = () => randomBytes(32).toString('hex');
const dummyHash = bcrypt.hashSync(randomToken(), 12);
const userView = ({ id, role, name, email, phone, active }) => ({ id, role, name, email, phone, active });
const unauthorized = () => requireRule(false, 401, 'UNAUTHORIZED', 'Sessão ou credenciais inválidas.');

export function smtpMailer(env) {
  if (!env.SMTP_URL || !env.SMTP_FROM || !env.RESET_URL) return null;
  const smtp = nodemailer.createTransport(env.SMTP_URL);
  return async (to, token) => {
    const url = new URL(env.RESET_URL);
    url.searchParams.set('token', token);
    await smtp.sendMail({ from: env.SMTP_FROM, to, subject: 'Redefinição de senha do AjudaBarber',
      text: `Abra ${url} ou cole este código no aplicativo: ${token}\nO código vence em 30 minutos.` });
  };
}

export function mountAuth(router, { db, clock, secret, authLimit, mailer, agendaTransaction }) {
  const access = (userId, sessionId) => jwt.sign({ sid: sessionId, iat: Math.floor(+clock() / 1000) },
    secret, { algorithm: 'HS256', subject: userId, issuer: 'ajudabarber', expiresIn: '15m' });

  async function createSession(tx, user, installationId) {
    const refreshToken = randomToken();
    const session = await tx.session.create({ data: {
      userId: user.id, tokenHash: hash(refreshToken), installationId, expiresAt: new Date(+clock() + 30 * 86400000),
    } });
    if (installationId) await tx.pushDevice.updateMany({
      where: { installationId, userId: { not: user.id } }, data: { active: false },
    });
    return { accessToken: access(user.id, session.id), refreshToken, user: userView(user) };
  }

  router.post('/auth/register', authLimit, async (req, res) => {
    const data = z.object({ name, email, phone, password, installationId: installation }).parse(req.body);
    const passwordHash = await bcrypt.hash(data.password, 12);
    const result = await db.$transaction(async tx => {
      const user = await tx.user.create({ data: { name: data.name, email: data.email, phone: data.phone, passwordHash } });
      return createSession(tx, user, data.installationId);
    });
    res.status(201).json({ data: result });
  });

  router.post('/auth/login', authLimit, async (req, res) => {
    const credentials = z.object({ email, password: suppliedPassword, installationId: installation }).parse(req.body);
    const user = await db.user.findUnique({ where: { email: credentials.email } });
    const valid = await bcrypt.compare(credentials.password, user?.passwordHash ?? dummyHash);
    if (!valid || !user?.active) unauthorized();
    const data = await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${user.id} FOR UPDATE`;
      const current = await tx.user.findUniqueOrThrow({ where: { id: user.id } });
      if (!current.active || current.passwordHash !== user.passwordHash) unauthorized();
      return createSession(tx, current, credentials.installationId);
    });
    res.json({ data });
  });

  router.post('/auth/refresh', authLimit, async (req, res) => {
    const { refreshToken } = z.object({ refreshToken: opaque }).parse(req.body);
    const data = await db.$transaction(async tx => {
      const session = await tx.session.findUnique({ where: { tokenHash: hash(refreshToken) }, include: { user: true } });
      if (!session?.user.active) unauthorized();
      const next = randomToken();
      const updated = await tx.session.updateMany({ where: {
        id: session.id, tokenHash: hash(refreshToken), revokedAt: null, expiresAt: { gt: clock() },
      }, data: { tokenHash: hash(next) } });
      if (!updated.count) unauthorized();
      return { accessToken: access(session.userId, session.id), refreshToken: next, user: userView(session.user) };
    });
    res.json({ data });
  });

  router.post('/auth/forgot-password', authLimit, async (req, res) => {
    const input = z.object({ email }).parse(req.body);
    const user = await db.user.findUnique({ where: { email: input.email } });
    if (user?.active && mailer) {
      const token = randomToken();
      await db.passwordReset.create({ data: {
        userId: user.id, tokenHash: hash(token), expiresAt: new Date(+clock() + 30 * 60000),
      } });
      void mailer(user.email, token).catch(() => console.error('Falha ao enviar recuperação de senha por SMTP.'));
    }
    res.json({ data: { message: 'Se a conta estiver cadastrada, você receberá instruções por e-mail.' } });
  });

  router.post('/auth/reset-password', authLimit, async (req, res) => {
    const { token, password: next } = z.object({ token: opaque, password }).parse(req.body);
    const reset = await db.passwordReset.findUnique({ where: { tokenHash: hash(token) } });
    requireRule(reset, 400, 'INVALID_RESET', 'Código inválido ou expirado.');
    const passwordHash = await bcrypt.hash(next, 12);
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${reset.userId} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: reset.userId } });
      const valid = await tx.passwordReset.updateMany({ where: {
        id: reset.id, consumedAt: null, expiresAt: { gt: clock() },
      }, data: { consumedAt: clock() } });
      requireRule(user.active && valid.count, 400, 'INVALID_RESET', 'Código inválido ou expirado.');
      await invalidate(tx, user.id, clock(), passwordHash);
    });
    res.json({ data: true });
  });

  router.use(async (req, res, next) => {
    let claims;
    try {
      const token = req.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
      claims = jwt.verify(token, secret, { algorithms: ['HS256'], issuer: 'ajudabarber', clockTimestamp: Math.floor(+clock() / 1000) });
    } catch {
      unauthorized();
    }
    const session = await db.session.findFirst({
      where: { id: claims.sid, userId: claims.sub, revokedAt: null, expiresAt: { gt: clock() }, user: { active: true } },
      include: { user: true },
    });
    if (!session) unauthorized();
    req.session = session;
    req.user = session.user;
    next();
  });

  router.post('/auth/logout', async (req, res) => {
    const { id, installationId, userId } = req.session;
    await db.$transaction(async tx => {
      await tx.session.update({ where: { id }, data: { revokedAt: clock() } });
      if (installationId) await tx.pushDevice.updateMany({ where: { userId, installationId }, data: { active: false } });
    });
    res.json({ data: true });
  });

  router.get('/me', (req, res) => res.json({ data: userView(req.user) }));
  router.patch('/me', async (req, res) => {
    const data = z.object({ name, phone, email }).partial().parse(req.body);
    res.json({ data: userView(await db.user.update({ where: { id: req.user.id, active: true }, data })) });
  });

  router.post('/me/change-password', authLimit, async (req, res) => {
    const input = z.object({ currentPassword: suppliedPassword, password }).parse(req.body);
    if (!await bcrypt.compare(input.currentPassword, req.user.passwordHash)) unauthorized();
    const passwordHash = await bcrypt.hash(input.password, 12);
    await db.$transaction(async tx => {
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${req.user.id} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: req.user.id } });
      if (!user.active || user.passwordHash !== req.user.passwordHash) unauthorized();
      await invalidate(tx, user.id, clock(), passwordHash);
    });
    res.json({ data: true });
  });

  router.delete('/me', authLimit, async (req, res) => {
    const input = z.object({ password: suppliedPassword, confirm: z.literal(true) }).parse(req.body);
    requireRule(req.user.role === 'CLIENT', 403, 'FORBIDDEN', 'A conta administrativa é gerenciada pelo operador.');
    if (!await bcrypt.compare(input.password, req.user.passwordHash)) unauthorized();
    await agendaTransaction(async tx => {
      const userId = req.user.id;
      await tx.$queryRaw`SELECT id FROM User WHERE id = ${userId} FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id: userId } });
      if (!user.active || user.passwordHash !== req.user.passwordHash) unauthorized();
      await tx.user.update({ where: { id: userId }, data: { active: false, deletionAt: clock(), preferences: {} } });
      await invalidate(tx, userId, clock(), 'deleted');
      await tx.bookingTemplate.deleteMany({ where: { ownerId: userId } });
      await tx.bookingRequest.updateMany({
        where: { ownerId: userId, state: 'PENDENTE' }, data: { state: 'RETIRADO', decisionAt: clock() },
      });
    });
    res.json({ data: true });
  });
}

async function invalidate(tx, userId, now, passwordHash) {
  await tx.user.update({ where: { id: userId }, data: { passwordHash } });
  await tx.session.updateMany({ where: { userId, revokedAt: null }, data: { revokedAt: now } });
  await tx.passwordReset.updateMany({ where: { userId, consumedAt: null }, data: { consumedAt: now } });
  await tx.pushDevice.updateMany({ where: { userId }, data: { active: false } });
}
