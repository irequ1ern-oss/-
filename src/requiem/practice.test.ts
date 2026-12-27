import { expect, it } from 'vitest';
import { shiftTimeline } from './practice';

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
