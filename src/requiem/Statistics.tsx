import { TeacherFile } from './TeacherFile';
import { localDefaults } from './localTeachers';
import { useMemo, useState } from 'preact/hooks';
import {
  counted,
  percentage,
  studyInsights,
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

function Orbit({
  rate,
  children,
}: {
  rate: number | null;
  children: preact.ComponentChildren;
}) {
  const a = ((rate ?? 0) * Math.PI) / 50;
  return (
    <div class="na-orbit">
      <svg viewBox="0 0 240 240" aria-hidden="true">
        <defs>
          <linearGradient id="na-gradient" x1="0" x2="1" y1=".9" y2=".2">
            <stop stop-color="var(--user-accent)" />
            <stop offset=".58" stop-color="var(--rose)" />
            <stop offset="1" stop-color="#ffe7cc" />
          </linearGradient>
          <radialGradient id="na-lens" cx=".35" cy=".2" r=".82">
            <stop stop-color="var(--user-accent)" stop-opacity=".21" />
            <stop offset="1" stop-color="#12070f" stop-opacity=".18" />
          </radialGradient>
        </defs>
        <circle
          cx="120"
          cy="120"
          r="95"
          fill="url(#na-lens)"
          stroke="#ffdfef22"
        />
        <circle
          cx="120"
          cy="120"
          r="110"
          pathLength="300"
          stroke-dasharray=".65 2.35"
          fill="none"
          stroke="#ffe0ec5c"
          stroke-width="4"
        />
        <circle
          cx="120"
          cy="120"
          r="101"
          stroke="#fdd6d921"
          fill="none"
          stroke-width="7"
        />
        {!!rate && (
          <g transform="rotate(-90 120 120)" fill="none" stroke-linecap="round">
            <circle
              class="na-arc"
              cx="120"
              cy="120"
              r="101"
              stroke="url(#na-gradient)"
              stroke-width="7"
              pathLength="100"
              stroke-dasharray={rate + ' 100'}
            />
            <circle
              cx={120 + 101 * Math.cos(a)}
              cy={120 + 101 * Math.sin(a)}
              r="4"
              fill="white"
              class="na-dot"
            />
          </g>
        )}
      </svg>
      <div>{children}</div>
    </div>
  );
}

function Trend({
  records,
  end,
  length,
}: {
  records: Entry[];
  end: string;
  length: number;
}) {
  const series = useMemo(
    () => attendanceTrend(records, end, length),
    [records, end, length],
  );
  const [picked, pick] = useState<number | null>(null);
  const selected = picked === null ? null : series[picked];
  const x = (i: number) => ((i + 0.5) * 320) / series.length;
  const y = (n: number) => 106 - n * 0.94;
  const label = (b: (typeof series)[number]) =>
    dateLabel(b.from) + (b.to === b.from ? '' : ' – ' + dateLabel(b.to));
  return (
    <section class="na-trend">
      <header>
        <h2>Динамика</h2>
        <small>
          {selected
            ? label(selected)
            : length === 7
              ? 'По дням'
              : length === 28
                ? 'По 4 дня'
                : 'По 10 дней'}
        </small>
      </header>
      <div class="na-chart">
        <svg
          viewBox="0 0 320 118"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <linearGradient id="na-fill" x1="0" y1="0" x2="0" y2="1">
              <stop stop-color="var(--rose)" stop-opacity=".28" />
              <stop
                offset="1"
                stop-color="var(--user-accent)"
                stop-opacity="0"
              />
            </linearGradient>
          </defs>
          {[0, 50, 100].map((n) => (
            <path
              d={'M0 ' + y(n) + 'h320'}
              stroke="#ffe2f125"
              stroke-dasharray="3 4"
            />
          ))}
          {series.map((b, i) => {
            const previous = series[i - 1]?.rate;
            if (previous == null || b.rate === null) return null;
            const line =
              'M' + x(i - 1) + ' ' + y(previous) + 'L' + x(i) + ' ' + y(b.rate);
            return (
              <g>
                <path
                  d={line + ' V116 H' + x(i - 1) + 'Z'}
                  fill="url(#na-fill)"
                />
                <path
                  d={line}
                  stroke="var(--rose)"
                  stroke-width="2.1"
                  stroke-linecap="round"
                />
              </g>
            );
          })}
          {series.map((b, i) => (
            <g>
              {picked === i && (
                <path
                  d={'M' + x(i) + ' 0v118'}
                  stroke="var(--rose)"
                  stroke-opacity=".5"
                />
              )}
              {b.rate !== null && (
                <circle
                  cx={x(i)}
                  cy={y(b.rate)}
                  r={picked === i ? 5 : 3.3}
                  fill={picked === i ? '#fff' : 'var(--rose)'}
                  stroke="var(--ny-paper)"
                  stroke-width="1.5"
                />
              )}
            </g>
          ))}
        </svg>
        {series.map((b, i) => (
          <button
            aria-pressed={i === picked}
            aria-label={
              label(b) + ' · ' + (b.rate === null ? 'нет отметок' : pct(b.rate))
            }
            onClick={() => pick(picked === i ? null : i)}
          >
            <span>{pct(b.rate)}</span>
            <small>{Number(b.from.slice(-2))}</small>
          </button>
        ))}
      </div>
      {selected && (
        <p aria-live="polite">
          {selected.total
            ? 'Посещено ' +
              selected.attended +
              ' из ' +
              selected.total +
              ' · ' +
              pct(selected.rate)
            : 'Нет учтённых уроков'}
        </p>
      )}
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
              Преподаватель и цель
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
export function Statistics({
  d,
  editSubject,
  journal,
}: {
  d: Desk;
  editSubject: (id: string) => void;
  journal: (when?: string, start?: string) => void;
}) {
  const [length, choose] = useState(
    Number(d.records.find((r) => r.kind === 'workshop')?.data.stats_days ?? 28),
  );
  const [group, by] = useState<'subject' | 'day' | 'teacher'>('subject');
  const [names, setNames] = useState(() => localDefaults(d.username));
  const [grades, showGrades] = useState(false);
  const [detail, show] = useState<Detail | null>(null);
  const [info, explain] = useState(false);
  const end = d.date < d.today ? d.date : d.today;
  const { start, current, previous } = useMemo(
    () => studyInsights(d.records, end, length),
    [d.records, end, length],
  );
  const total = current.total,
    rate = percentage(total),
    prev = percentage(previous.total);
  const delta =
    rate === null || prev === null ? null : Math.round((rate - prev) * 10) / 10;
  const subjects = [...current.subjects.entries()].sort(
    (a, b) => (percentage(a[1]) ?? 101) - (percentage(b[1]) ?? 101),
  );
  const rows = d.records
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
  function subjectRow(
    id: string,
    c: Counts,
    subset?: Entry[],
    teacher?: string,
  ) {
    return breakdown(
      id,
      d.subjects[id]?.short ?? id,
      {
        counts: c,
        subject: id,
        target: targets.get(id) ?? defaultTarget,
        teacher,
      },
      () => subset ?? rows.filter((r) => r.data.subject === id),
    );
  }
  return (
    <section class="rq-card study-stats">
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
      <div class="na-range">
        {dateLabel(start)}
        {start.slice(0, 4) !== end.slice(0, 4)
          ? ' ' + start.slice(0, 4)
          : ''} — {dateLabel(end)} {end.slice(0, 4)}
      </div>
      {grades ? (
        <Grades entries={entries} subjects={d.subjects} />
      ) : !current.days ? (
        <div class="na-empty">
          <Orbit rate={null}>
            <strong>—</strong>
            <small>Нет отметок</small>
          </Orbit>
          <button onClick={() => journal()}>Открыть журнал</button>
        </div>
      ) : (
        <div class="na-board" key={start}>
          <div>
            <button
              class="na-summary"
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
              <Orbit rate={rate}>
                <strong>{pct(rate)}</strong>
                <span>
                  {rate === null
                    ? 'Нет учтённых уроков'
                    : 'Посещено ' +
                      (counted(total) - total.absent) +
                      ' из ' +
                      counted(total)}
                </span>
                {delta !== null ? (
                  <small class={delta > 0 ? 'positive' : ''}>
                    {delta > 0 ? '↑ +' : delta < 0 ? '↓ ' : ''}
                    {fmt(delta)} п. п.
                  </small>
                ) : (
                  <small>
                    Как считается <Icon name="info" size={14} />
                  </small>
                )}
              </Orbit>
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
              <Trend records={d.records} end={end} length={length} />
            )}
            <div
              class="na-switch"
              role="group"
              aria-label="Группировка посещаемости"
            >
              {(
                [
                  ['subject', 'Предметы'],
                  ['teacher', 'Преподаватели'],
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
            {group === 'teacher' ? (
              <>
                <TeacherFile desk={d} names={names} onChange={setNames} />
                {groupTeachers(rows, d, names).map((t) => (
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
                ))}
              </>
            ) : (
              <ul class="study-bars">
                {group === 'subject'
                  ? subjects.map(([id, c]) => subjectRow(id, c))
                  : current.weekdays.map(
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
            дисциплин могут быть свои правила.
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
