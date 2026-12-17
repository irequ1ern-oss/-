import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, weekdayIndex } from '../core/time';
import { Icon } from '../ui/Icon';
import { api, type Desk } from './client';
import { Sheet } from './Sheet';
import './calendar.css';

const metrics = [
  ['present', 'Был'],
  ['absent', 'Пропуски'],
  ['excused', 'Уважит.'],
  ['pending', 'Не отмечено'],
] as const;
type Metric = (typeof metrics)[number][0];
type Day = Record<Metric, number> & {
  date: string;
  lessons: number;
  automatic: number;
  tracked: boolean;
  changed: boolean;
};
interface Period {
  days: Day[];
  since: string | null;
}
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
function moveMonth(date: string, by: number) {
  const d = new Date(date.slice(0, 7) + '-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}
function dayLabel(d: Day) {
  return [
    new Date(d.date + 'T12:00:00Z').toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      weekday: 'long',
      timeZone: 'UTC',
    }),
    d.lessons ? 'Уроков ' + d.lessons : 'Нет занятий',
    ...metrics.map(([key, label]) => (d[key] ? label + ' ' + d[key] : '')),
    d.automatic ? 'Автоматически ' + d.automatic : '',
    d.changed ? 'Расписание изменено' : '',
  ]
    .filter(Boolean)
    .join('. ');
}
function Ring({ day }: { day: Day }) {
  if (!day.lessons) return null;
  let offset = 0;
  const marked = day.present + day.absent + day.excused + day.pending;
  if (!marked && !day.tracked) return null;
  return (
    <svg viewBox="0 0 42 42" aria-hidden="true">
      <circle cx="21" cy="21" r="18" stroke="var(--line)" />
      {metrics.map(([key]) => {
        if (!day[key]) return null;
        const start = offset,
          length = (100 * day[key]) / day.lessons;
        offset += length;
        const gap = length >= 100 ? 0 : Math.min(length * 0.25, 2.4);
        return (
          <circle
            key={key}
            cx="21"
            cy="21"
            r="18"
            pathLength="100"
            stroke={'var(--' + key + ')'}
            stroke-dasharray={length - gap + ' 100'}
            stroke-dashoffset={-start - gap / 2}
          />
        );
      })}
    </svg>
  );
}
export function StudyCalendar({
  date,
  today,
  desk,
  select,
}: {
  date: string;
  today: string;
  desk: Desk | null;
  select: (d: string) => void;
}) {
  const [result, show] = useState<Period | null>(null);
  const [error, fail] = useState('');
  const [info, explain] = useState(false);
  const [retry, reload] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const start = date.slice(0, 7) + '-01';
  const end = addDays(moveMonth(start, 1), -1);
  const period = result?.days[0]?.date === start ? result : null;
  const current = period?.days.find((day) => day.date === date);
  useEffect(() => {
    if (!desk || desk.date !== date) return;
    const controller = new AbortController();
    fail('');
    api<Period>(
      'study/calendar?start=' + start + '&end=' + end,
      undefined,
      controller.signal,
    )
      .then((p) => {
        if (!controller.signal.aborted) show(p);
      })
      .catch((e: Error) => {
        if (!controller.signal.aborted) fail(e.message);
      });
    return () => controller.abort();
  }, [start, end, desk, date, retry]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) reload((n) => n + 1);
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, []);
  const turn = (by: number) => {
    const target = moveMonth(start, by);
    select(today.slice(0, 7) === target.slice(0, 7) ? today : target);
  };
  const title = new Date(start + 'T12:00:00Z').toLocaleDateString('ru-RU', {
    month: 'long',
    timeZone: 'UTC',
  });
  const jump = (metric: Metric) => {
    const choices = period?.days.filter((d) => d[metric] > 0) ?? [];
    const next = choices.find((d) => d.date > date) ?? choices[0];
    if (next) select(next.date);
  };
  return (
    <section class="study-calendar" aria-label="Журнал посещаемости">
      <div class="cal-intro">
        <h1>Посещаемость</h1>
        <button aria-label="Как работает журнал" onClick={() => explain(true)}>
          <Icon name="info" size={20} />
        </button>
      </div>
      <div class="calendar-heading">
        <button aria-label="Предыдущий месяц" onClick={() => turn(-1)}>
          <Icon name="caret-left" size={18} />
        </button>
        <h2 aria-live="polite">
          {title} <span>{start.slice(0, 4)}</span>
        </h2>
        <button aria-label="Следующий месяц" onClick={() => turn(1)}>
          <Icon name="caret-right" size={18} />
        </button>
        <button
          class="cal-today"
          disabled={today === date}
          onClick={() => select(today)}
        >
          Сегодня
        </button>
      </div>
      {error && (
        <p role="alert">
          {period ? 'Не удалось обновить журнал.' : error}{' '}
          <button onClick={() => reload((n) => n + 1)}>Повторить</button>
        </p>
      )}
      {!period && !error && (
        <p class="cal-loading" role="status">
          Загружаю журнал…
        </p>
      )}
      {period && (
        <>
          <div
            class="calendar-body month"
            onTouchStart={(e) => {
              touch.current =
                e.touches.length === 1
                  ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
                  : null;
            }}
            onTouchCancel={() => {
              touch.current = null;
            }}
            onTouchEnd={(e) => {
              const p = touch.current;
              touch.current = null;
              if (!p || !e.changedTouches.length) return;
              const dx = e.changedTouches[0].clientX - p.x,
                dy = e.changedTouches[0].clientY - p.y;
              if (Math.abs(dx) > 60 && Math.abs(dx) > Math.abs(dy) * 2) {
                e.preventDefault();
                turn(dx < 0 ? 1 : -1);
              }
            }}
          >
            {weekdays.map((s) => (
              <small key={s}>{s}</small>
            ))}
            {Array.from({ length: weekdayIndex(start) }, (_, i) => (
              <span key={i} aria-hidden="true" />
            ))}
            {period.days.map((day) => (
              <button
                key={day.date}
                data-date={day.date}
                data-off={!day.lessons}
                aria-label={dayLabel(day)}
                aria-pressed={day.date === date}
                aria-current={day.date === today ? 'date' : undefined}
                onClick={() => select(day.date)}
              >
                <Ring day={day} />
                <span>{Number(day.date.slice(-2))}</span>
              </button>
            ))}
          </div>
          <div class="cal-totals" role="group" aria-label="За месяц">
            {metrics.map(([key, label]) => {
              const count = period.days.reduce((n, d) => n + d[key], 0);
              return (
                <button
                  key={key}
                  disabled={!count}
                  style={{ '--tone': 'var(--' + key + ')' }}
                  onClick={() => jump(key)}
                  aria-label={
                    label + ' · ' + count + (count ? ' · Перейти к дате' : '')
                  }
                >
                  <b>{count}</b>
                  <span>{label}</span>
                </button>
              );
            })}
          </div>
          {current?.changed && (
            <small class="cal-changed">Расписание изменено</small>
          )}
        </>
      )}
      {info && (
        <Sheet title="Журнал посещаемости" close={() => explain(false)}>
          <p>
            Кольцо показывает уроки за день. Опоздания и частичное присутствие
            входят в «Был». Серый участок — предстоящие уроки.
          </p>
          <p>
            Нажми на число под календарём, чтобы найти следующий день с такими
            отметками.
          </p>
          <p>
            В полночь по Москве NYX ставит пропуски за учебный день, если нет ни
            одной отметки. Их можно исправить ниже.
            {period?.since
              ? ' Начало учёта — ' +
                period.since.split('-').reverse().join('.') +
                '.'
              : ''}
          </p>
        </Sheet>
      )}
    </section>
  );
}
