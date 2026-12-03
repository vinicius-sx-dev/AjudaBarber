import { createApp } from './app.js';
import { smtpMailer } from './auth.js';
import { db } from './db.js';

const env = process.env;
const mailer = smtpMailer(env);
if (!mailer) console.warn('SMTP indisponível. Configure SMTP_URL, SMTP_FROM e RESET_URL.');
const app = createApp({
  db, mailer, secret: env.JWT_SECRET, allowedOrigin: env.CORS_ORIGIN,
  production: env.NODE_ENV === 'production', trustProxy: env.TRUST_PROXY_HOPS ? Number(env.TRUST_PROXY_HOPS) : false,
});
const server = app.listen(Number(env.PORT || 4000), env.BIND_HOST || '0.0.0.0', () => console.log('API AjudaBarber iniciada.'));
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => server.close(() => db.$disconnect()));
