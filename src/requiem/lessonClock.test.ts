import { describe, it, expect } from 'vitest';
import { clockAt } from '../core/time';
import { lessonClock, pairsFor } from './lessonClock';
const day = '2026-12-04';
const lessons = [
  ['09:00', '09:45'],
  ['09:55', '10:40'],
].map(([start, end]) => ({
  date: day,
  start,
  end,
  subject: 'x',
  title: 'X',
  room: '',
}));
describe('границы реальных уроков', () => {
  it.each([
    ['08:59:59', 1, 'До первого урока'],
    ['09:00:00', 2700, 'До конца урока'],
    ['09:44:59', 1, 'До конца урока'],
    ['09:45:00', 600, 'До конца перемены'],
    ['09:55:00', 2700, 'До конца занятий'],
  ] as const)('%s', (t, seconds, label) => {
    expect(lessonClock(lessons, day, clockAt(day, t))).toMatchObject({
      seconds,
      label,
    });
  });
  it('не запускает таймер другой даты, пустого или завершённого дня', () => {
    expect(lessonClock(lessons, day, clockAt(day, '10:40'))).toBeNull();
    expect(
      lessonClock(lessons, day, clockAt('2026-12-05', '09:05')),
    ).toBeNull();
    expect(lessonClock([], day, clockAt(day, '09:05'))).toBeNull();
  });
  it('объединяет реальные уроки без создания отменённых половин', () => {
    expect(pairsFor(lessons)).toEqual([{ number: 1, lessons }]);
    expect(pairsFor(lessons.slice(1))[0].lessons).toHaveLength(1);
  });
});
