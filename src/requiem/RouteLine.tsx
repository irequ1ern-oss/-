import { duration, travelSetup } from './HomeJourney';
import type { ComponentChildren } from 'preact';
import { Icon } from '../ui/Icon';
import { hm, type Desk, type Train } from './client';
import { useClock } from './useClock';
import { shiftTimeline } from './practice';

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
        {wait !== null && wait > 0 && wait < 1440 && <b>{duration(wait)}</b>}
      </div>
      <ol>
        {stops.map((s, i) => (
          <li data-next={i === index} key={i}>
            <time>{hm(s.at)}</time>
            <i aria-hidden="true" />
            <span>
              {s.title}
              {s.detail && <small>{s.detail}</small>}
            </span>
          </li>
        ))}
      </ol>
      {children}
    </div>
  );
}
export function PlacementTrip({ d }: { d: Desk }) {
  const clock = useClock();
  const plan = d.semester!.plan;
  const { points } = shiftTimeline(d.date, plan, clock);
  return (
    <>
      <h2>{plan.title || 'Практика'}</h2>
      {points.length ? (
        <RouteLine day={d.date} stops={points}>
          {plan.route_note && <p>{plan.route_note}</p>}
        </RouteLine>
      ) : (
        <p>Задай время смены в профиле.</p>
      )}
    </>
  );
}
