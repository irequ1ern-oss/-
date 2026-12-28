import bells from '../../data/bells.json';
import { toMinutes, type Clock } from '../core/time';
import type { Lesson } from './client';

export function pairOf(l: Pick<Lesson,'start'|'end'>) {
  return bells.find((b) => l.start >= b.start && l.end <= b.end);
}
export function pairsFor(lessons: Lesson[]) {
  const groups: { number?: number; lessons: Lesson[] }[] = [];
  for (const lesson of [...lessons].sort((a, b) =>
    a.start.localeCompare(b.start),
  )) {
    const number = pairOf(lesson)?.number;
    const group = groups.at(-1);
    if (number !== undefined && group?.number === number)
      group.lessons.push(lesson);
    else groups.push({ number, lessons: [lesson] });
  }
  return groups;
}
export function gapMinutes(previous: Lesson | undefined, next: Lesson) {
  return previous ? Math.max(0, toMinutes(next.start) - toMinutes(previous.end)) : 0;
}
export function lessonClock(lessons: Lesson[], day: string, clock: Clock) {
  if (day !== clock.date || !lessons.length) return null;
  const now = clock.seconds;
  const i = lessons.findIndex((l) => toMinutes(l.end) * 60 > now);
  if (i < 0) return null;
  const lesson = lessons[i],
    start = toMinutes(lesson.start) * 60,
    end = toMinutes(lesson.end) * 60;
  const previous = lessons[i - 1];
  const during = now >= start;
  const beginning = during
    ? start
    : previous
      ? toMinutes(previous.end) * 60
      : null;
  const deadline = during ? end : start;
  const label = during
    ? i === lessons.length - 1
      ? 'До конца занятий'
      : 'До конца урока'
    : previous
      ? pairOf(previous)?.number === pairOf(lesson)?.number
        ? 'До конца перемены'
        : 'До следующего урока'
      : 'До первого урока';
  return {
    lesson,
    label,
    seconds: deadline - now,
    progress:
      beginning === null ? 0 : (now - beginning) / (deadline - beginning),
    during,
  };
}
export const countdown = (n: number) =>
  n >= 3600
    ? `${Math.floor(n / 3600)} ч ${Math.floor(n / 60) % 60} мин`
    : Math.floor(n / 60) + ':' + String(n % 60).padStart(2, '0');
