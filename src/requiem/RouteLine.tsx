import { duration, travelSetup } from './HomeJourney';
import type { ComponentChildren } from 'preact';
import { Icon } from '../ui/Icon';
import { type Desk, type Train } from './client';
import { useClock } from './useClock';
import { countdown } from './lessonClock';
import { RouteSteps } from './Journey';

export type Stop = { title: string; at: number; detail?: string };
export function stopsFor(
  d: Pick<Desk, 'records'>,
  train: Train,
  ready: number,
): Stop[] {
  const { walk: foot, metro, p: t } = travelSetup(d);
  const leave = Math.max(ready, train.leave);
  const legs = [
    foot ? 'Пешком ' + foot + ' мин' : '',
    metro ? 'метро ' + metro + ' мин' : '',
  ].filter(Boolean);
  return [
    { title: 'Выход с учёбы', at: leave, detail: legs.join(' · ') },
    ...(foot + metro
      ? [
          {
            title: String(t?.station || 'Место посадки'),
            at: leave + foot + metro,
            detail: 'До рейса · ' + (train.dep - leave - foot - metro) + ' мин',
          },
        ]
      : []),
    {
      title: 'Рейс № ' + train.number,
      at: train.dep,
      detail: 'В пути · ' + duration(train.arr - train.dep),
    },
    { title: String(t?.destination || 'Место высадки'), at: train.arr },
    ...(train.home == null ? [] : [{ title: 'Дома', at: train.home }]),
  ];
}

export function RouteLine({
  day,
  stops,
  children,
}: {
  day: string;
  stops: Stop[];
  children?: ComponentChildren;
}) {
  const now = useClock();
  const elapsed =
    Math.round((Date.parse(now.date) - Date.parse(day)) / 86400000) * 1440 +
    now.minutes;
  const index = stops.findIndex((s) => s.at >= elapsed);
  const next = stops[index];
  const wait = next ? next.at - elapsed : null;
  const clock = useClock(wait != null && wait > 0 && wait < 1440);
  if (!stops.length) return null;
  return (
    <div class="nt-route">
      <div class="nt-route-top">
        <Icon name="map-pin" size={22} />
        {wait === null
          ? 'По плану путь завершён'
          : wait === 0
            ? next.title
            : wait >= 1440
              ? day.split('-').reverse().join('.')
              : index === 0
                ? 'До выхода'
                : 'Следующий этап'}
        {wait !== null && wait > 0 && wait < 1440 && (
          <b>{countdown(Math.max(0, wait * 60 - (clock.seconds % 60)))}</b>
        )}
      </div>
      <RouteSteps
        day={day}
        steps={stops.map((s, i) => ({
          name: s.title,
          at: s.at,
          hint:
            s.detail ||
            (i === stops.length - 1 ? 'Прибытие по плану' : 'По расписанию'),
        }))}
        elapsed={elapsed}
      />
      {children}
    </div>
  );
}
