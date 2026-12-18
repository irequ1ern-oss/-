import { expect, it } from 'vitest';
import { clockAt } from '../core/time';
import { outlook } from './weather';
const clock = clockAt('2026-12-18', '13:32');
const current = {
  time: clock.date + 'T13:30',
  temp: -1,
  day: true,
  feels: -5,
  wind: 4,
  code: 3,
};
const data = {
  current,
  updated: new Date().toISOString(),
  hours: Array.from({ length: 10 }, (_, i) => ({
    ...current,
    time: clock.date + 'T' + (13 + i) + ':00',
    temp: i,
    chance: i * 10,
  })),
};
it('selects the nearest hour at dismissal and the precipitation interval after it', () => {
  expect(outlook(data, clock, '15:20')?.exit).toMatchObject({
    temp: 2,
    chance: 30,
  });
  expect(outlook(data, clock, '16:30')?.exit).toMatchObject({
    temp: 4,
    chance: 40,
  });
  expect(outlook(data, clock, '13:00')?.exit).toBeUndefined();
  expect(outlook(data, clock, '14:00')?.now.chance).toBe(10);
});
it('avoids obsolete readings when refresh fails', () => {
  const old = (hours: number) => ({
    ...data,
    updated: new Date(Date.now() - hours * 3600000).toISOString(),
  });
  expect(outlook(old(2), clock)?.now.temp).toBe(0);
  expect(outlook(old(4), clock)).toBeNull();
  expect(outlook(data, clockAt('2026-12-19', '13:32'))).toBeNull();
});
