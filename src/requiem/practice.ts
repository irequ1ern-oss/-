import { addDays, toMinutes, type Clock } from '../core/time';
import {
  hm,
  type Placement,
  type ShiftRoutes,
  type Entry,
  type ShiftRide,
} from './client';

export function journeyClock(day: string, value: number) {
  const offset = Math.floor(value / 1440);
  return {
    day: addDays(day, offset),
    label: hm(value - offset * 1440),
    offset,
  };
}

function duration(minutes: number) {
  const days = Math.floor(minutes / 1440);
  const hours = Math.floor((minutes % 1440) / 60);
  const rest = minutes % 60;
  if (days) return days + ' дн.' + (hours ? ' ' + hours + ' ч' : '');
  if (hours) return hours + ' ч' + (rest ? ' ' + rest + ' мин' : '');
  return minutes + ' мин';
}

export function itinerary(plan: Placement, routes?: ShiftRoutes) {
  const start = plan.start ? toMinutes(plan.start) : null;
  const end = plan.end ? toMinutes(plan.end) : null;
  const leave = routes
    ? routes.leave
    : start !== null && plan.to_site != null
      ? start - plan.to_site
      : null;
  const back = routes ? routes.back : end;
  const home =
    routes?.out[0]?.finish ??
    (back !== null && plan.from_site != null ? back + plan.from_site : null);
  const wake =
    leave !== null && plan.ready_minutes ? leave - plan.ready_minutes : null;
  const site = routes?.in[0]?.finish ?? (leave != null ? start : null);
  const road =
    leave != null && site != null && home != null && back != null
      ? site - leave + home - back
      : null;
  return { leave, start, end, home, back, wake, site, road };
}

export function remainingRides(rides: ShiftRide[], minute: number) {
  return rides
    .filter((t) => t.latest >= minute)
    .sort((a, b) => a.dep - b.dep || a.finish - b.finish);
}

export function diaryStats(records: Entry[], planned?: string[] | null) {
  const logs = records
    .filter((r) => r.kind === 'shift_log')
    .sort((a, b) => b.id.localeCompare(a.id));
  const worked = logs.filter((r) => r.data.status === 'present');
  const hours = worked.filter((r) => r.data.worked_minutes != null);
  const minutes = hours.reduce((n, r) => n + Number(r.data.worked_minutes), 0);
  const completed = planned?.length
    ? worked.filter((r) => planned.includes(r.id)).length
    : worked.length;
  return {
    logs,
    completed,
    minutes,
    known: hours.length,
    total: planned?.length || null,
  };
}

// All times are Moscow wall minutes. A return trip can end on the following day.
export function shiftTimeline(
  day: string,
  plan: Placement,
  now: Pick<Clock, 'date' | 'minutes'>,
  routes?: ShiftRoutes,
) {
  const { start, end, leave, home } = itinerary(plan, routes);
  const elapsed =
    Math.round((Date.parse(now.date) - Date.parse(day)) / 86400000) * 1440 +
    now.minutes;
  const points = [
    { title: 'Выход', at: leave, until: 'До выхода', here: 'Пора выходить' },
    { title: 'Начало', at: start, until: 'До смены', here: 'Смена началась' },
    {
      title: 'Конец',
      at: end,
      until: 'До конца смены',
      here: 'Смена закончилась',
    },
    { title: 'Дома', at: home, until: 'До дома', here: 'По плану дома' },
  ].flatMap((p) =>
    p.at === null ? [] : [{ ...p, at: p.at, ...journeyClock(day, p.at) }],
  );
  const next = points.findIndex((p) => p.at >= elapsed);
  const point = points[next];
  const status = point
    ? point.at === elapsed
      ? point.here
      : point.until
    : !points.length
      ? 'Время уточняется'
      : home !== null
        ? 'Маршрут завершён'
        : end !== null
          ? 'Смена закончилась'
          : elapsed < 1440
            ? 'Смена началась'
            : 'Дата прошла';
  return {
    points,
    next,
    status,
    remaining: point && point.at > elapsed ? duration(point.at - elapsed) : '',
  };
}

export function canRecordShift(
  day: string,
  start: string | null | undefined,
  now: Pick<Clock, 'date' | 'minutes'>,
) {
  return (
    day < now.date ||
    (day === now.date && (!start || now.minutes >= toMinutes(start)))
  );
}

// Scheduled time is a suggestion, never a saved attendance mark.
export function shiftProgress(
  day: string,
  plan: Placement,
  now: Pick<Clock, 'date' | 'minutes'>,
) {
  if (!plan.start || !plan.end) return null;
  const start = toMinutes(plan.start);
  const end = toMinutes(plan.end);
  if (!(end > start)) return null;
  const total = end - start;
  const elapsed =
    day < now.date
      ? total
      : day > now.date
        ? 0
        : Math.min(total, Math.max(0, now.minutes - start));
  return { total, elapsed, finished: elapsed === total };
}
