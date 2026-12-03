import bcrypt from 'bcryptjs';
import { db } from '../src/db.js';
import { email, phone, password } from '../src/auth.js';
import { name } from '../src/core.js';
import { lockAgenda } from '../src/agenda.js';

try {
  const { ADMIN_EMAIL, ADMIN_PASSWORD, ADMIN_NAME, ADMIN_PHONE, SEED_DEMO, NODE_ENV } = process.env;
  if (SEED_DEMO === 'true' && NODE_ENV === 'production') throw new Error('O catálogo demonstrativo exige ambiente de desenvolvimento.');
  const input = {
    role: 'ADMIN', email: email.parse(ADMIN_EMAIL), name: name.parse(ADMIN_NAME),
    phone: phone.parse(ADMIN_PHONE), passwordHash: await bcrypt.hash(password.parse(ADMIN_PASSWORD), 12),
  };
  await lockAgenda(db, async tx => {
    const existing = await tx.user.findFirst({ where: { role: 'ADMIN' } });
    if (existing && existing.email !== input.email) throw new Error('Já existe um administrador.');
    if (!existing) await tx.user.create({ data: input });
    if (SEED_DEMO === 'true' && !await tx.service.count()) {
      await tx.service.createMany({ data: [
        ['Corte social', 30, 3500, true], ['Degradê', 40, 4500, true],
        ['Barba', 20, 2500, false], ['Pigmentação', 25, 3000, false],
        ['Acabamento', 10, 1500, false], ['Sobrancelha', 10, 1000, false],
      ].map(([name, durationMinutes, priceCents, isHaircut]) => ({
        name, durationMinutes, priceCents, isHaircut, category: isHaircut ? 'Corte' : 'Complemento',
      })) });
      const workday = [['09:00', '12:00'], ['13:00', '19:00']];
      const settings = await tx.agendaSettings.findUniqueOrThrow({ where: { id: 1 } });
      if (settings.weekly.every(windows => !windows.length)) await tx.agendaSettings.update({
        where: { id: 1 }, data: { weekly: [...Array(6).fill(workday), []] },
      });
    }
  });
  console.log('Administrador inicializado.');
} finally {
  await db.$disconnect();
}
