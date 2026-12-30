import { expect, it } from 'vitest';
import { shiftTimeline, shiftProgress, canRecordShift } from './practice';

const day = '2027-01-12';
const p = {
  shift: '1',
  days: ['Вт'],
  start: '01:05',
  end: '22:55',
  to_site: 90,
  from_site: 90,
};
it('puts a pre-midnight departure and a late return on their own dates', () => {
  const v = shiftTimeline(day, p, { date: '2027-01-11', minutes: 1366 });
  expect(v.points.map((x) => [x.day, x.label])).toEqual([
    ['2027-01-11', '23:35'],
    [day, '01:05'],
    [day, '22:55'],
    ['2027-01-13', '00:25'],
  ]);
  expect(v.remaining).toBe('49 мин');
  expect(
    shiftTimeline(day, p, { date: '2027-01-11', minutes: 1415 }).status,
  ).toBe('Пора выходить');
  expect(
    shiftTimeline(day, p, { date: '2027-01-13', minutes: 17 }).remaining,
  ).toBe('8 мин');
});
it('does not assume a journey duration, end time or start time', () => {
  const now = { date: day, minutes: 120 };
  expect(shiftTimeline(day, { shift: '', days: [] }, now).points).toEqual([]);
  const shift = shiftTimeline(day, { ...p, end: null, to_site: null }, now);
  expect(shift.points.map((t) => t.title)).toEqual(['Начало']);
  expect(shift.status).toBe('Смена началась');
  expect(
    shiftTimeline(day, { ...p, to_site: 0 }, { ...now, minutes: 55 }).remaining,
  ).toBe('10 мин');
});
it('shows only the next planned milestone after departure', () => {
  const v = (minutes: number) => shiftTimeline(day, p, { date: day, minutes });
  expect(v(0).status).toBe('До смены');
  expect(v(66).status).toBe('До конца смены');
  expect(v(1415).status).toBe('До дома');
});

import {
  diaryStats,
  itinerary,
  remainingRides,
  journeyClock,
} from './practice';
import { focusFor } from './daily';
import type { Desk, Entry, ShiftRoutes } from './client';

const plan = {
  ...p,
  start: '14:00',
  end: '21:00',
  ready_minutes: 45,
  rail: true,
};
const ride = {
  id: 'a',
  number: '1',
  dep: 690,
  arr: 790,
  latest: 665,
  leave: 660,
  finish: 825,
  delay: 0,
};
const back = {
  ...ride,
  id: 'b',
  dep: 1325,
  arr: 1435,
  leave: 1270,
  latest: 1275,
  finish: 1445,
};
const routes: ShiftRoutes = {
  in: [ride],
  out: [back],
  leave: ride.leave,
  back: back.leave,
};
const shiftDay = {
  date: day,
  today: day,
  records: [],
  lessons: [],
  semester: {
    plan,
    first: day,
    last: '2026-12-24',
    status: 'practice',
    routes: { [day]: routes },
  },
} as unknown as Desk;
it('uses the same shift trip for wakeup, door-to-door minutes and the return after midnight', () => {
  expect(itinerary(plan, routes)).toMatchObject({
    wake: 615,
    leave: 660,
    site: 825,
    back: 1270,
    home: 1445,
    road: 340,
  });
  expect(
    shiftTimeline(day, plan, { date: day, minutes: 1200 }, routes).points.at(
      -1,
    ),
  ).toMatchObject({ day: '2027-01-13', label: '00:05' });
  expect(journeyClock(day, -1450)).toEqual({
    day: '2027-01-10',
    offset: -2,
    label: '23:50',
  });
});
it('keeps unspecified train legs unknown without a direct fallback', () => {
  const empty = { leave: null, back: null, in: [], out: [] };
  expect(
    itinerary({ ...plan, to_site: null, from_site: null }, empty),
  ).toMatchObject({
    wake: null,
    leave: null,
    back: null,
    home: null,
    road: null,
  });
});
it('filters by boarding cutoff rather than departure and does not mutate the planned order', () => {
  const choices = [back, ride];
  expect(remainingRides(choices, 665)).toEqual([ride, back]);
  expect(remainingRides(choices, 666)).toEqual([back]);
  expect(choices[0]).toBe(back);
});
it('follows wakeup, departure, trains and the shift without replacing a trip already in motion', () => {
  const at = (minutes: number) => focusFor(shiftDay, { date: day, minutes });
  expect(at(590)).toMatchObject({
    title: 'До подъёма',
    target: 615,
    weatherAt: 660,
  });
  expect(at(650)?.target).toBe(660);
  expect(at(666)?.target).toBe(690);
  expect(at(700)?.target).toBe(840);
  expect(at(841)).toMatchObject({ target: 1260, weatherAt: 1270 });
  expect(at(1261)?.target).toBe(1270);
  expect(at(1300)?.target).toBe(1325);
  expect(at(1330)?.target).toBe(1445);
  expect(
    focusFor(shiftDay, { date: day, minutes: 590 }, false)?.points.map(
      (p) => p.at,
    ),
  ).toEqual([840, 1260]);
});
it('keeps logged hours when the plan changes and never infers hours for old visits', () => {
  const row = (id: string, data: Entry['data']) => ({
    id,
    data,
    version: 1,
    kind: 'shift_log',
    updated: '',
  });
  const visit = row(day, { status: 'present', worked_minutes: 390 });
  const old = row('2027-01-13', { status: 'present' });
  const skipped = row('2027-01-14', { status: 'absent' });
  expect(diaryStats([old, skipped, visit], [old.id, skipped.id])).toMatchObject(
    { known: 1, completed: 1, minutes: 390, total: 2 },
  );
  expect(diaryStats([old])).toMatchObject({
    known: 0,
    completed: 1,
    minutes: 0,
    total: null,
  });
});
it('разрешает запись с начала смены по Москве, без графика — только со дня смены', () => {
  const now = { date: day, minutes: 65 };
  expect(canRecordShift(day, p.start, { ...now, minutes: 64 })).toBe(false);
  expect(canRecordShift(day, p.start, now)).toBe(true);
  expect(canRecordShift('2027-01-13', null, now)).toBe(false);
  expect(canRecordShift(day, null, now)).toBe(true);
  expect(canRecordShift('2027-01-11', '21:00', now)).toBe(true);
});
it('разделяет время по плану и фактическую работу и не додумывает конец смены', () => {
  const plan = { ...p, start: '14:00', end: '21:00' };
  const now = { date: day, minutes: 17 * 60 + 25 };
  expect(shiftProgress(day, plan, now)).toEqual({
    total: 420,
    elapsed: 205,
    finished: false,
  });
  expect(shiftProgress(day, plan, { ...now, minutes: 1260 })?.finished).toBe(
    true,
  );
  expect(shiftProgress('2027-01-13', plan, now)?.elapsed).toBe(0);
  expect(shiftProgress('2027-01-11', plan, now)?.finished).toBe(true);
  expect(shiftProgress(day, { ...plan, end: null }, now)).toBeNull();
  expect(shiftProgress(day, { ...plan, end: '13:00' }, now)).toBeNull();
});
