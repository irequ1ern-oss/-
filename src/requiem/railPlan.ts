import { toMinutes } from '../core/time';
import type { Desk, Fields, Change } from './client';

export type Way = 'in' | 'out';
export type Service = {
  number: string;
  departure: string;
  arrival: string;
  overnight: boolean;
};

// Only unambiguous rows can become alarms. Never infer an arrival, date or delay.
export function readServices(text: string): { rows: Service[]; error: string } {
  const rows: Service[] = [];
  const fail = (error: string) => ({ rows: [], error });
  const lines = text.trim().split(/\r?\n/);
  if (lines.length > 100)
    return fail('За один раз можно добавить до 100 рейсов.');
  const used = new Set<string>();
  for (const [i, line] of lines.entries()) {
    if (!line.trim()) continue;
    const tokens = line
      .trim()
      .replace(/№\s*/g, '')
      .split(/[\s→–—,;]+/)
      .filter(Boolean);
    const times = tokens
      .filter((x) => /^(?:[01]?\d|2[0-3]):[0-5]\d$/.test(x))
      .map((x) => x.padStart(5, '0'));
    const number = tokens.find((x) =>
      /^\d{1,8}(?:\/\d{1,8})?[а-яa-z]?$/i.test(x),
    );
    if (tokens.length !== 3 || times.length !== 2 || !number)
      return fail(
        'Строка ' + (i + 1) + ' · нужны номер, отправление и прибытие.',
      );
    const [departure, arrival] = times;
    const length = (toMinutes(arrival) - toMinutes(departure) + 1440) % 1440;
    if (!length || length > 360)
      return fail('Строка ' + (i + 1) + ' · проверь время прибытия.');
    if (used.has(number)) return fail('Номер ' + number + ' повторяется.');
    used.add(number);
    rows.push({ number, departure, arrival, overnight: arrival < departure });
  }
  return { rows, error: '' };
}

export function additionalServices(
  d: Pick<Desk, 'records' | 'date'>,
  way: Way,
  rows: Service[],
): Change[] {
  const existing = new Set(
    d.records
      .filter(
        (r) =>
          r.kind === 'trip' &&
          r.data.date === d.date &&
          r.data.direction === way,
      )
      .map((r) => String(r.data.number)),
  );
  return rows
    .filter((r) => !existing.has(r.number))
    .map((r) => ({
      kind: 'trip',
      id:
        'rail.' +
        d.date +
        '.' +
        way +
        '.' +
        Array.from(r.number, (c) => c.charCodeAt(0).toString(16)).join(''),
      version: 0,
      data: { ...r, date: d.date, direction: way } as Fields,
    }));
}

export function railTiming(
  departure: number,
  access: number | null,
  margin: number,
  boarding: number,
) {
  return {
    leave: access == null ? null : departure - access - margin,
    station: departure - margin,
    board: departure - boarding,
    latest: access == null ? null : departure - access - boarding,
  };
}
