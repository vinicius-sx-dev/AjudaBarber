import { setTimeout } from 'node:timers/promises';
import { db } from './db.js';
import { expoTransport, runNotifications } from './notifications.js';

const transport = process.env.EXPO_PUSH_ENABLED === 'true' ? expoTransport(process.env.EXPO_ACCESS_TOKEN) : null;
if (!transport) console.warn('Push indisponível. A central e a manutenção continuam ativas.');
let stopped = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { stopped = true; });
let nextMaintenance = 0;
while (!stopped) {
  try {
    const maintenance = Date.now() >= nextMaintenance;
    await runNotifications({ db, transport, maintenance });
    if (maintenance) nextMaintenance = Date.now() + 60000;
  } catch (error) {
    console.error('Falha no ciclo de notificações', error.code ?? error.name);
  }
  if (!stopped) await setTimeout(30000);
}
await db.$disconnect();
