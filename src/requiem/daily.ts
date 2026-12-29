import type { Desk } from './client';
import { toMinutes, addDays, type Clock } from '../core/time';
import { commute } from './Commute';
import { departures, nextConnection, travelSetup } from './HomeJourney';
import { journeyClock, itinerary } from './practice';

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
  const { practice, exam, toSite, toCollege, home, train, incoming } =
    departures(d, clock);
  const today = clock.date === d.date;
  const at = clock.minutes;
  const start = practice?.start ?? exam?.start ?? d.lessons[0]?.start;
  const next = d.semester?.upcoming?.[0];
  const plan = d.semester?.plan;
  const routes = d.semester?.routes?.[d.date];
  const trip = practice && travel ? itinerary(practice, routes) : null;
  const tomorrowLeave =
    next && plan ? itinerary(plan, d.semester?.routes?.[next]).leave : null;
  // For a shift shortly after midnight, the route belongs to the previous day.
  if (
    today &&
    !start &&
    !d.lessons.length &&
    travel &&
    next === addDays(d.date, 1) &&
    plan?.start &&
    tomorrowLeave != null
  ) {
    const leave = 1440 + tomorrowLeave;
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
  const ready = practice ? 0 : commute(d).ready;
  const wake = trip?.wake ?? (leave != null && ready ? leave - ready : null);
  if (wake != null) points.push({ label: 'Подъём', at: wake });
  if (leave != null) points.push({ label: 'Выйти из дома', at: leave });
  const personal =
    travel && !!d.personal_rail && !practice && commute(d).scheduled;
  if (personal && incoming) {
    const { p } = travelSetup(d);
    points.push(
      { label: 'Электричка № ' + incoming.number, at: incoming.dep },
      { label: String(p.station || 'На станции'), at: incoming.arr },
    );
  }
  const inbound = trip && routes?.in[0],
    outbound = trip && routes?.out[0];
  if (inbound)
    points.push(
      { label: 'Электричка № ' + inbound.number, at: inbound.dep },
      { label: 'На заводе', at: inbound.finish },
    );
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
    if (outbound)
      points.push(
        { label: 'Выход домой', at: outbound.leave },
        { label: 'Электричка № ' + outbound.number, at: outbound.dep },
      );
    if (trip?.home != null)
      points.push({ label: 'Дома по плану', at: trip.home });
  } else if (!practice && home != null && travel)
    points.push({ label: 'Выход домой', at: home });
  points.sort((a, b) => a.at - b.at);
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
  if (today && wake != null && leave != null && at < wake)
    return describe(
      'До подъёма',
      wake,
      'Подъём в ' +
        timeLabel(d.date, wake) +
        ' · выход в ' +
        timeLabel(d.date, leave),
      leave,
    );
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
  if (today && at < begin && personal && incoming) {
    const name = 'Рейс № ' + incoming.number;
    if (at < incoming.dep)
      return describe(
        'До электрички',
        incoming.dep,
        name + ' · ' + timeLabel(d.date, incoming.dep),
        incoming.dep,
      );
    if (at < incoming.arr)
      return describe(
        'До вокзала по плану',
        incoming.arr,
        name + ' · ' + timeLabel(d.date, incoming.arr),
      );
    if (at < incoming.college)
      return describe(
        'До колледжа по плану',
        incoming.college,
        'Начало в ' + start + (room ? ' · ' + room : ''),
      );
  }
  if (exam && today && d.lessons[0] && at >= toMinutes(d.lessons[0].start))
    return null;
  if (practice || exam) {
    const shift = practice?.shift ? 'Смена ' + practice.shift : 'Практика';
    const name = exam ? 'Экзамен' : shift;
    if (today && inbound && at < inbound.dep && at < begin)
      return describe(
        'До электрички',
        inbound.dep,
        'Рейс № ' + inbound.number + ' · ' + timeLabel(d.date, inbound.dep),
      );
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
          trip?.back ?? end,
        );
      if (outbound && at < outbound.leave)
        return describe(
          'До выхода домой',
          outbound.leave,
          'Электричка в ' + timeLabel(d.date, outbound.dep),
          outbound.leave,
        );
      if (outbound && at < outbound.dep)
        return describe(
          'До электрички',
          outbound.dep,
          'Рейс № ' + outbound.number + ' · ' + timeLabel(d.date, outbound.dep),
        );
      if (trip?.home != null && at < trip.home) {
        const arrival = trip.home;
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
  // A later train may already be suggested by the "leave now" picker.
  // Keep the planned connection on the clock, without assuming the user boarded.
  const last = d.lessons.at(-1);
  if (personal && today && last && at >= toMinutes(last.end)) {
    const planned = nextConnection(d, toMinutes(last.end));
    if (planned && at > planned.latest && at < (planned.home ?? planned.arr)) {
      const ride = at < planned.dep;
      const target = ride ? planned.dep : (planned.home ?? planned.arr);
      const label = ride
        ? 'До электрички'
        : planned.home == null
          ? 'До станции по плану'
          : 'До дома по плану';
      return {
        ...describe(
          label,
          target,
          'Рейс № ' + planned.number + ' · ' + timeLabel(d.date, target),
        ),
        type: 'back',
        place: 'Дорога домой',
        points: [
          { label: 'Выход по плану', at: planned.leave },
          { label: 'Отправление', at: planned.dep },
          { label: planned.destination, at: planned.arr },
          ...(planned.home != null
            ? [{ label: 'Дома по плану', at: planned.home }]
            : []),
        ],
      };
    }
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
