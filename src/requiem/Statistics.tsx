import { useSwipe } from '../ui/swipe';
import { SemesterReview } from './SemesterReview';
import { seasonAt, seasonName, type Season, type Lens } from './terms';
import { SubjectGoals } from './SubjectGoals';
import { useLayoutEffect, useMemo, useState } from 'preact/hooks';
import {
  gradesIn,
  creditOf,
  creditScore,
  type Counts,
  studyInsights,
  studyPeriod,
  attendanceTrend,
  attendanceTone,
  defaultTarget,
  groupTeachers,
} from './studyInsights';
import { weekdayIndex } from '../core/time';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import type { Desk, Entry } from './client';
import './analytics.css';
import {
  useOutlook,
  WeekLink,
  StudyWeek,
  type WeekSelection,
} from './StudyWeek';
import { GradeProgress } from './GradeProgress';
import './outlook.css';

import { dateLabel, pct, fmt } from './MiniAttendance';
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

function Orbit({ rate }: { rate: number | null }) {
  const turn = (p: number) => 'rotate(' + (p * 3.6 - 90) + ' 80 80)';
  return (
    <svg class="na-orbit" viewBox="0 0 160 160" aria-hidden="true">
      <defs>
        <radialGradient id="na-eclipse" cx=".35" cy=".29" r=".7">
          <stop stop-color="#f8a695" />
          <stop offset=".42" stop-color="#ca5f85" />
          <stop offset=".78" stop-color="#632446" />
          <stop offset="1" stop-color="#36192f" />
        </radialGradient>
        <linearGradient id="na-rim" x1="0" x2="1" y1="0" y2="1">
          <stop stop-color="var(--meter-start)" />
          <stop offset=".78" stop-color="var(--meter-end)" />
          <stop offset="1" stop-color="#fff5df" />
        </linearGradient>
        <radialGradient id="na-halo">
          <stop stop-color="#ff719a" stop-opacity=".48" />
          <stop offset="1" stop-color="#ff709a" stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle cx="80" cy="80" r="80" fill="url(#na-halo)" />
      <g class="na-saturn">
        <g transform="rotate(-27 80 80)" stroke="#ffdfc5" fill="none">
          <ellipse cx="80" cy="80" rx="76" ry="15" opacity=".32" />
          <ellipse cx="80" cy="80" rx="45" ry="9" opacity=".64" />
          <circle
            cx="80"
            cy="80"
            r="27"
            stroke="none"
            fill="url(#na-eclipse)"
          />
          <path d="M4 80a76 15 0 0 0 152 0" opacity=".55" />
          <path d="M35 80a45 9 0 0 0 90 0" stroke-width="1.6" />
          <circle cx="141" cy="89" r="1.5" fill="#fffada" />
        </g>
      </g>
      <circle
        cx="80"
        cy="80"
        r="62"
        pathLength="100"
        stroke-dasharray=".22 1.78"
        stroke-width="4"
        stroke="#ffe0ec55"
        fill="none"
      />
      <circle
        cx="80"
        cy="80"
        r="54"
        stroke="#ffe3ec29"
        stroke-width="5"
        fill="none"
      />
      {rate !== null && (
        <>
          <circle
            class="na-arc"
            cx="80"
            cy="80"
            r="54"
            pathLength="100"
            stroke="url(#na-rim)"
            stroke-width="5"
            stroke-dasharray="100"
            stroke-dashoffset={100 - rate}
            stroke-linecap={rate ? 'round' : 'butt'}
            fill="none"
            transform={turn(0)}
          />
          <g transform={turn(defaultTarget)}>
            <path d="M126 80h16" stroke="#fff6e2" stroke-width="2" />
          </g>
          <g
            class="na-star"
            style={{ transform: 'rotate(' + (rate * 3.6 - 90) + 'deg)' }}
          >
            <path
              d="M134 69 Q135 79 142 80 Q135 81 134 91 Q133 81 126 80 Q133 79 134 69"
              fill="#fff9e4"
            />
          </g>
        </>
      )}
      {Array.from({ length: 34 }, (_, i) => (
        <circle
          key={i}
          cx={(i * 73 + 21) % 160}
          cy={(i * 41 + 12) % 160}
          r={i % 4 ? 0.6 : 1.15}
          fill="#fff4e1"
          opacity=".56"
        />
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
  picked,
  pick,
  missed,
  setMissed,
  open,
}: {
  records: Entry[];
  end: string;
  length: number;
  picked: number | null;
  pick: (index: number) => void;
  missed: boolean;
  setMissed: (v: boolean) => void;
  open: (b: Interval, missed: boolean) => void;
}) {
  const series = useMemo(
    () => attendanceTrend(records, end, length),
    [records, end, length],
  );
  const active =
    picked !== null && series[picked]
      ? picked
      : series.reduce((last, b, i) => (b.total ? i : last), series.length - 1);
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
        <div>
          <h2>Динамика</h2>
          {!missed && (
            <span class="na-baseline">Ориентир {defaultTarget}%</span>
          )}
        </div>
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
          key={end + length}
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
            if (['ArrowRight', 'ArrowLeft', 'Home', 'End'].includes(e.key)) {
              e.preventDefault();
              const next =
                e.key === 'Home'
                  ? 0
                  : e.key === 'End'
                    ? series.length - 1
                    : Math.max(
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
            {!missed && (
              <path
                d={'M0 ' + y(defaultTarget) + 'h320'}
                stroke="#a3e6c6"
                stroke-dasharray="5 5"
                opacity=".59"
              />
            )}
            {!missed &&
              paths.map(({ line, start }, i) => (
                <g key={i} class="na-curve">
                  <path
                    d={line + ' V112 H' + start + ' Z'}
                    fill="url(#na-fill)"
                  />
                  <path
                    d={line}
                    fill="none"
                    pathLength="1"
                    stroke="url(#na-trace)"
                    stroke-width="2.3"
                    stroke-linecap="round"
                  />
                </g>
              ))}
            <path
              class="na-cursor"
              d="M0 2V122"
              style={{ transform: 'translateX(' + x(active) + 'px)' }}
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
                {missed && n != null && n > 0 && (
                  <span
                    class="na-bar"
                    style={{ height: ((112 - y(n)) / 124) * 100 + '%' }}
                  />
                )}
                {n !== null && <i style={{ top: (y(n) / 124) * 100 + '%' }} />}
                <small>
                  {length > 35
                    ? b.from.slice(8) + '.' + b.from.slice(5, 7)
                    : Number(b.from.slice(-2))}
                </small>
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
  score: ReturnType<typeof creditScore>;
  target: number;
  subject?: string;
  teacher?: string;
  week?: ReturnType<typeof studyInsights>['current']['weeklyDates'][number];
};
type Detail = { title: string; rows: Entry[]; summary?: Summary };
function DetailSheet({
  detail,
  initial,
  close,
  journal,
  subjects,
  editSubject,
}: {
  detail: Detail;
  initial?: Review;
  close: () => void;
  journal: (
    when: string,
    start: string,
    selected: string | null,
    top: number,
  ) => void;
  subjects: Desk['subjects'];
  editSubject: (id: string) => void;
}) {
  const [selected, pick] = useState(initial?.selected ?? null);
  const { summary } = detail;
  const week = summary?.week;
  const total = summary?.score.lessons ?? 0;
  const rate = summary?.score.rate ?? null;
  return (
    <Sheet title={detail.title} close={close} scroll={initial?.top}>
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
                ? summary.subject &&
                  summary.score.single &&
                  summary.score.single.possible !== total
                  ? 'Зачтено ' +
                    summary.score.single.earned +
                    ' из ' +
                    summary.score.single.possible +
                    ' мин'
                  : 'Посещено ' + summary.score.attended + ' из ' + total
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
        {!detail.rows.length && <p>Больше нет уроков с этой отметкой.</p>}
        {detail.rows
          .filter((r) => !selected || r.data.date === selected)
          .map((r) => (
            <button
              key={r.id}
              onClick={(e) =>
                journal(
                  String(r.data.date),
                  String(r.data.start),
                  selected,
                  e.currentTarget.closest('dialog')?.scrollTop ?? 0,
                )
              }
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
type Filter =
  | { kind: 'status'; key: keyof Counts }
  | { kind: 'subject'; id: string }
  | { kind: 'day'; index: number }
  | { kind: 'range'; from: string; to: string; title: string };

export type Review = {
  season?: Lens;
  scope?: Season;
  overview?: boolean;
  length: number | 'month' | 'term';
  group: 'subject' | 'day';
  grades: boolean;
  week?: WeekSelection;
  picked: number | null;
  missed: boolean;
  filter: Filter | null;
  goals?: 'all' | 'below' | null;
  selected?: string | null;
  top?: number;
};

export function Statistics({
  d,
  length,
  choose,
  editSubject,
  initial,
  remember,
  journal: visit,
  draft,
  reload,
  openWork,
  addGrade,
}: {
  d: Desk;
  length: number | 'month' | 'term';
  choose: (n: number | 'month' | 'term') => void;
  editSubject: (id: string) => void;
  initial?: Review;
  remember: { current: Review | undefined };
  draft: { current: { key: string; skip: Set<string> } | null };
  reload: () => Promise<void>;
  openWork: (id: string) => void;
  addGrade: (when?: string) => void;
  journal: (when?: string, start?: string, view?: Review) => void;
}) {
  const swipe = useSwipe();
  const periodSwipe = useSwipe();
  const [group, by] = useState<'subject' | 'day'>(initial?.group ?? 'subject');
  const [grades, showGrades] = useState(initial?.grades ?? false);
  const [weekly, showWeek] = useState(!!initial?.week);
  const t = d.semester;
  const [summary, showSummary] = useState(!!initial?.overview);
  const overview = !!t && summary;
  const [lens, showLens] = useState<Lens>(
    initial?.season ?? (t ? seasonAt(t, d.date) : 'autumn'),
  );
  const [anchor, setScope] = useState<Season | undefined>(initial?.scope);
  const scope =
    anchor ??
    (length === 'term' && t
      ? seasonAt(t, d.date < d.today ? d.date : d.today)
      : undefined);
  const archived = !!t && scope === 'autumn' && d.today > t.last;
  const reportDate = scope && t ? (archived ? t.last : d.today) : d.date;
  const [selection, chooseWeek] = useState<WeekSelection>(
    initial?.week ?? { offset: 0, day: 0 },
  );
  const draftKey = JSON.stringify([d.username, d.today, d.calendar_revision]);
  const [choice, plan] = useState(() =>
    initial?.week && draft.current?.key === draftKey ? draft.current : null,
  );
  const skip = choice?.key === draftKey ? choice.skip : new Set<string>();
  const trial = (selected: Set<string>) => {
    const value = { key: draftKey, skip: selected };
    draft.current = value;
    plan(value);
  };
  const source = useOutlook(d, !overview && !grades && (!archived || weekly));
  function focusSeason(season: Season) {
    setScope(season);
    showLens(season);
    choose('term');
    pick(null);
  }
  function changeTab(
    tab: 'attendance' | 'grades' | 'week' | 'overview',
    season?: Season,
  ) {
    if (overview && t && (tab === 'attendance' || tab === 'grades')) {
      focusSeason(
        season ??
          (lens === 'compare' || (lens === 'spring' && d.today < t.first)
            ? seasonAt(t, d.today)
            : lens),
      );
    }
    showSummary(tab === 'overview');
    showGrades(tab === 'grades');
    showWeek(tab === 'week');
  }
  function inspect(season: Season, tab: 'attendance' | 'grades') {
    changeTab(tab, season);
    window.scrollTo({ top: 0, behavior: 'instant' });
  }
  const link = (
    <WeekLink
      source={source}
      d={d}
      reload={reload}
      open={(day) => {
        if (selection.offset) trial(new Set());
        chooseWeek({ offset: 0, day });
        changeTab('week');
      }}
    />
  );
  const [picked, pick] = useState<number | null>(initial?.picked ?? null);
  const [missed, setMissed] = useState(initial?.missed ?? false);
  const [filter, show] = useState<Filter | null>(initial?.filter ?? null);
  const [goals, showGoals] = useState<Review['goals']>(initial?.goals ?? null);
  useLayoutEffect(() => {
    // Dock navigation remembers the chart or week, never an open sheet.
    remember.current = {
      overview,
      season: lens,
      scope,
      length,
      group,
      grades,
      week: weekly ? selection : undefined,
      picked,
      missed,
      filter: null,
    };
  }, [
    remember,
    length,
    group,
    grades,
    weekly,
    selection,
    picked,
    missed,
    overview,
    lens,
    scope,
  ]);
  const journal = (
    when?: string,
    start?: string,
    selected?: string | null,
    top?: number,
  ) =>
    visit(when, start, {
      overview,
      season: lens,
      scope,
      length,
      group,
      grades,
      week: weekly ? selection : undefined,
      picked,
      missed,
      goals,
      filter,
      selected,
      top,
    });
  const [info, explain] = useState(false);
  const windowed = useMemo(
    () =>
      studyPeriod(
        scope
          ? { ...d, date: reportDate, today: archived ? reportDate : d.today }
          : d,
        length,
      ),
    [d, length, scope, reportDate, archived],
  );
  const { end } = windowed;
  const periods: (number | 'month' | 'term')[] = ['term', 'month', 7, 28, 90];
  const { start, current, previous } = useMemo(
    () => studyInsights(windowed.records, end, windowed.days),
    [windowed, end],
  );
  const total = current.total,
    rate = current.score.rate,
    prev = length === 'term' ? null : previous.score.rate;
  const delta =
    rate === null || prev === null ? null : Math.round((rate - prev) * 10) / 10;
  const rows = useMemo(
    () => attendanceRows(d.records, start, end),
    [d.records, start, end],
  );
  const teachers = useMemo(() => groupTeachers(rows, d), [rows, d]);
  const scores = useMemo(
    () => ({
      days: days.map((_, i) =>
        creditScore(
          rows.filter((r) => weekdayIndex(String(r.data.date)) === i),
        ),
      ),
      bySubject: new Map(
        teachers.flatMap((t) =>
          Array.from(
            t.subjects,
            ([id, part]) => [id, creditScore(part.rows)] as const,
          ),
        ),
      ),
    }),
    [teachers, rows],
  );
  const entries = useMemo(
    () => gradesIn(d.records, start, end, d.today),
    [d.records, start, end, d.today],
  );
  const targets = useMemo(
    () => new Map(d.stats.map((stat) => [stat.subject, stat.target])),
    [d.stats],
  );
  // Resolve a restored filter against the latest marks, including edits in the journal.
  function resolve(f: Filter): Detail | null {
    if (f.kind === 'status')
      return {
        title: statuses[f.key],
        rows: rows.filter((r) => r.data.status === f.key),
      };
    if (f.kind === 'range')
      return {
        title: f.title,
        rows: rows.filter(
          (r) =>
            String(r.data.date) >= f.from &&
            String(r.data.date) <= f.to &&
            (missed ? r.data.status === 'absent' : !!creditOf(r)[1]),
        ),
      };
    if (f.kind === 'day')
      return {
        title: days[f.index],
        rows: rows.filter((r) => weekdayIndex(String(r.data.date)) === f.index),
        summary: {
          score: scores.days[f.index],
          target: defaultTarget,
          week: current.weeklyDates[f.index],
        },
      };
    const teacher = teachers.find((t) => t.subjects.has(f.id));
    const part = teacher?.subjects.get(f.id);
    return part
      ? {
          title: d.subjects[f.id]?.short ?? f.id,
          rows: part.rows,
          summary: {
            score: scores.bySubject.get(f.id)!,
            subject: f.id,
            teacher: teacher?.name,
            target: targets.get(f.id) ?? defaultTarget,
          },
        }
      : null;
  }
  const detail = filter && resolve(filter);
  const goalLinks = (
    <SubjectGoals
      d={d}
      edit={editSubject}
      open={goals ?? null}
      show={showGoals}
      scroll={initial?.goals ? initial.top : undefined}
      journal={(date, start, top) => journal(date, start, null, top)}
    />
  );
  function breakdown(
    key: string,
    title: string,
    summary: Summary,
    query: Filter,
  ) {
    const n = summary.score.rate;
    return (
      <li key={key} data-attendance={attendanceTone(n, summary.target)}>
        <button aria-haspopup="dialog" onClick={() => show(query)}>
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
  function subjectRow(id: string) {
    return breakdown(
      id,
      d.subjects[id]?.short ?? id,
      {
        score: scores.bySubject.get(id)!,
        target: targets.get(id) ?? defaultTarget,
      },
      { kind: 'subject', id },
    );
  }
  return (
    <section class="study-stats">
      <header class="ny-section-head">
        <h1>Аналитика</h1>
        <button
          onClick={() =>
            journal(scope && !weekly && !overview ? reportDate : undefined)
          }
          aria-label="Открыть журнал на выбранную дату"
        >
          <Icon name="calendar-dots" size={17} /> Журнал
        </button>
      </header>
      <div class="ny-stats-controls">
        <div
          class="na-tabs"
          data-seasons={!!t}
          {...swipe}
          role="group"
          aria-label="Раздел аналитики"
        >
          {t && (
            <button
              aria-pressed={overview}
              onClick={() => changeTab('overview')}
            >
              Итоги
            </button>
          )}
          <button
            aria-pressed={!grades && !weekly && !overview}
            onClick={() => changeTab('attendance')}
          >
            Посещаемость
          </button>
          <button aria-pressed={weekly} onClick={() => changeTab('week')}>
            Неделя
          </button>
          <button aria-pressed={grades} onClick={() => changeTab('grades')}>
            Оценки
          </button>
        </div>
        {!weekly && !overview && (
          <div
            class="na-period"
            {...periodSwipe}
            role="group"
            aria-label="Период отчёта"
            style={{ '--index': periods.indexOf(length) }}
          >
            {periods.map((n) => (
              <button
                key={n}
                aria-pressed={n === length}
                aria-label={
                  n === 'term'
                    ? 'Семестр'
                    : n === 'month'
                      ? 'Месяц'
                      : n + ' дней'
                }
                onClick={() => {
                  if (n !== length) pick(null);
                  if (t && n === 'term')
                    focusSeason(
                      scope ?? seasonAt(t, d.date < d.today ? d.date : d.today),
                    );
                  else choose(n);
                }}
              >
                {n === 'term'
                  ? 'Семестр'
                  : n === 'month'
                    ? 'Месяц'
                    : n + ' дн.'}
              </button>
            ))}
          </div>
        )}
      </div>
      {t && !weekly && !overview && scope && (
        <div class="se-scope">
          <button
            aria-label="Вернуться к итогам семестра"
            onClick={() => changeTab('overview')}
          >
            <Icon name="caret-left" size={14} />
            Итоги
          </button>
          <strong>{seasonName(t, scope)}</strong>
          {d.today >= t.first && (
            <button
              onClick={() =>
                focusSeason(scope === 'spring' ? 'autumn' : 'spring')
              }
            >
              <Icon name="swap" size={16} />{' '}
              {scope === 'spring' ? 'Осень' : 'Весна'}
            </button>
          )}
        </div>
      )}
      {!weekly && !overview && (grades || !current.days) && (
        <div class="na-range">
          {dateLabel(start)}
          {start.slice(0, 4) !== end.slice(0, 4)
            ? ' ' + start.slice(0, 4)
            : ''}{' '}
          — {dateLabel(end)} {end.slice(0, 4)}
        </div>
      )}
      {t && overview ? (
        <SemesterReview
          d={d}
          t={t}
          lens={lens}
          change={showLens}
          open={inspect}
          work={openWork}
          journal={(when) => journal(when)}
        />
      ) : weekly ? (
        <StudyWeek
          d={d}
          reload={reload}
          source={source}
          selection={selection}
          choose={chooseWeek}
          skip={skip}
          update={trial}
          go={(date, start) => journal(date, start)}
        />
      ) : grades ? (
        <GradeProgress
          key={start + '|' + end}
          d={d}
          entries={entries}
          reload={reload}
          archived={archived}
          addGrade={() => addGrade(archived ? end : undefined)}
        />
      ) : !current.days ? (
        <>
          {!archived && link}
          {!archived && goalLinks}
          <div class="na-empty">
            <p>Нет отметок за выбранный период</p>
            <button onClick={() => journal(scope ? reportDate : undefined)}>
              Открыть журнал
            </button>
          </div>
        </>
      ) : (
        <div class="na-board">
          <div>
            <button
              class="na-summary"
              data-attendance={attendanceTone(rate)}
              aria-label={
                'Посещено ' +
                current.score.attended +
                ' из ' +
                current.score.lessons +
                ' · ' +
                pct(rate) +
                '. Как рассчитана посещаемость'
              }
              onClick={() => explain(true)}
            >
              <Orbit rate={rate} />
              <span class="na-when">
                {dateLabel(start)} — {dateLabel(end)} {end.slice(0, 4)}
              </span>
              <span key={String(length)} class="na-headline">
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
                  : 'Посещено · ' + current.score.attended}
                <Icon name="info" size={16} />
              </span>
              {rate !== null && (
                <>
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
            {!archived && link}
            <div class="na-facts">
              {(['absent', 'late', 'excused'] as const).map((key) => (
                <button
                  data-tone={key}
                  disabled={!total[key]}
                  onClick={() => show({ kind: 'status', key })}
                >
                  <b>{total[key]}</b>
                  <span>
                    {key === 'excused' ? 'Уважительные' : statuses[key]}
                    {total[key] > 0 && <Icon name="caret-right" size={12} />}
                  </span>
                </button>
              ))}
            </div>
            {!archived && goalLinks}
          </div>
          <div>
            {rate !== null && (
              <Trend
                records={windowed.records}
                end={end}
                length={windowed.days}
                picked={picked}
                pick={pick}
                missed={missed}
                setMissed={setMissed}
                open={(b, missed) =>
                  show({
                    kind: 'range',
                    from: b.from,
                    to: b.to,
                    title:
                      (missed ? 'Пропуски · ' : 'Уроки · ') + intervalLabel(b),
                  })
                }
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
              teachers.map((t) => (
                <section key={t.name} class="na-teacher">
                  <h3>
                    <Icon name="chalkboard-teacher" size={19} />
                    {t.name || 'Преподаватель не указан'}
                  </h3>
                  <ul class="study-bars">
                    {[...t.subjects]
                      .sort(
                        ([a], [b]) =>
                          (scores.bySubject.get(a)?.rate ?? 101) -
                          (scores.bySubject.get(b)?.rate ?? 101),
                      )
                      .map(([id]) => subjectRow(id))}
                  </ul>
                </section>
              ))
            ) : (
              <ul class="study-bars">
                {current.weekdays.map(
                  (c, i) =>
                    Object.values(c).some((v) => v > 0) &&
                    breakdown(
                      days[i],
                      days[i],
                      {
                        score: scores.days[i],
                        target: defaultTarget,
                        week: current.weeklyDates[i],
                      },
                      { kind: 'day', index: i },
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
            Процент учитывает правила каждого предмета, включая опоздания и
            минуты. В общем результате вес предмета зависит от числа учтённых
            уроков. Счётчик «Посещено» показывает уроки без отметки «Пропуск»
            среди учтённых. Уроки без отметок исключены. Общий ориентир —{' '}
            {defaultTarget}%.
            {delta !== null &&
              ' Изменение в процентных пунктах показано относительно предыдущего периода такой же длины.'}
          </p>
          {length !== 'term' && (
            <p>
              {prev === null
                ? 'За предыдущий период нет данных.'
                : 'Предыдущие ' +
                  windowed.days +
                  ' дн. · ' +
                  pct(prev) +
                  ' (' +
                  previous.score.lessons +
                  ' ур.)'}
            </p>
          )}
          {d.semester && end > d.semester.last && end < d.semester.first && (
            <p>
              Перед каникулами занятия закончились {dateLabel(d.semester.last)}
            </p>
          )}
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
          initial={filter === initial?.filter ? initial : undefined}
          close={() => show(null)}
          subjects={d.subjects}
          journal={journal}
          editSubject={editSubject}
        />
      )}
    </section>
  );
}
