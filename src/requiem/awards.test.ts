import { describe, expect, it } from 'vitest';
import { awardsFor, definitions, levelFor } from './awards';

const collection = (count: number) =>
  awardsFor({
    achievements: Object.fromEntries(
      definitions.map(({ id }, index) => [
        id,
        {
          value: 0,
          goal: 1,
          subject: null,
          earned: index < count ? '2026-12-17' : null,
        },
      ]),
    ),
  });
describe('NYX collection', () => {
  it('only displays available awards and keeps four secrets until earned', () => {
    expect(awardsFor({})).toEqual([]);
    expect(levelFor([])).toMatchObject({ level: 1, xp: 0 });
    expect(new Set(definitions.map((x) => x.id)).size).toBe(24);
    expect(collection(0).filter((x) => x.secret)).toHaveLength(4);
    expect(collection(24).some((x) => x.secret)).toBe(false);
  });
  it('credits XP exactly once even after a correction clears progress', () => {
    let xp = 0;
    for (let i = 0; i < definitions.length; i++) {
      const rank = levelFor(collection(i));
      expect(rank).toMatchObject({ count: i, xp });
      expect(rank.progress).toBeGreaterThanOrEqual(0);
      expect(rank.progress).toBeLessThan(1);
      expect(rank.level).toBeLessThan(7);
      xp += definitions[i].xp;
    }
    expect(levelFor(collection(24))).toMatchObject({
      level: 7,
      xp,
      count: 24,
      progress: 1,
    });
  });
});

import { standings } from './standings';
describe('Olympus', () => {
  const players = [
    { xp: 250, count: 2, legends: 1, month: 0 },
    { xp: 300, count: 3, legends: 0, month: 100 },
    { xp: 300, count: 2, legends: 1, month: 200 },
    { xp: 0, count: 0, legends: 0, month: 0 },
  ];
  it('shares tied positions and omits zero scores', () => {
    expect(standings(players, 'xp').map((p) => p.rank)).toEqual([1, 1, 3]);
    expect(standings(players, 'count').map((p) => p.rank)).toEqual([1, 2, 2]);
    expect(standings(players, 'month').map((p) => p.month)).toEqual([200, 100]);
    expect(standings(players, 'legends').map((p) => p.rank)).toEqual([1, 1]);
    expect(players[0].xp).toBe(250);
  });
});

it('separates zero attendance from missing marks and hides zero counts', () => {
  const rows = [
    { rate: 0, absent: 5 },
    { rate: null, absent: 0 },
    { rate: 87.5, absent: 1 },
  ];
  expect(standings(rows, 'rate').map((x) => x.rate)).toEqual([87.5, 0]);
  expect(standings(rows, 'absent').map((x) => x.absent)).toEqual([5, 1]);
});
