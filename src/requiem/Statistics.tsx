import { useMemo, useState } from 'preact/hooks';
import {
  counted,
  percentage,
  studyInsights,
  attendanceWindow,
  attendanceTrend,
  attendanceTone,
  defaultTarget,
  groupTeachers,
  type Counts,
} from './studyInsights';
import { weekdayIndex } from '../core/time';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import type { Desk, Entry } from './client';
import './analytics.css';

const fmt = (n: number) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: 1 });
const pct = (n: number | null) => (n === null ? '—' : fmt(n) + '%');
const dateLabel = (d: string) =>
  new Date(d + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
const statuses = {
  present: 'Был весь урок',
  absent: 'Пропуски',
  late: 'Опоздания',
  partial: 'Часть урока',
  excused: 'По уважительной причине',
};
const days = [
  'Понедельник',
  'Вторник',
  'Среда',
  'Четверг',
  'Пятница',
  'Суббота',
  'Воскресенье',
];

function SilkSummary() {
  return (
    <svg
      class="na-silk"
      viewBox="0 0 360 134"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="na-strand" x1="0" x2="1" y1="0" y2="0">
          <stop stop-color="var(--user-accent)" stop-opacity="0" />
          <stop offset=".34" stop-color="var(--rose)" stop-opacity=".28" />
          <stop offset=".7" stop-color="#ffe2ce" />
          <stop offset="1" stop-color="var(--user-accent)" stop-opacity=".28" />
        </linearGradient>
      </defs>
      {[0, 1].map((layer) => (
        <g key={layer} fill="none" stroke="url(#na-strand)" stroke-width=".72">
          {Array.from({ length: 36 }, (_, i) => (
            <path
              key={i}
              opacity={0.56 - i * 0.013}
              d={
                layer === 0
                  ? 'M75 132 C163 ' +
                    (139 - i * 2) +
                    ' 197 ' +
                    (110 + i * 1.6) +
                    ' 253 ' +
                    (44 + i * 0.9) +
                    ' S340 ' +
                    (20 + i * 2.7) +
                    ' 390 88'
                  : 'M110 100 C200 ' +
                    (32 + i * 2.2) +
                    ' 239 ' +
                    (115 + i * 0.7) +
                    ' 290 ' +
                    (76 - i * 0.55) +
                    ' S350 ' +
                    (30 - i * 2) +
                    ' 398 46'
              }
            />
          ))}
        </g>
      ))}
    </svg>
  );
}

type Interval = ReturnType<typeof attendanceTrend>[number];
function intervalLabel(b: Interval) {
  if (b.from === b.to) return dateLabel(b.from);
  return (
    (b.from.slice(0, 7) === b.to.slice(0, 7)
      ? Number(b.from.slice(-2))
      : dateLabel(b.from)) +
    '–' +
    dateLabel(b.to)
  );
}

function Trend({
  records,
  end,
  length,
  open,
}: {
  records: Entry[];
  end: string;
  length: number;
  open: (b: Interval, missed: boolean) => void;
}) {
  const series = useMemo(
    () => attendanceTrend(records, end, length),
    [records, end, length],
  );
  const [picked, pick] = useState<number | null>(null);
  const [missed, setMissed] = useState(false);
  const active =
    picked ??
    series.reduce((last, b, i) => (b.total ? i : last), series.length - 1);
  const selected = series[active];
  const canOpen =
    selected.total > 0 && (!missed || selected.attended < selected.total);
  const value = (b: Interval) =>
    b.rate === null ? null : missed ? b.total - b.attended : b.rate;
  const label = (b: Interval) =>
    b.rate === null
      ? 'Нет отметок'
      : missed
        ? String(b.total - b.attended)
        : pct(b.rate);
  const max = missed
    ? Math.max(
        2,
        2 * Math.ceil(Math.max(...series.map((b) => value(b) ?? 0)) / 2),
      )
    : 100;
  const x = (i: number) => ((i + 0.5) * 320) / series.length;
  const y = (n: number) => 112 - (n * 100) / max;
  const paths: { line: string; start: number }[] = [];
  series.forEach((b, i) => {
    const n = value(b);
    if (n === null) return;
    const prev = i ? value(series[i - 1]) : null;
    if (prev === null)
      paths.push({ line: 'M' + x(i) + ' ' + y(n), start: x(i) });
    else {
      const dx = (x(i) - x(i - 1)) * 0.42;
      const path = paths[paths.length - 1];
      path.line +=
        ' C' +
        (x(i - 1) + dx) +
        ' ' +
        y(prev) +
        ' ' +
        (x(i) - dx) +
        ' ' +
        y(n) +
        ' ' +
        x(i) +
        ' ' +
        y(n);
    }
  });
  const selectAt = (el: HTMLElement, clientX: number) => {
    const bounds = el.getBoundingClientRect();
    pick(
      Math.max(
        0,
        Math.min(
          series.length - 1,
          Math.floor(((clientX - bounds.left) / bounds.width) * series.length),
        ),
      ),
    );
  };
  return (
    <section class="na-trend" data-missed={missed}>
      <header>
        <h2>Динамика</h2>
        <div class="na-metric" role="group" aria-label="Показатель графика">
          <button
            aria-pressed={!missed}
            aria-label="Посещаемость в процентах"
            onClick={() => setMissed(false)}
          >
            %
          </button>
          <button aria-pressed={missed} onClick={() => setMissed(true)}>
            Пропуски
          </button>
        </div>
      </header>
      <div class="na-plot">
        <div class="na-scale" aria-hidden="true">
          {[max, max / 2, 0].map((n) => (
            <span key={n}>
              {n}
              {!missed ? '%' : ''}
            </span>
          ))}
        </div>
        <div
          class="na-chart"
          role="group"
          aria-label={
            missed ? 'Пропущенные уроки' : 'Процент посещённых уроков'
          }
          onPointerDown={(e) => {
            if (e.isPrimary && e.button === 0) {
              e.currentTarget.setPointerCapture(e.pointerId);
              selectAt(e.currentTarget, e.clientX);
            }
          }}
          onPointerMove={(e) => {
            if (e.currentTarget.hasPointerCapture(e.pointerId))
              selectAt(e.currentTarget, e.clientX);
          }}
          onKeyDown={(e) => {
            if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
              e.preventDefault();
              const next = Math.max(
                0,
                Math.min(
                  series.length - 1,
                  active + (e.key === 'ArrowRight' ? 1 : -1),
                ),
              );
              e.currentTarget.querySelectorAll('button')[next].focus();
              pick(next);
            }
          }}
        >
          <svg
            viewBox="0 0 320 124"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="na-fill"
                gradientUnits="userSpaceOnUse"
                x1="0"
                y1="10"
                x2="0"
                y2="115"
              >
                <stop stop-color="var(--curve)" stop-opacity=".36" />
                <stop
                  offset="1"
                  stop-color="var(--user-accent)"
                  stop-opacity=".01"
                />
              </linearGradient>
              <linearGradient
                id="na-trace"
                gradientUnits="userSpaceOnUse"
                x1="0"
                x2="320"
                y1="0"
                y2="0"
              >
                <stop stop-color="var(--curve)" />
                <stop offset=".55" stop-color="var(--shine)" />
                <stop offset="1" stop-color="var(--curve)" />
              </linearGradient>
            </defs>
            {[12, 62, 112].map((n) => (
              <path
                key={n}
                d={'M0 ' + n + 'h320'}
                stroke="#ffe2f126"
                stroke-dasharray="3 5"
              />
            ))}
            {paths.map(({ line, start }, i) => (
              <g key={i}>
                <path
                  d={line + ' V112 H' + start + ' Z'}
                  fill="url(#na-fill)"
                />
                <path
                  d={line}
                  fill="none"
                  stroke="url(#na-trace)"
                  stroke-width="2.3"
                  stroke-linecap="round"
                />
              </g>
            ))}
            <path
              d={'M' + x(active) + ' 2V122'}
              stroke="var(--curve)"
              opacity=".6"
              stroke-dasharray="3 3"
            />
          </svg>
          {series.map((b, i) => {
            const n = value(b);
            return (
              <button
                key={b.from}
                aria-pressed={i === active}
                aria-label={
                  intervalLabel(b) +
                  ' · ' +
                  (n === null
                    ? 'нет учтённых уроков'
                    : missed
                      ? 'Пропущено ' + n
                      : pct(n))
                }
                onClick={() => pick(i)}
                onFocus={() => pick(i)}
              >
                {n !== null && <i style={{ top: (y(n) / 124) * 100 + '%' }} />}
                <small>{Number(b.from.slice(-2))}</small>
              </button>
            );
          })}
        </div>
      </div>
      <button
        class="na-reading"
        aria-live="polite"
        disabled={!canOpen}
        onClick={() => open(selected, missed)}
      >
        <span>
          {intervalLabel(selected)}
          <small>
            {!selected.total
              ? 'Нет учтённых уроков'
              : missed
                ? 'Посещаемость ' + pct(selected.rate)
                : 'Посещено ' + selected.attended + ' из ' + selected.total}
          </small>
        </span>
        <strong>{selected.total ? label(selected) : '—'}</strong>
        {canOpen && <Icon name="caret-right" size={16} />}
      </button>
    </section>
  );
}

