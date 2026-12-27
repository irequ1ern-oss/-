import { addDays, toMinutes, type Clock } from '../core/time';
import { hm, type Placement } from './client';

export function journeyClock(day: string, value: number) {
  const offset = Math.floor(value / 1440);
  return {
    day: addDays(day, offset),
    label: hm((value + 1440) % 1440),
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

// All times are Moscow wall minutes. A return trip can end on the following day.
export function shiftTimeline(
  day: string,
  plan: Placement,
  now: Pick<Clock, 'date' | 'minutes'>,
) {
  const start = plan.start ? toMinutes(plan.start) : null;
  const end = plan.end ? toMinutes(plan.end) : null;
  const leave =
    start !== null && plan.to_site != null ? start - plan.to_site : null;
  const home =
    end !== null && plan.from_site != null ? end + plan.from_site : null;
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
