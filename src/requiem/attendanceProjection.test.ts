import { describe, expect, it } from 'vitest';
import { attendanceProjection } from './attendanceProjection';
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
