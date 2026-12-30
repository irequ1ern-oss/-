import { practiceRoute } from './Commute';
import { toMinutes } from '../core/time';
import { timeLabel } from './daily';
import { Remaining } from './Journey';
import { Icon } from '../ui/Icon';
import { useClock } from './useClock';
import { shiftTimeline, shiftProgress } from './practice';
import type { Desk } from './client';

const dayName = (day: string) =>
  new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
const week = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'short',
  timeZone: 'UTC',
});
export function ShiftBoard({
  travel,
  d,
  term,
  select,
  summary,
  edit,
}: {
  d: Desk;
  travel?: () => void;
  term: NonNullable<Desk['semester']>;
  select: (v: string) => void;
  summary: boolean;
  edit: () => void;
}) {
  const now = useClock();
  const { plan, first, status } = term;
  const days = term.upcoming ?? (now.date <= first ? [first] : []);
  const when =
    status === 'practice'
      ? d.date
      : (days.find((day) => day >= now.date) ??
        (status === 'break' && !term.upcoming ? first : null));
  if (!when) return <p>Пока нет смен в личном графике.</p>;
  const {
    points,
    status: phase,
    remaining,
    next,
  } = shiftTimeline(when, plan, now, term.routes?.[when]);
  const progress =
    status === 'practice' && when === now.date
      ? shiftProgress(when, plan, now)
      : null;
  const [date, month] = dayName(when).split(' ');
  const jump = when !== d.date;
  const routes = term.routes?.[when];
  const home =
    plan.start && now.date === when && now.minutes >= toMinutes(plan.start);
  const ride = home ? routes?.out[0] : routes?.in[0];
  const label = (
    <>
      <span class="ny-practice-date">
        <b>{date}</b>
        {month}
      </span>
      <span class="ny-practice-text">
        <strong>{plan.title?.trim() || 'Практика на заводе'}</strong>
        <small>
          {plan.shift ? 'Смена ' + plan.shift : 'Смена не выбрана'}
          {plan.start
            ? ' · ' + plan.start + (plan.end ? '–' + plan.end : '')
            : plan.shift
              ? ' · Время уточняется'
              : ''}
        </small>
      </span>
      {jump && <Icon name="caret-right" size={17} />}
    </>
  );
  return (
    <>
      {jump ? (
        <button class="ny-practice" onClick={() => select(when)}>
          {label}
        </button>
      ) : (
        <button
          class="ny-practice"
          aria-haspopup="dialog"
          aria-label={
            (plan.shift ? 'Настроить смену' : 'Выбрать смену') +
            ' · ' +
            (plan.title || 'Практика на заводе')
          }
          onClick={edit}
        >
          {label}
          <Icon name="pencil-simple" size={19} />
        </button>
      )}
      {points.length > 0 && (
        <div class="ny-shift">
          <div class="ns-clock">
            <span>
              <Icon name="clock-countdown" size={19} />
              {phase}
            </span>
            <b key={remaining}>
              {remaining &&
              points[next]?.day === now.date &&
              when === now.date ? (
                <Remaining target={points[next].at} />
              ) : (
                remaining
              )}
            </b>
          </div>
          <ol
            class="ns-rail"
            aria-label={practiceRoute(d) ? 'Маршрут на смену' : 'График смены'}
          >
            {points.map((point, i) => (
              <li
                key={point.title}
                aria-current={i === next ? 'step' : undefined}
                data-past={next < 0 || i < next}
              >
                {progress && point.title === 'Начало' && (
                  <progress
                    class="sp-progress"
                    aria-label="Время смены по графику"
                    max={progress.total}
                    value={progress.elapsed}
                  />
                )}
                <span>{point.title}</span>
                <b>{point.label}</b>
                {point.offset !== 0 && <small>{dayName(point.day)}</small>}
              </li>
            ))}
          </ol>
        </div>
      )}
      {travel && practiceRoute(d) && (
        <button
          class="sp-open"
          onClick={() => {
            if (jump) select(when);
            travel();
          }}
        >
          <Icon name="map-pin" size={19} />
          <span>
            {ride
              ? 'Электричка в ' + timeLabel(when, ride.dep)
              : jump
                ? 'Дорога на практику'
                : 'Мой маршрут'}
          </span>
          <span>{jump ? dayName(when) : home ? 'Домой' : 'На практику'}</span>
          <Icon name="caret-right" size={15} />
        </button>
      )}
      {plan.route_note && !travel && (
        <p class="ns-route">
          <Icon name="map-pin" size={17} />
          {plan.route_note}
        </p>
      )}
      {summary && days.length > 1 && (
        <details class="sp-days">
          <summary>Ближайшие смены</summary>
          <div class="ns-next" role="group" aria-label="Ближайшие смены">
            {days.map((day) => (
              <button
                key={day}
                aria-label={dayName(day)}
                aria-pressed={day === d.date}
                onClick={() => select(day)}
              >
                <span>{week.format(new Date(day + 'T12:00Z'))}</span>
                {new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
                  day: '2-digit',
                  month: '2-digit',
                  timeZone: 'UTC',
                })}
              </button>
            ))}
          </div>
        </details>
      )}
      {!summary && status === 'practice' && (
        <p>Смены учитываются отдельно от уроков.</p>
      )}
    </>
  );
}
