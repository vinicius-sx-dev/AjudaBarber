import { describe, expect, test } from 'vitest';
import {
  canBook, canChange, composition, estimateReturn, localDay, overlaps, ownHaircut, settingsSchema, workingWindows,
} from '../src/core.js';
import { password } from '../src/auth.js';
import { notificationEligible } from '../src/notifications.js';

const time = value => new Date(value);
const now = time('2026-01-12T12:00:00Z');
const settings = { slotMinutes: 5, bookingHorizonDays: 60,
  weekly: [...Array(6).fill([['09:00', '12:00'], ['13:00', '19:00']]), []] };

describe('Regras de agenda', () => {
  test('quatro horas exatas, um segundo antes do limite e horários anteriores', () => {
    expect(canChange(time('2026-01-12T16:00:00Z'), now)).toBe(true);
    expect(canChange(time('2026-01-12T15:59:59Z'), now)).toBe(false);
    expect(canChange(now, now)).toBe(false);
  });
  test('intervalos adjacentes, parciais e cobertos', () => {
    const a = { startAt: 10, endAt: 20 };
    expect(overlaps(a, { startAt: 20, endAt: 30 })).toBe(false);
    expect(overlaps(a, { startAt: 15, endAt: 30 })).toBe(true);
    expect(overlaps(a, { startAt: 5, endAt: 25 })).toBe(true);
  });
  test('fuso da barbearia e exceções substituem o dia', () => {
    expect(localDay(time('2026-01-12T01:00:00Z'))).toBe('2026-01-11');
    expect(workingWindows('2026-01-11', settings)).toEqual([]);
    expect(workingWindows('2026-01-12', settings, { windows: [] })).toEqual([]);
    expect(workingWindows('2026-01-12', settings)[0][0]).toEqual(now);
  });
  test('grade, passado, horizonte, pausas e fim inclusivo da janela', () => {
    const windows = workingWindows('2026-01-12', settings);
    expect(canBook(time('2026-01-12T14:30:00Z'), time('2026-01-12T15:00:00Z'), settings, windows, now)).toBe(true);
    expect(canBook(time('2026-01-12T14:35:00Z'), time('2026-01-12T15:05:00Z'), settings, windows, now)).toBe(false);
    expect(canBook(time('2026-01-12T14:31:00Z'), time('2026-01-12T15:00:00Z'), settings, windows, now)).toBe(false);
    expect(canBook(now, time('2026-01-12T12:30:00Z'), settings, windows, now)).toBe(false);
    const distant = time('2026-05-12T14:30:00Z');
    expect(canBook(distant, time('2026-05-12T15:00:00Z'), settings, workingWindows('2026-05-12', settings), now)).toBe(false);
  });
  test('janelas inválidas e composição sem múltiplos titulares', () => {
    expect(settingsSchema.safeParse({ ...settings, weekly: [[['09:00', '10:00'], ['09:30', '11:00']], [], [], [], [], [], []] }).success).toBe(false);
    const person = { isOwner: true, serviceIds: ['6b319579-ec6e-4e43-9566-f15515df321e'] };
    expect(composition.safeParse([person]).success).toBe(true);
    expect(composition.safeParse([person, person]).success).toBe(false);
    expect(composition.safeParse([{ ...person, serviceIds: [] }]).success).toBe(false);
    expect(password.safeParse('é'.repeat(40)).success).toBe(false);
  });
});

describe('Retorno e avisos', () => {
  test('sem histórico, padrão, mediana, cortes no mesmo dia e preferência', () => {
    const dates = ['2026-01-01', '2026-01-16', '2026-01-31'].map(date => time(date + 'T14:00:00Z'));
    expect(estimateReturn([], 15)).toBeNull();
    expect(estimateReturn([dates[0], dates[0]], null).intervalDays).toBe(30);
    expect(estimateReturn(dates, null)).toEqual({ lastCut: '2026-01-31', intervalDays: 15, nextDate: '2026-02-15' });
    expect(estimateReturn(dates, 21).intervalDays).toBe(21);
    expect(estimateReturn(['2026-01-01', '2026-01-02', '2026-01-03'].map(date => time(date + 'T14:00Z'))).intervalDays).toBe(7);
    expect(estimateReturn(['2024-01-01', '2025-01-02', '2026-01-03'].map(date => time(date + 'T14:00Z'))).intervalDays).toBe(90);
  });
  test('só atendimento de corte do titular presente reinicia ciclo', () => {
    const person = { isOwner: true, attended: true, services: [{ isHaircut: true }] };
    expect(ownHaircut([person], true)).toBe(true);
    expect(ownHaircut([{ ...person, attended: false }], true)).toBe(false);
    expect(ownHaircut([{ ...person, isOwner: false }], true)).toBe(false);
    expect(ownHaircut([{ ...person, services: [{ isHaircut: false }] }], true)).toBe(false);
  });
  test('avisos transacionais da central independem da preferência push', async () => {
    const user = { id: 'user', active: true, preferences: { transactionPush: false } };
    const event = { recipientId: 'user', kind: 'CONFIRMED', scheduleAt: now };
    expect(await notificationEligible(null, event, user, now)).toBe(false);
    expect(await notificationEligible(null, event, user, now, { central: true })).toBe(true);
    expect(await notificationEligible(null, { ...event, kind: 'RETURN' }, user, now, { central: true })).toBe(false);
  });
  test('lembretes observam consentimento, atraso, versão e início', async () => {
    const user = { id: 'user', active: true };
    const event = { recipientId: 'user', kind: 'REMINDER_1', scheduleAt: now, version: 2 };
    const item = { ownerId: 'user', status: 'AGENDADO', startAt: new Date(+now + 3600000), version: 2 };
    const db = { appointment: { findUnique: () => item } };
    expect(await notificationEligible(db, event, user, now)).toBe(true);
    expect(await notificationEligible(db, event, user, new Date(+now + 600001))).toBe(false);
    expect(await notificationEligible(db, { ...event, version: 1 }, user, now)).toBe(false);
    expect(await notificationEligible(db, event, { ...user, preferences: { reminders1h: false } }, now)).toBe(false);
  });
});
