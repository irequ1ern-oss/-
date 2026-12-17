import { describe, expect, it } from 'vitest';
import { nextConnection } from './HomeJourney';
import { layout } from './Desk';
import type { Desk, Entry, Fields } from './client';

const date = '2026-12-17';
function record(kind: string, data: Fields): Entry {
  return { kind, id: kind, version: 1, updated: '', data };
}
const trip = (extra: Fields = {}) =>
  record('trip', {
    date,
    direction: 'out',
    number: '1',
    departure: '17:30',
    arrival: '18:30',
    ...extra,
  });
describe('Home connections', () => {
  it('respects the boarding cutoff when the comfortable departure has passed', () => {
    const schedule = { date, records: [trip()] };
    expect(nextConnection(schedule, 980)).toMatchObject({
      leave: 990,
      latest: 995,
      home: null,
    });
    expect(nextConnection(schedule, 994)?.leave).toBe(994);
    expect(nextConnection(schedule, 995)?.leave).toBe(995);
    expect(nextConnection(schedule, 996)).toBeUndefined();
  });
  it('uses the earliest reachable uncancelled outbound service for the day', () => {
    const records = [
      trip({ number: 'late', departure: '18:00' }),
      trip({ cancelled: true }),
      trip({ direction: 'in' }),
      trip({ date: '2026-12-18' }),
      trip({ departure: '17:10' }),
      trip({ number: 'ok', delay: 10 }),
    ];
    expect(nextConnection({ date, records }, 990)).toMatchObject({
      number: 'ok',
      dep: 1060,
      leave: 1000,
      arr: 1120,
    });
  });
  it('includes the last mile and delay after midnight', () => {
    const records = [
      record('commute', { mode: 'scheduled' }),
      record('travel', {
        metro: 12,
        walk: 8,
        boarding: 5,
        cushion: 10,
        last_mile: 12,
      }),
      trip({
        departure: '23:55',
        arrival: '00:55',
        overnight: true,
        delay: 10,
      }),
    ];
    expect(nextConnection({ date, records }, 1350)).toMatchObject({
      leave: 1415,
      latest: 1420,
      arr: 1505,
      home: 1517,
    });
  });
});
it('keeps saved card choices while retiring plan and tomorrow', () => {
  const records = [
    record('layout', {
      order: ['plan', 'risks', 'tomorrow', 'travel'],
      hidden: ['tasks', 'plan'],
      wide: ['travel', 'tomorrow'],
    }),
  ];
  expect(layout({ records } as Desk)).toMatchObject({
    order: ['risks', 'travel', 'bells', 'tasks'],
    hidden: ['tasks'],
    wide: ['travel'],
  });
});
