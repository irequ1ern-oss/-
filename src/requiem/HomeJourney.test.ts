import { describe, expect, it } from 'vitest';
import { stopsFor } from './RouteLine';
import { nextConnection, duration, inboundLeave } from './HomeJourney';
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
it('keeps saved card choices while retiring tasks, plan and tomorrow', () => {
  const records = [
    record('layout', {
      order: ['plan', 'risks', 'tomorrow', 'travel'],
      hidden: ['tasks', 'plan'],
      wide: ['travel', 'tomorrow'],
    }),
  ];
  expect(layout({ records } as Desk)).toMatchObject({
    order: ['risks', 'travel', 'bells'],
    hidden: [],
    wide: ['travel'],
  });
});

describe('Route previews', () => {
  const transfers = record('travel', {
    walk: 12,
    metro: 28,
    cushion: 20,
    boarding: 15,
    last_mile: 12,
  });
  it('keeps the itinerary chronological when the comfortable departure is already gone', () => {
    const d = { date, records: [transfers, trip()] };
    const t = nextConnection(d, 995)!;
    const train = { ...t, leave: 990, tight: true, wait: 15 };
    expect(stopsFor(d, train, 995).map((s) => s.at)).toEqual([
      995, 1035, 1050, 1110, 1122,
    ]);
  });
  it('keeps the new day on arrival and omits the last leg when unknown', () => {
    const d = {
      date,
      records: [
        trip({
          departure: '23:55',
          arrival: '01:25',
          overnight: true,
          delay: 5,
        }),
      ],
    };
    const train = { ...nextConnection(d, 1320)!, tight: false, wait: 120 };
    const stops = stopsFor(d, train, 1320);
    expect(stops.at(-1)?.at).toEqual(1530);
    expect(stops).toHaveLength(4);
  });
  it('uses the last inbound train that reaches class, with delay and boarding time', () => {
    const records = [
      transfers,
      trip({ direction: 'in', departure: '06:00', arrival: '07:40' }),
      trip({ direction: 'in', departure: '06:30', arrival: '08:15', delay: 5 }),
      trip({ direction: 'in', departure: '07:00', arrival: '08:21' }),
      trip({
        direction: 'in',
        departure: '07:20',
        arrival: '08:12',
        cancelled: true,
      }),
    ];
    expect(inboundLeave({ date, records }, 540)).toBe(363);
    expect(inboundLeave({ date, records: records.slice(1) }, 540)).toBeNull();
    expect(
      inboundLeave(
        {
          date,
          records: [...records, record('commute', { mode: 'duration' })],
        },
        540,
      ),
    ).toBeNull();
  });
  it('formats the same countdown in notifications and on the route', () => {
    expect([0, 5, 60, 244].map(duration)).toEqual([
      '0 мин',
      '5 мин',
      '1 ч',
      '4 ч 4 мин',
    ]);
  });
});
