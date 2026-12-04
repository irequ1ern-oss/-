import { useEffect, useRef, useState } from 'preact/hooks';
import { addDays, startOfWeek, weekdayIndex } from '../core/time';
import { api } from './client';
import './calendar.css';

type Mode = 'week' | 'month';
interface Day {
  date: string;
  lessons: number;
  completed: number;
  marked: number;
  changed: boolean;
  start: string | null;
  end: string | null;
  subjects: string[];
}
interface Period {
  days: Day[];
  as_of: string;
}
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const display = (date: string, options: Intl.DateTimeFormatOptions) =>
  new Date(date + 'T12:00:00Z').toLocaleDateString('ru-RU', {
    ...options,
    timeZone: 'UTC',
  });
function moveMonth(date: string, by: number) {
  const d = new Date(date.slice(0, 7) + '-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}
function dayLabel(d: Day) {
  const name = display(d.date, {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
  return [
    name,
    'Уроков ' + d.lessons,
    d.completed
      ? 'Отмечено ' + d.marked + ' из ' + d.completed + ' завершившихся'
      : '',
    d.changed ? 'Расписание изменено' : '',
  ]
    .filter(Boolean)
    .join('. ');
}
export function StudyCalendar({
  date,
  today,
  revision,
  openDay,
}: {
  date: string;
  today: string;
  revision?: string;
  openDay: (d: string) => void;
}) {
  const [anchor, move] = useState(date);
  const [mode, choose] = useState<Mode>('week');
  const [lastResult, show] = useState<Period | null>(null);
  const [error, fail] = useState('');
  const [retry, reload] = useState(0);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const start =
    mode === 'week' ? startOfWeek(anchor) : anchor.slice(0, 7) + '-01';
  const end =
    mode === 'week' ? addDays(start, 6) : addDays(moveMonth(start, 1), -1);
  const period =
    lastResult?.days[0]?.date === start && lastResult.days.at(-1)?.date === end
      ? lastResult
      : null;
  useEffect(() => {
    move(date);
  }, [date]);
  useEffect(() => {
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
  }, [start, end, retry, revision]);
  useEffect(() => {
    if (today < start || today > end) return;
    const refresh = () => {
      if (!document.hidden) reload((n) => n + 1);
    };
    const timer = window.setInterval(refresh, 60000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [today, start, end]);
  const turn = (by: number) =>
    move((d) => (mode === 'week' ? addDays(d, 7 * by) : moveMonth(d, by)));
  const sums = period?.days.reduce(
    (t, d) => ({ ended: t.ended + d.completed, marked: t.marked + d.marked }),
    { ended: 0, marked: 0 },
  );
  const title =
    mode === 'month'
      ? display(start, { month: 'long', year: 'numeric' })
      : display(start, { day: 'numeric', month: 'short' }) +
        ' — ' +
        display(end, { day: 'numeric', month: 'short', year: 'numeric' });
  return (
    <section class="rq-card study-calendar" aria-label="Учебный календарь">
      <div class="rq-segment" aria-label="Вид календаря">
        {(['week', 'month'] as const).map((m) => (
          <button key={m} aria-pressed={m === mode} onClick={() => choose(m)}>
            {m === 'week' ? 'Неделя' : 'Месяц'}
          </button>
        ))}
      </div>
      <div class="calendar-heading">
        <button aria-label="Предыдущий период" onClick={() => turn(-1)}>
          ‹
        </button>
        <h2 aria-live="polite">{title}</h2>
        <button aria-label="Следующий период" onClick={() => turn(1)}>
          ›
        </button>
      </div>
      {(today < start || today > end) && (
        <button class="calendar-today" onClick={() => move(today)}>
          К сегодняшней дате
        </button>
      )}
      {error && (
        <p role="alert">
          {period
            ? 'Обновить расписание пока не удалось. Показаны последние загруженные данные.'
            : error}{' '}
          <button onClick={() => reload((n) => n + 1)}>Повторить</button>
        </p>
      )}
      {!period && !error && <p role="status">Загружаем расписание…</p>}
      {period && (
        <>
          {sums && sums.ended > 0 && (
            <p class="calendar-coverage">
              В журнале отмечено{' '}
              <strong>
                {sums.marked} из {sums.ended}
              </strong>{' '}
              завершившихся по расписанию уроков.
            </p>
          )}
          <div
            class={'calendar-body ' + mode}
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
              if (Math.abs(dx) > 75 && Math.abs(dx) > 2 * Math.abs(dy))
                turn(dx < 0 ? 1 : -1);
            }}
          >
            {mode === 'month' && (
              <>
                {weekdays.map((s) => (
                  <small key={s}>{s}</small>
                ))}
                {Array.from({ length: weekdayIndex(start) }, (_, i) => (
                  <span key={i} aria-hidden="true" />
                ))}
              </>
            )}
            {period.days.map((d) => (
              <button
                key={d.date}
                data-date={d.date}
                aria-label={dayLabel(d)}
                aria-current={d.date === today ? 'date' : undefined}
                onClick={() => openDay(d.date)}
              >
                {mode === 'month' ? (
                  <>
                    <b>{Number(d.date.slice(-2))}</b>
                    {d.lessons > 0 && (
                      <span
                        class={
                          'day-dot ' +
                          (d.marked < d.completed ? 'incomplete' : 'scheduled')
                        }
                        aria-hidden="true"
                      />
                    )}
                  </>
                ) : (
                  <>
                    <span class="week-date">
                      {weekdays[weekdayIndex(d.date)]}
                      <b>{Number(d.date.slice(-2))}</b>
                    </span>
                    <span>
                      <strong>
                        {d.start ? d.start + '–' + d.end : 'Свободный день'}
                      </strong>
                      <small>{d.subjects.join(' · ')}</small>
                      {d.completed > 0 && (
                        <small>
                          {d.marked === d.completed
                            ? 'Журнал заполнен'
                            : 'Без отметки · ' + (d.completed - d.marked)}
                        </small>
                      )}
                      {d.changed && <small>Расписание изменено</small>}
                    </span>
                  </>
                )}
              </button>
            ))}
          </div>
          {mode === 'month' && (
            <small class="calendar-key">
              <i class="day-dot scheduled" /> Есть уроки{' '}
              <i class="day-dot incomplete" /> Остались отметки
            </small>
          )}
        </>
      )}
    </section>
  );
}