type Summary = {
  counts: Counts;
  target: number;
  subject?: string;
  teacher?: string;
  week?: ReturnType<typeof studyInsights>['current']['weeklyDates'][number];
};
type Detail = { title: string; rows: Entry[]; summary?: Summary };
function DetailSheet({
  detail,
  close,
  journal,
  subjects,
  editSubject,
}: {
  detail: Detail;
  close: () => void;
  journal: (when: string, start: string) => void;
  subjects: Desk['subjects'];
  editSubject: (id: string) => void;
}) {
  const [selected, pick] = useState<string | null>(null);
  const { summary } = detail;
  const week = summary?.week;
  const total = summary ? counted(summary.counts) : 0;
  const rate = summary ? percentage(summary.counts) : null;
  return (
    <Sheet title={detail.title} close={close}>
      {summary && (
        <div
          class="na-detail"
          data-attendance={attendanceTone(rate, summary.target)}
        >
          {summary.teacher && <small>{summary.teacher}</small>}
          <div class="na-result">
            <strong>{pct(rate)}</strong>
            <div>
              {total
                ? 'Посещено ' + (total - summary.counts.absent) + ' из ' + total
                : 'Нет учтённых уроков'}
              <small>
                {week ? 'Ориентир' : 'Цель'} · {summary.target}%
              </small>
            </div>
          </div>
          {week && week.logged > 0 && (
            <div class="na-dates">
              <div>
                Дней с пропусками{' '}
                <b>
                  {week.missed} из {week.logged}
                </b>
              </div>
              <div class="na-days">
                {week.dates.map(({ date, missed }) => (
                  <button
                    key={date}
                    data-missed={missed}
                    aria-pressed={selected === date}
                    aria-label={
                      dateLabel(date) +
                      (missed ? ' · есть пропуск' : ' · без пропусков')
                    }
                    onClick={() => pick(selected === date ? null : date)}
                  >
                    <Icon name={missed ? 'x' : 'check'} size={15} />
                    {dateLabel(date)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {summary.subject && (
            <button
              class="na-profile"
              onClick={() => {
                close();
                editSubject(summary.subject!);
              }}
            >
              <Icon name="pencil-simple" size={16} />
              Цель и правила учёта
            </button>
          )}
        </div>
      )}
      <div class="na-list">
        {detail.rows
          .filter((r) => !selected || r.data.date === selected)
          .map((r) => (
            <button
              key={r.id}
              onClick={() => journal(String(r.data.date), String(r.data.start))}
            >
              <span>
                {subjects[String(r.data.subject)]?.short ?? r.data.subject}
                <small>
                  {dateLabel(String(r.data.date))} · {r.data.start}–{r.data.end}
                </small>
              </span>
              <small data-tone={r.data.status}>
                {statuses[r.data.status as keyof Counts]}
              </small>
              <Icon name="caret-right" size={16} />
            </button>
          ))}
      </div>
    </Sheet>
  );
}
function attendanceRows(records: Entry[], start: string, end: string) {
  return records
    .filter(
      (r) =>
        r.kind === 'attendance' &&
        !r.schedule_conflict &&
        String(r.data.date) >= start &&
        String(r.data.date) <= end,
    )
    .sort((a, b) =>
      (String(b.data.date) + b.data.start).localeCompare(
        String(a.data.date) + a.data.start,
      ),
    );
}
export function MiniAttendance({
  d,
  length,
  stats,
  journal,
  editSubject,
}: {
  d: Desk;
  length: number;
  stats: () => void;
  journal: (when: string, start: string) => void;
  editSubject: (id: string) => void;
}) {
  const [detail, show] = useState<Detail | null>(null);
  const end = d.date < d.today ? d.date : d.today;
  const windowed = useMemo(()=>attendanceWindow(d,end,length),[d,end,length]);
  const { start, current } = useMemo(
    () => studyInsights(windowed.records, end, windowed.days),
    [windowed, end],
  );
  const rate = percentage(current.total);
  const subjects = [...current.subjects]
    .filter(([, counts]) => counted(counts) > 0)
    .sort((a, b) => percentage(a[1])! - percentage(b[1])!)
    .slice(0, 3);
  return (
    <>
      <button
        class="mini-total"
        onClick={stats}
        aria-label={'Открыть аналитику за ' + length + ' дней'}
      >
        <span>
          <strong>{pct(rate)}</strong>
          <small>
            {windowed.days} дн. · {dateLabel(start)} – {dateLabel(end)}
          </small>
        </span>
        <Icon name="arrow-right" size={22} />
      </button>
      {subjects.length > 0 ? (
        <small class="mini-caption">Самая низкая посещаемость</small>
      ) : (
        <small>Нет учтённых уроков за этот период</small>
      )}
      {subjects.map(([id, c]) => {
        const n = percentage(c)!;
        const title = d.subjects[id]?.short ?? id;
        const target =
          d.stats.find((stat) => stat.subject === id)?.target ?? defaultTarget;
        return (
          <button
            key={id}
            class="risk-row"
            data-attendance={attendanceTone(n, target)}
            aria-haspopup="dialog"
            onClick={() =>
              show({
                title,
                summary: { counts: c, subject: id, target },
                rows: attendanceRows(d.records, start, end).filter(
                  (r) => r.data.subject === id,
                ),
              })
            }
          >
            <span>{title}</span>
            <progress
              value={n}
              max={100}
              aria-label={'Посещаемость · ' + title}
            />
            <b>{pct(n)}</b>
            <Icon name="caret-right" size={14} />
          </button>
        );
      })}
      {detail && (
        <DetailSheet
          detail={detail}
          close={() => show(null)}
          subjects={d.subjects}
          journal={journal}
          editSubject={editSubject}
        />
      )}
    </>
  );
}
export function Statistics({
  d,
  length,
  choose,
  editSubject,
  journal,
}: {
  d: Desk;
  length: number;
  choose: (n: number) => void;
  editSubject: (id: string) => void;
  journal: (when?: string, start?: string) => void;
}) {
  const [group, by] = useState<'subject' | 'day'>('subject');
  const [grades, showGrades] = useState(false);
  const [detail, show] = useState<Detail | null>(null);
  const [info, explain] = useState(false);
  const end = d.date < d.today ? d.date : d.today;
  const windowed = useMemo(()=>attendanceWindow(d,end,length),[d,end,length]);
  const { start, current, previous } = useMemo(
    () => studyInsights(windowed.records, end, windowed.days),
    [windowed, end],
  );
  const total = current.total,
    rate = percentage(total),
    prev = percentage(previous.total);
  const delta =
    rate === null || prev === null ? null : Math.round((rate - prev) * 10) / 10;
  const rows = attendanceRows(d.records, start, end);
  const inspect = (title: string, filter: (r: Entry) => boolean) =>
    show({ title, rows: rows.filter(filter) });
  const entries = d.records.filter(
    (r) =>
      r.kind === 'grade' &&
      String(r.data.date) >= start &&
      String(r.data.date) <= end,
  );
  const targets = new Map(d.stats.map((stat) => [stat.subject, stat.target]));
  function breakdown(
    key: string,
    title: string,
    summary: Summary,
    getRows: () => Entry[],
  ) {
    const n = percentage(summary.counts);
    return (
      <li key={key} data-attendance={attendanceTone(n, summary.target)}>
        <button
          aria-haspopup="dialog"
          onClick={() => show({ title, rows: getRows(), summary })}
        >
          <span>{title}</span>
          <b>{pct(n)}</b>
          <Icon name="caret-right" size={14} />
          {n === null ? (
            <i class="na-no-rate" aria-label="Нет учтённых уроков" />
          ) : (
            <progress
              max={100}
              value={n}
              aria-label={'Посещаемость · ' + title}
            />
          )}
        </button>
      </li>
    );
  }
  function subjectRow(id: string, c: Counts, subset: Entry[], teacher: string) {
    return breakdown(
      id,
      d.subjects[id]?.short ?? id,
      {
        counts: c,
        subject: id,
        target: targets.get(id) ?? defaultTarget,
        teacher,
      },
      () => subset,
    );
  }
  return (
    <section class="rq-card study-stats">
      <header class="ny-section-head">
        <h1>Аналитика</h1>
        <button onClick={() => journal()} aria-label="Открыть журнал на выбранную дату">
          <Icon name="calendar-dots" size={17} /> Журнал
        </button>
      </header>
      <div class="ny-stats-controls">
        <div class="na-tabs">
          <button aria-pressed={!grades} onClick={() => showGrades(false)}>
            Посещаемость
          </button>
          <button aria-pressed={grades} onClick={() => showGrades(true)}>
            Оценки
          </button>
        </div>
        <div class="na-period">
          {[7, 28, 90].map((n) => (
            <button aria-pressed={n === length} onClick={() => choose(n)}>
              {n} дней
            </button>
          ))}
        </div>
      </div>
      <div class="na-range">
        {dateLabel(start)}
        {start.slice(0, 4) !== end.slice(0, 4)
          ? ' ' + start.slice(0, 4)
          : ''} — {dateLabel(end)} {end.slice(0, 4)}
      </div>
      {d.semester && !grades && <div class="ny-semester">
        {end >= d.semester.first
          ? <button onClick={() => journal(d.semester?.last)}>Журнал за декабрь</button>
          : end > d.semester.last && <span>Занятия до {new Date(d.semester.last + 'T12:00Z')
              .toLocaleDateString('ru-RU', {day: 'numeric', month: 'long', timeZone: 'UTC'})}</span>}
      </div>}
      {grades ? (
        <Grades entries={entries} subjects={d.subjects} />
      ) : !current.days ? (
        <div class="na-empty">
          <p>Нет отметок за выбранный период</p>
          <button onClick={() => journal()}>Открыть журнал</button>
        </div>
      ) : (
        <div class="na-board" key={start}>
          <div>
            <button
              class="na-summary"
              data-attendance={attendanceTone(rate)}
              aria-label={
                'Посещено ' +
                (counted(total) - total.absent) +
                ' из ' +
                counted(total) +
                ' · ' +
                pct(rate) +
                '. Как рассчитана посещаемость'
              }
              onClick={() => explain(true)}
            >
              <SilkSummary />
              <span class="na-headline">
                <strong>{pct(rate)}</strong>
                {delta !== null && (
                  <small class="na-delta" data-direction={Math.sign(delta)}>
                    {delta > 0 ? '+' : ''}
                    {fmt(delta)} п. п.
                  </small>
                )}
              </span>
              <span class="na-count">
                {rate === null
                  ? 'Нет учтённых уроков'
                  : 'Посещено ' +
                    (counted(total) - total.absent) +
                    ' из ' +
                    counted(total)}
                <Icon name="info" size={16} />
              </span>
              {rate !== null && (
                <>
                  <span class="na-gauge" aria-hidden="true">
                    <i style={{ width: rate + '%' }} />
                    <b style={{ left: defaultTarget + '%' }} />
                  </span>
                  <span class="na-guide">
                    <span>Ориентир {defaultTarget}%</span>
                    <span>
                      {rate === defaultTarget
                        ? 'Достигнут'
                        : (rate > defaultTarget ? 'Выше на ' : 'Ниже на ') +
                          fmt(Math.abs(defaultTarget - rate)) +
                          ' п. п.'}
                    </span>
                  </span>
                </>
              )}
            </button>
            <div class="na-facts">
              {(['absent', 'late', 'excused'] as const).map((key) => (
                <button
                  data-tone={key}
                  disabled={!total[key]}
                  onClick={() =>
                    inspect(statuses[key], (r) => r.data.status === key)
                  }
                >
                  <b>{total[key]}</b>
                  <span>
                    {key === 'excused' ? 'Уважительные' : statuses[key]}
                    {total[key] > 0 && <Icon name="caret-right" size={12} />}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div>
            {rate !== null && (
              <Trend
                records={windowed.records}
                end={end}
                length={windowed.days}
                open={(b, missed) => {
                  const subset = rows.filter(
                    (r) =>
                      String(r.data.date) >= b.from &&
                      String(r.data.date) <= b.to &&
                      r.data.status !== 'excused',
                  );
                  show({
                    title:
                      (missed ? 'Пропуски · ' : 'Уроки · ') + intervalLabel(b),
                    rows: missed
                      ? subset.filter((r) => r.data.status === 'absent')
                      : subset,
                  });
                }}
              />
            )}
            <div
              class="na-switch"
              role="group"
              aria-label="Группировка посещаемости"
            >
              {(
                [
                  ['subject', 'Предметы'],
                  ['day', 'Дни недели'],
                ] as const
              ).map(([id, label]) => (
                <button
                  key={id}
                  aria-pressed={group === id}
                  onClick={() => by(id)}
                >
                  {label}
                </button>
              ))}
            </div>
            {group === 'subject' ? (
              groupTeachers(rows, d).map((t) => (
                <section key={t.name} class="na-teacher">
                  <h3>
                    <Icon name="chalkboard-teacher" size={19} />
                    {t.name || 'Преподаватель не указан'}
                  </h3>
                  <ul class="study-bars">
                    {[...t.subjects]
                      .sort(
                        ([, a], [, b]) =>
                          (percentage(a.counts) ?? 101) -
                          (percentage(b.counts) ?? 101),
                      )
                      .map(([id, part]) =>
                        subjectRow(id, part.counts, part.rows, t.name),
                      )}
                  </ul>
                </section>
              ))
            ) : (
              <ul class="study-bars">
                {current.weekdays.map(
                  (c, i) =>
                    counted(c) + c.excused > 0 &&
                    breakdown(
                      days[i],
                      days[i],
                      {
                        counts: c,
                        target: defaultTarget,
                        week: current.weeklyDates[i],
                      },
                      () =>
                        rows.filter(
                          (r) => weekdayIndex(String(r.data.date)) === i,
                        ),
                    ),
                )}
              </ul>
            )}
          </div>
        </div>
      )}
      {info && (
        <Sheet title="Посещаемость" close={() => explain(false)}>
          <p>
            {dateLabel(start)} — {dateLabel(end)} · {pct(rate)}
          </p>
          <p>
            В расчёт входят полные и частичные посещения, опоздания и пропуски.
            Уважительные причины и уроки без отметок исключены. У отдельных
            дисциплин могут быть свои правила. Общий ориентир — {defaultTarget}
            %.
            {delta !== null &&
              ' Изменение в процентных пунктах показано относительно предыдущего периода такой же длины.'}
          </p>
          <p>
            {prev === null
              ? 'За предыдущий период нет данных.'
              : 'Предыдущие ' +
                length +
                ' дней · ' +
                pct(prev) +
                ' (' +
                counted(previous.total) +
                ' ур.)'}
          </p>
          <div class="na-ledger">
            {Object.entries(statuses).map(([k, label]) => (
              <div>
                {label}
                <b>{total[k as keyof Counts]}</b>
              </div>
            ))}
            <div>
              Дней с отметками<b>{current.days}</b>
            </div>
            <div>
              Минут на уроках
              <b>
                {total.present + total.absent + total.partial
                  ? current.knownMinutes
                  : '—'}
              </b>
            </div>
            <div>
              Пропущено минут
              <b>
                {total.present + total.absent + total.partial
                  ? current.missedMinutes
                  : '—'}
              </b>
            </div>
            <div>
              Отработок
              <b>
                {current.makeupCount} · {current.makeupMinutes} мин
              </b>
            </div>
          </div>
          <p>
            Минуты подсчитаны только для записей с известной длительностью
            присутствия.
          </p>
        </Sheet>
      )}
      {detail && (
        <DetailSheet
          detail={detail}
          close={() => show(null)}
          subjects={d.subjects}
          journal={journal}
          editSubject={editSubject}
        />
      )}
    </section>
  );
}

function Grades({
  entries,
  subjects,
}: {
  entries: Entry[];
  subjects: Desk['subjects'];
}) {
  const mean = (values: Entry[]) =>
    fmt(
      values.reduce((sum, r) => sum + Number(r.data.grade), 0) / values.length,
    );
  const groups = [...new Set(entries.map((r) => String(r.data.subject)))];
  return (
    <div class="na-grades">
      {entries.length ? (
        <>
          <header>
            <strong>{mean(entries)}</strong>
            <span>
              Средний балл<small>Оценок за период · {entries.length}</small>
            </span>
          </header>
          <div class="na-hist">
            {[5, 4, 3, 2].map((n) => {
              const count = entries.filter(
                (r) => Number(r.data.grade) === n,
              ).length;
              return (
                <div>
                  <b>{count}</b>
                  <i
                    style={{ height: (112 * count) / entries.length + 'px' }}
                  />
                  <small>{n}</small>
                </div>
              );
            })}
          </div>
          {groups.map((key) => {
            const values = entries.filter((r) => r.data.subject === key);
            return (
              <details key={key}>
                <summary>
                  {subjects[key]?.short ?? key} · {mean(values)}
                </summary>
                {values.map((r) => (
                  <p>
                    {dateLabel(String(r.data.date))} · {r.data.grade}
                  </p>
                ))}
              </details>
            );
          })}
        </>
      ) : (
        <p>За выбранный период оценок пока нет.</p>
      )}
    </div>
  );
}
