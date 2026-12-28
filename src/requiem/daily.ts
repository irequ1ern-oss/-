import type { Desk } from './client';
import { toMinutes, addDays, type Clock } from '../core/time';
import { departures } from './HomeJourney';
import { journeyClock } from './practice';

export type Milestone = { label: string; at: number };
export type DayFocus = {
  title: string;
  target: number;
  caption: string;
  points: Milestone[];
  isCountdown: boolean;
  place: string;
  day: string;
  type: 'shift' | 'exam' | 'out' | 'back';
  weatherAt?: number;
  journalDay?: string;
};
export function lightAt(minute: number) {
  if (minute < 360 || minute >= 1260) return 'night';
  if (minute < 600) return 'dawn';
  return minute < 960 ? 'day' : 'dusk';
}
export function timeLabel(day: string, mins: number) {
  const { offset, label, day: when } = journeyClock(day, mins);
  return (
    label + (offset ? ' · ' + when.slice(5).split('-').reverse().join('.') : '')
  );
}
export function focusFor(
  d: Desk,
  clock: Pick<Clock, 'date' | 'minutes'>,
  travel = true,
): DayFocus | null {
  const { practice, exam, toSite, toCollege, home, train } = departures(
    d,
    clock,
  );
  const today = clock.date === d.date;
  const at = clock.minutes;
  const start = practice?.start ?? exam?.start ?? d.lessons[0]?.start;
  const next = d.semester?.upcoming?.[0];
  const plan = d.semester?.plan;
  // For a shift shortly after midnight, the route belongs to the previous day.
  if (
    today &&
    !start &&
    !d.lessons.length &&
    travel &&
    next === addDays(d.date, 1) &&
    plan?.start &&
    plan.to_site != null
  ) {
    const leave = 1440 + toMinutes(plan.start) - plan.to_site;
    if (leave < 1440 && leave >= at)
      return {
        type: 'shift',
        title: leave === at ? 'Пора выходить' : 'До выхода на практику',
        target: leave,
        isCountdown: leave > at,
        caption: 'Завтра · смена в ' + plan.start,
        day: d.date,
        journalDay: next,
        place: plan.title || 'Практика на заводе',
        weatherAt: leave,
        points: [
          { label: 'Выйти из дома', at: leave },
          { label: 'Начало смены', at: toMinutes(plan.start) + 1440 },
        ],
      };
  }
  if (!start) return null;
  const begin = toMinutes(start);
  const leave = travel ? (toSite ?? toCollege) : null;
  const room = exam?.room ? 'Каб. ' + exam.room : '';
  const points: Milestone[] = [];
  const kind = practice ? 'shift' : exam ? 'exam' : 'out';
  const place =
    practice?.title ||
    (practice
      ? 'Практика на заводе'
      : exam?.title || d.lessons[0]?.title || 'Занятия');
  if (leave != null) points.push({ label: 'Выйти из дома', at: leave });
  points.push({
    label: practice
      ? 'Начало смены'
      : exam
        ? 'Экзамен' + (room ? ' · ' + room : '')
        : 'Первая пара',
    at: begin,
  });
  if (practice?.end) {
    const end = toMinutes(practice.end);
    points.push({ label: 'Конец смены', at: end });
    if (travel && practice.from_site != null)
      points.push({ label: 'Дома по плану', at: end + practice.from_site });
  } else if (!practice && home != null && travel)
    points.push({ label: 'Выход домой', at: home });
  const describe = (
    title: string,
    target: number,
    caption: string,
    weatherAt?: number,
  ): DayFocus => ({
    type: kind,
    day: d.date,
    place,
    points,
    title,
    target,
    caption,
    isCountdown: today && target > at,
    weatherAt: today ? weatherAt : undefined,
  });
  if (today && leave != null && at <= leave) {
    const scope = practice ? 'на практику' : exam ? 'на экзамен' : 'на учёбу';
    return describe(
      at === leave ? 'Пора выходить' : 'До выхода ' + scope,
      leave,
      'Выход в ' +
        timeLabel(d.date, leave) +
        (exam && room ? ' · ' + room : ' · начало в ' + start),
      leave,
    );
  }
  if (exam && today && d.lessons[0] && at >= toMinutes(d.lessons[0].start))
    return null;
  if (practice || exam) {
    const shift = practice?.shift ? 'Смена ' + practice.shift : 'Практика';
    const name = exam ? 'Экзамен' : shift;
    if (!today || at < begin) {
      const detail = today
        ? 'Начало в ' + start
        : leave != null
          ? 'Выход в ' + timeLabel(d.date, leave)
          : 'Начало';
      return describe(
        today ? (exam ? 'До экзамена' : 'До начала смены') : name,
        begin,
        detail +
          (room ? ' · ' + room : practice?.end ? ' · до ' + practice.end : ''),
      );
    }
    if (practice?.end) {
      const end = toMinutes(practice.end);
      if (at < end)
        return describe(
          'До конца смены',
          end,
          shift + ' · до ' + practice.end,
          end,
        );
      if (
        travel &&
        practice.from_site != null &&
        at < end + practice.from_site
      ) {
        const arrival = end + practice.from_site;
        return describe(
          'До дома по плану',
          arrival,
          'Прибытие в ' + timeLabel(d.date, arrival),
        );
      }
      return describe('Смена завершена', end, 'Начало в ' + start);
    }
    return describe(name, begin, room || 'Время начала');
  }
  if (
    today &&
    travel &&
    train &&
    home != null &&
    d.lessons.length &&
    at >= toMinutes(d.lessons[d.lessons.length - 1].end)
  ) {
    const step = describe(
      home === at ? 'Пора выходить' : 'До выхода домой',
      home,
      'Рейс № ' + train.number + ' · ' + timeLabel(d.date, train.dep),
      home,
    );
    return {
      ...step,
      type: 'back',
      place: 'Дорога домой',
      points: [
        { label: 'Выход', at: home },
        { label: 'Отправление', at: train.dep },
        {
          label: train.home == null ? 'Прибытие' : 'Дома по плану',
          at: train.home ?? train.arr,
        },
      ],
    };
  }
  return null;
}
