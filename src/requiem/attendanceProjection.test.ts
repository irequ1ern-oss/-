import { describe, expect, it } from 'vitest';
import { attendanceProjection, currentMargin } from './attendanceProjection';
describe('Моделирование резерва посещаемости', () => {
  it('отделяет запас на болезнь от допуска по цели', () => {
    expect(attendanceProjection(8, 10, 10, 2, 80, 1)).toMatchObject({
      available: 1,
      required: 8,
      percent: 80,
      reachesTarget: true,
      attainable: true,
    });
  });
  it('обнаруживает недостижимую цель и точный дефицит', () => {
    expect(attendanceProjection(5, 10, 2, 0, 80, 0)).toMatchObject({
      required: 5,
      available: 0,
      shortBy: 3,
      maximum: 58.3,
      attainable: false,
    });
  });
  it('отделяет пустую историю от нуля, принимает минутные единицы', () => {
    expect(attendanceProjection(0, 0, 0, 0, 80, 1).percent).toBeNull();
    expect(attendanceProjection(0, 45, 0, 0, 80, 1).percent).toBe(0);
    expect(attendanceProjection(60, 75, 45, 14, 80, 10)).toMatchObject({
      available: 0,
      required: 36,
      percent: 75.8,
    });
  });
  it('оценивает достижимость до округления процента для показа', () => {
    expect(attendanceProjection(1599, 2000, 0, 0, 80, 0)).toMatchObject({
      percent: 80,
      reachesTarget: false,
    });
  });
});

describe('Личная цель без заданного остатка', () => {
  it('считает запас подряд до нарушения цели и защищает резерв', () => {
    expect(currentMargin(10, 10, 80, 1)).toEqual({
      kind: 'reserve',
      untilGoal: 2,
      available: 1,
    });
    expect(currentMargin(8, 10, 80, 2)).toEqual({
      kind: 'reserve',
      untilGoal: 0,
      available: 0,
    });
    expect(currentMargin(180, 180, 80, 10)).toMatchObject({ available: 35 });
  });
  it('считает сколько подряд нужно посетить до личной цели', () => {
    expect(currentMargin(6, 10, 80, 4)).toEqual({
      kind: 'recovery',
      needed: 10,
    });
    expect(currentMargin(1599, 2000, 80, 0)).toEqual({
      kind: 'recovery',
      needed: 5,
    });
    expect(currentMargin(0, 1, 65, 0)).toEqual({ kind: 'recovery', needed: 2 });
  });
  it('отличает отсутствие записей, нулевую цель и недостижимые 100%', () => {
    expect(currentMargin(0, 0, 80, 1).kind).toBe('empty');
    expect(currentMargin(0, 10, 0, 0).kind).toBe('unlimited');
    expect(currentMargin(9, 10, 100, 0).kind).toBe('unreachable');
    expect(currentMargin(10, 10, 100, 0)).toMatchObject({
      kind: 'reserve',
      available: 0,
    });
  });
});
