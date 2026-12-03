import { createHash } from 'node:crypto';
import { DateTime } from 'luxon';
import { z } from 'zod';

export const zone = 'America/Sao_Paulo';
export const minute = 60000;
export const fourHours = 240 * minute;
export const hash = value => createHash('sha256').update(value).digest('hex');
export const local = date => DateTime.fromJSDate(date, { zone });
export const localDay = date => local(date).toISODate();

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    Object.assign(this, { status, code });
  }
}

export function requireRule(condition, status, code, message) {
  if (!condition) throw new ApiError(status, code, message);
}

export const id = z.uuid();
export const name = z.string().trim().min(1).max(100);
export const participant = z.object({
  displayName: name.optional(),
  isOwner: z.boolean(),
  serviceIds: z.array(id).min(1).max(10),
});
export const composition = z.array(participant).min(1).max(6)
  .refine(people => people.filter(person => person.isOwner).length <= 1, 'Use no máximo um titular.');
export const instant = z.iso.datetime({ offset: true }).transform(value => new Date(value));
export const day = z.iso.date();
export const duration = z.number().int().min(1).max(1440);
const time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/);
export const windows = z.array(z.tuple([time, time])).max(12).refine(items =>
  items.every(([start, end], i) => start < end && (!i || items[i - 1][1] <= start)),
'Informe intervalos ordenados e sem sobreposição.');
export const settingsSchema = z.object({
  slotMinutes: z.number().int().min(1).max(60),
  bookingHorizonDays: z.number().int().min(1).max(365),
  weekly: z.array(windows).length(7),
});

function minuteOfDay(time) {
  const [hours, minutes] = time.split(':').map(Number);
  return hours * 60 + minutes;
}

export function workingWindows(date, settings, exception) {
  const start = DateTime.fromISO(date, { zone }).startOf('day');
  return (exception?.windows ?? settings.weekly[start.weekday - 1]).map(([from, to]) => [
    start.plus({ minutes: minuteOfDay(from) }).toJSDate(),
    start.plus({ minutes: minuteOfDay(to) }).toJSDate(),
  ]);
}

export function overlaps(a, b) {
  return a.startAt < b.endAt && a.endAt > b.startAt;
}

export function fits(startAt, endAt, windows) {
  return windows.some(([from, to]) => startAt >= from && endAt <= to);
}

export function canChange(startAt, now) {
  return startAt - now >= fourHours;
}

export function eligibleStart(startAt, settings, now) {
  const time = local(startAt);
  return startAt > now && time.toISODate() <= local(now).plus({ days: settings.bookingHorizonDays }).toISODate()
    && !time.second && !time.millisecond && (time.hour * 60 + time.minute) % settings.slotMinutes === 0;
}

export function canBook(startAt, endAt, settings, windows, now) {
  return eligibleStart(startAt, settings, now) && fits(startAt, endAt, windows);
}

export function estimateReturn(dates, preferredDays) {
  const days = [...new Set(dates.map(localDay))].sort().slice(-6);
  if (!days.length) return null;
  const lastCut = days.at(-1);
  let intervalDays = preferredDays ?? 30;
  if (!preferredDays && days.length >= 3) {
    const intervals = days.slice(1).map((date, index) =>
      DateTime.fromISO(date, { zone }).diff(DateTime.fromISO(days[index], { zone }), 'days').days)
      .sort((a, b) => a - b);
    const middle = (intervals.length - 1) / 2;
    intervalDays = Math.max(7, Math.min(90, Math.round(
      (intervals[Math.floor(middle)] + intervals[Math.ceil(middle)]) / 2)));
  }
  return { lastCut, intervalDays, nextDate: DateTime.fromISO(lastCut, { zone }).plus({ days: intervalDays }).toISODate() };
}

export function ownHaircut(snapshot, requireAttendance = false) {
  return snapshot.some(person => person.isOwner && (!requireAttendance || person.attended)
    && person.services.some(service => service.isHaircut));
}

export const defaultPreferences = {
  transactionPush: true, reminders24h: true, reminders3h: true, reminders1h: true,
  returnOptIn: false, preferredReturnDays: null, returnConsentAt: null,
};

export const preferencesSchema = z.object({
  transactionPush: z.boolean(), reminders24h: z.boolean(), reminders3h: z.boolean(), reminders1h: z.boolean(),
  returnOptIn: z.boolean(), preferredReturnDays: z.number().int().min(7).max(90).nullable(),
}).partial();
