import { useSwipe } from '../ui/swipe';
import { useEffect, useLayoutEffect, useState } from 'preact/hooks';
import { addDays, weekdayIndex } from '../core/time';
import { Icon } from '../ui/Icon';
import { api, type Desk } from './client';
import { Sheet } from './Sheet';
import { ShiftMonth, shiftLabel, visitType } from './ShiftLog';
import { boundary, seasonAt, type Season } from './terms';
import { dateLabel } from './MiniAttendance';
import './calendar.css';

import { metrics, monthStats, type Metric, type Day } from './journal';
const pct = (value: number | null) =>
  value === null ? '—' : value.toLocaleString('ru-RU') + '%';
const numberOfDay = (date: string) => Number(date.slice(-2));
import {
  useStudyMemory,
  studyKey,
  matchStudy,
  type Month,
} from './studyMemory';
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
function moveMonth(date: string, by: number) {
  const d = new Date(date.slice(0, 7) + '-01T12:00:00Z');
  d.setUTCMonth(d.getUTCMonth() + by);
  return d.toISOString().slice(0, 10);
}
const spokenDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  weekday: 'long',
  timeZone: 'UTC',
});
function dayLabel(d: Day) {
  return [
    spokenDate.format(new Date(d.date + 'T12:00:00Z')),
    d.events?.length
      ? d.events.map((e) => [e.when || e.start, e.title].join(' ')).join('. ')
      : d.state === 'break'
        ? 'Каникулы'
        : d.state === 'pending'
          ? 'Расписание уточняется'
          : d.lessons
            ? 'Уроков ' + d.lessons
            : 'Нет занятий',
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
  analytics,
  openSeason,
  back,
  backLabel = 'К аналитике',
}: {
  backLabel?: string;
  back?: () => void;
  date: string;
  today: string;
  desk: Desk | null;
  select: (d: string) => void;
  analytics: () => void;
  openSeason: (s: Season) => void;
}) {
  const { month } = useStudyMemory();
  const [result, show] = useState<Month | null>(null);
  const [error, fail] = useState('');
  const [details, expand] = useState(false);
  const [filter, setFilter] = useState<Metric | null>(null);
  const [info, explain] = useState(false);
  const [retry, reload] = useState(0);
  const start = date.slice(0, 7) + '-01';
  const end = addDays(moveMonth(start, 1), -1);
  const key = desk ? studyKey(desk, start) : '';
  const period =
    month.peek(key) ?? (result?.days[0]?.date === start ? result : null);
  const visits =
    desk?.records.filter(
      (r) => r.kind === 'shift_log' && r.id >= start && r.id <= end,
    ) ?? [];
  const marks = new Map(visits.map((r) => [r.id, visitType(r)]));
  const planned =
    period?.days
      .filter((day) => day.state === 'practice')
      .map((day) => day.date) ?? [];
  const summary = monthStats(period?.days ?? []);
  const matches =
    period && filter ? period.days.filter((day) => day[filter] > 0) : [];
  const active = matches.length ? filter : null;
  const index = matches.findIndex((day) => day.date === date);
  useEffect(() => setFilter(null), [start]);
  useEffect(() => {
    if (period && filter && !matches.length) setFilter(null);
  }, [period, filter, matches.length]);
  const current = period?.days.find((day) => day.date === date);
  const term = desk?.semester;
  const milestone =
    term &&
    [term.last, term.first].find((when) => when >= start && when <= end);
  useLayoutEffect(() => {
    if (!desk || desk.date !== date) return;
    let active = true;
    fail('');
    month
      .read(key, async (signal) =>
        matchStudy(
          desk,
          await api<Month>(
            'study/calendar?start=' + start + '&end=' + end,
            undefined,
            signal,
          ),
        ),
      )
      .then((p) => {
        if (active) show(p);
      })
      .catch((e: Error) => {
        if (active) fail(e.message);
      });
    return () => {
      active = false;
    };
  }, [start, end, desk, date, retry, key, month]);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden && navigator.onLine && !month.peek(key))
        reload((n) => n + 1);
    };
    const timer = window.setInterval(refresh, 60000);
    window.addEventListener('online', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      window.removeEventListener('online', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [month, key]);
  const turn = (by: number) => {
    const target = moveMonth(start, by);
    select(today.slice(0, 7) === target.slice(0, 7) ? today : target);
  };
  const swipe = useSwipe(turn);
  const title = new Date(start + 'T12:00:00Z').toLocaleDateString('ru-RU', {
    month: 'long',
    timeZone: 'UTC',
  });
  const pick = (when: string) => {
    if (!matches.some((d) => d.date === when)) setFilter(null);
    select(when);
  };
  const jump = (metric: Metric) => {
    const choices = period?.days.filter((d) => d[metric] > 0) ?? [];
    const next = choices.find((d) => d.date > date) ?? choices[0];
    if (next) {
      setFilter(metric);
      select(next.date);
    }
  };
  const step = (by: number) => {
    const next =
      by > 0
        ? (matches.find((d) => d.date > date) ?? matches[0])
        : (matches
            .slice()
            .reverse()
            .find((d) => d.date < date) ?? matches.at(-1));
    if (next) select(next.date);
  };
  return (
    <section class="study-calendar" aria-label="Журнал посещаемости">
      {back && (
        <button class="ny-back-link" onClick={back}>
          <Icon name="caret-left" size={16} />
          {backLabel}
        </button>
      )}
      <div class="cal-intro">
        <h1>Журнал</h1>
        <button aria-label="Как работает журнал" onClick={() => explain(true)}>
          <Icon name="info" size={18} />
        </button>
        {period && (
          <button
            class="cal-score"
            aria-label={'Итоги месяца · ' + pct(summary.rate)}
            aria-haspopup="dialog"
            onClick={() => expand(true)}
          >
            <span class="cal-spark" aria-hidden="true">
              {summary.weeks.map((week) => (
                <i
                  key={week.first}
                  data-empty={week.rate === null}
                  style={{ height: Math.max(14, week.rate ?? 0) + '%' }}
                />
              ))}
            </span>
            {summary.rate === null ? 'Итоги' : pct(summary.rate)}
            <Icon name="caret-right" size={14} />
          </button>
        )}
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
          disabled={today === date && !active}
          onClick={() => {
            setFilter(null);
            select(today);
          }}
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
          <div class="calendar-body month" key={start} {...swipe}>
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
                data-off={!day.lessons && !day.events?.length}
                data-changed={day.changed}
                data-dim={!!active && !day[active] && day.date !== date}
                style={{
                  '--row': Math.floor(
                    (weekdayIndex(start) + numberOfDay(day.date) - 1) / 7,
                  ),
                }}
                data-visit={
                  marks.get(day.date) ??
                  (day.state === 'practice' ? 'planned' : undefined)
                }
                aria-label={
                  dayLabel(day) +
                  (term && boundary(term, day.date)
                    ? '. ' + boundary(term, day.date)
                    : '') +
                  (marks.has(day.date)
                    ? '. Практика · ' + shiftLabel[marks.get(day.date)!]
                    : '')
                }
                aria-pressed={day.date === date}
                aria-current={day.date === today ? 'date' : undefined}
                onClick={() => pick(day.date)}
              >
                <Ring day={day} />
                {day.date === milestone && (
                  <i aria-hidden="true" class="se-marker" />
                )}
                <span>{Number(day.date.slice(-2))}</span>
              </button>
            ))}
          </div>
          {term && milestone && (
            <div class="se-boundary">
              <button
                onClick={() => pick(milestone)}
                aria-label={
                  boundary(term, milestone) +
                  ' · ' +
                  dateLabel(milestone) +
                  ' · Перейти к дате'
                }
              >
                <Icon
                  name={milestone === term.first ? 'sparkle' : 'flag'}
                  size={16}
                />
                {dateLabel(milestone)} · {boundary(term, milestone)}
              </button>
              <button onClick={() => openSeason(seasonAt(term, milestone))}>
                {milestone === term.first ? 'Семестр' : 'Итоги'}{' '}
                <Icon name="caret-right" size={14} />
              </button>
            </div>
          )}
          {(period.days.some((d) => d.lessons) ||
            (!visits.length && !planned.length)) && (
            <div class="cal-totals" role="group" aria-label="За месяц">
              {metrics.map(([key, label]) => {
                const count = summary[key];
                return (
                  <button
                    key={key}
                    disabled={!count}
                    aria-pressed={active === key}
                    style={{ '--tone': 'var(--' + key + ')' }}
                    onClick={() =>
                      active === key ? setFilter(null) : jump(key)
                    }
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
          )}
          {desk && (
            <ShiftMonth
              today={today}
              planned={planned}
              visits={visits}
              select={pick}
            />
          )}
          {active && (
            <div class="cal-filter">
              <button
                aria-label="Предыдущая подходящая дата"
                disabled={matches.length < 2 && index === 0}
                onClick={() => step(-1)}
              >
                <Icon name="caret-left" size={16} />
              </button>
              <span aria-live="polite">
                {active === 'automatic'
                  ? 'Автопропуски'
                  : metrics.find(([k]) => k === active)?.[1]}{' '}
                ·{' '}
                {index < 0
                  ? 'дней ' + matches.length
                  : index + 1 + ' из ' + matches.length}
              </span>
              <button
                aria-label="Следующая подходящая дата"
                disabled={matches.length < 2 && index === 0}
                onClick={() => step(1)}
              >
                <Icon name="caret-right" size={16} />
              </button>
              <button
                aria-label="Сбросить фильтр"
                onClick={() => setFilter(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          )}
          {current?.changed && !desk?.substitutions && (
            <small class="cal-changed">Расписание изменено</small>
          )}
        </>
      )}
      {details && period && (
        <Sheet title="Итоги месяца" close={() => expand(false)}>
          <div class="cal-report">
            <div class="cal-rate">
              <strong>{pct(summary.rate)}</strong>
              <span>
                {title} {start.slice(0, 4)}
                <small>
                  {summary.rate === null
                    ? 'Нет данных для расчёта'
                    : 'Посещено ' +
                      summary.present +
                      ' из ' +
                      (summary.present + summary.absent)}
                </small>
              </span>
            </div>
            <button class="ny-view-stats" onClick={analytics}>
              {start > today
                ? 'Аналитика за текущий месяц'
                : 'Аналитика за ' + title}
              <Icon name="caret-right" size={16} />
            </button>
            <h3>По неделям</h3>
            {summary.weeks.map((week) => {
              const label =
                numberOfDay(week.first) +
                (week.first === week.last ? '' : '–' + numberOfDay(week.last));
              return (
                <button
                  class="cal-week"
                  key={week.first}
                  disabled={!week.target}
                  onClick={() => {
                    expand(false);
                    setFilter(null);
                    if (week.target) select(week.target);
                  }}
                >
                  <span>{label}</span>
                  <span class="cal-track">
                    <i style={{ width: (week.rate ?? 0) + '%' }} />
                  </span>
                  <strong>{pct(week.rate)}</strong>
                  {week.target && <Icon name="caret-right" size={14} />}
                </button>
              );
            })}
            {summary.automatic > 0 && (
              <button
                class="cal-find"
                onClick={() => {
                  expand(false);
                  jump('automatic');
                }}
              >
                Найти автопропуски · {summary.automatic}
                <Icon name="caret-right" size={16} />
              </button>
            )}
            <p>
              Уважительные причины и уроки без отметок в процент не входят.
              Нажми на неделю, чтобы перейти к урокам.
            </p>
          </div>
        </Sheet>
      )}
      {info && (
        <Sheet title="Журнал посещаемости" close={() => explain(false)}>
          <p>
            Кольцо показывает уроки за день. Опоздания и частичное присутствие
            входят в «Был». Серый участок — предстоящие уроки.
          </p>
          <p>
            Процент сверху открывает итоги по неделям. Нажми на счётчик под
            календарём, чтобы выделить нужные даты. Повторное нажатие снимает
            фильтр.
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
