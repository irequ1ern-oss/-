import {Petersburg} from './Petersburg';
import { HoldButton, Shortcuts, type Shortcut } from './Shortcuts';
import { LessonHub, lessonDraft, type LessonView } from './LessonHub';
import { haptic } from '../ui/haptics';
import { DayMarks } from './DayMarks';
import { useDateSwipe } from './motion';
import { commute, practiceRoute, showJourney } from './Commute';
import { HomeJourney } from './HomeJourney';
import { SemesterLink } from './SemesterLink';
import type { Season } from './terms';
import { MiniAttendance } from './MiniAttendance';
import { AttendanceFacts } from './AttendanceFacts';
import { changeLabel, ChangeNote, Substitutions } from './Substitutions';
import { EventCover, EventList } from './StudyEvents';
import { Silk } from './Silk';
import { Weather, useOutlook } from './Weather';
import { outlook } from './weather';
import { precipitation } from './Nightscape';
import { WeekStrip } from './WeekStrip';
import { roomLabel } from './DayLine';
import { LessonTimer } from './LessonTimer';
import { useClock } from './useClock';
import { gapMinutes, pairsFor } from './lessonClock';
import { SwipeRow } from '../ui/SwipeRow';
import { Fragment, type ComponentChildren } from 'preact';
import { DaySky, TermPanel, untilBreakEnds } from './DaySky';
import { focusFor, lightAt } from './daily';
import { priorities } from './priorities';
import { Priorities } from './TodayPanel';
import { Focus } from './Focus';
import { RailSky } from './RailSky';
import { Sheet } from './Sheet';
import { Icon } from '../ui/Icon';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toMinutes } from '../core/time';
import { api, hm, type Change, type Desk, type Fields, words } from './client';

export type Edit = (kind: string, id?: string, initial?: Fields) => void;
type Props = {
  discuss?: (lesson: Desk['lessons'][number], view?: LessonView) => void;
  initial?: string;
  restore?: LessonView;
  consumed?: () => void;
  d: Desk;
  edit: Edit;
  reload: () => Promise<void>;
  run: (fn: () => Promise<void>) => void;
};
const panels = {
  bells: 'Расписание',
  travel: 'Дорога домой',
  risks: 'Посещаемость',
};
export const defaultLayout = {
  context: 'auto',
  order: Object.keys(panels),
  wide: ['bells'],
  hidden: [] as string[],
  strategy: 'Balance',
};
export function layout(d: Desk) {
  const saved = {
    ...defaultLayout,
    ...d.records.find((r) => r.kind === 'layout')?.data,
  } as typeof defaultLayout;
  const active = (key: string) => Object.hasOwn(panels, key);
  return {
    ...saved,
    order: [
      ...new Set([...saved.order.filter(active), ...defaultLayout.order]),
    ],
    hidden: defaultLayout.order.every((key) => saved.hidden.includes(key))
      ? []
      : saved.hidden.filter(active),
    wide: saved.wide.filter(active),
  };
}
export function Dashboard({
  initial,
  restore,
  consumed,
  tasks,
  discuss,
  d,
  edit,
  run,
  reload,
  journal,
  openLesson,
  select,
  advice,
  length,
  stats,
  openSeason,
  travel,
  requested,
  failed,
}: Props & {
  tasks: () => void;
  length: number | 'month' | 'term';
  stats: () => void;
  openSeason: (season:Season)=>void;
  travel: () => void;
  requested: string;
  failed: boolean;
  advice: ComponentChildren;
  select: (date: string) => void;
  journal: () => void;
  openLesson: (start: string) => void;
}) {
  const clock = useClock();
  const gesture = useDateSwipe(requested, select, 1, d.date);
  const changing = requested !== d.date;
  const { hidden } = layout(d);
  const route = commute(d);
  const showTravel = !hidden.includes('travel') && showJourney(d);
  const journey =
    showTravel &&
    d.date >= clock.date &&
    d.lessons.length > 0 &&
    (route.scheduled || typeof route.outbound === 'number');
  const onDate = clock.date === d.date;
  const focus = focusFor(d, clock, showTravel);
  const leavingHome = !!d.personal_rail && !!focus && focus.type !== 'back' &&
    focus.weatherAt != null && focus.points.some(p=> p.label === 'Выйти из дома' && p.at === focus.weatherAt);
  const forecast = useOutlook(onDate, leavingHome);
  const sky = precipitation(
    forecast ? outlook(forecast, clock)?.now.code : undefined,
  );
  const items = priorities(d, clock, showTravel).filter(
    item => !(d.personal_rail && focus?.type === 'back' && item.kind === 'train'),
  );
  const first = d.lessons[0],
    last = d.lessons.at(-1);
  const ended = !!last && onDate && clock.minutes >= toMinutes(last.end);
  const priorityPanel=<Priorities
        key={d.date}
        d={d}
        items={items}
        now={clock}
        openLesson={openLesson}
        tasks={tasks}
        select={select}
        travel={travel}
        edit={edit}
        changing={changing}
      />;
  const term = d.semester;
  const transition = term && d.date>=term.last && d.date<=term.first;
  const live = !!focus || (onDate && !!first && !ended && !d.events?.length);
  const weekend = [0, 6].includes(new Date(d.date + 'T12:00Z').getUTCDay());
  const pendingCount = ended
    ? d.lessons.filter(
        (l) =>
          !d.records.some(
            (r) =>
              r.kind === 'attendance' &&
              r.data.date === d.date &&
              r.data.start === l.start &&
              !r.schedule_conflict,
          ),
      ).length
    : 0;
  return (
    <div
      class="ny-day"
      data-running={live}
      data-light={lightAt(clock.minutes)}
      data-season={term?.status}
      data-changing={changing}
      data-failed={failed && changing}
    >
      {changing && !failed && (
        <div role="status" class="ny-fetching">
          Загружаю расписание…
        </div>
      )}
      <div
        class="rq-cover"
        {...gesture}
        data-focus={focus?.type}
        data-live={live}
        inert={changing}
      >
        <span class="ny-light" aria-hidden="true" />
        {term?.status==='practice'? <Petersburg light={lightAt(clock.minutes)} sky={sky} train={showTravel && (!!term.plan.rail || !!d.personal_rail)}/> : <DaySky light={lightAt(clock.minutes)} sky={sky} live={live} />}
        {term?.status!=='practice' && (focus ? <RailSky /> : <Silk />)}
        <h1 class="ny-day-label">
          Расписание · {d.date.split('-').reverse().join('.')}
        </h1>
        {focus ? (
          <Focus
            outlook={forecast}
            value={focus}
            key={d.date}
            clock={clock}
            travel={showTravel && (focus.type !== 'shift' || practiceRoute(d)) ? travel : undefined}
            journal={() => {
              if (focus.journalDay) select(focus.journalDay);
              journal();
            }}
          />
        ) : d.events?.length ? (
          <EventCover
            date={d.date}
            event={d.events[0]}
            shift={term?.plan.shift}
          />
        ) : live ? (
          <div class="ny-live" key={d.date}>
            <LessonTimer
              lessons={d.lessons}
              date={d.date}
              records={d.records}
              openLesson={openLesson}
            />
            <Weather data={forecast} clock={clock} end={last?.end} />
          </div>
        ) : (
          <div class="ny-end" key={d.date} data-hours={!onDate && !!first}>
            <strong>
              {!first
                ? d.semester?.status === 'break'
                  ? 'Каникулы'
                  : d.semester?.status === 'pending'
                    ? 'Ждём расписание'
                    : weekend && !d.substitutions?.changes.length
                      ? 'Выходной'
                      : 'Нет занятий'
                : ended
                  ? 'Пары закончились'
                  : first.start + ' – ' + last?.end}
            </strong>
            {term?.status === 'break' && (
              <span>{untilBreakEnds(term.first)}</span>
            )}
            {!first &&
              term?.status !== 'break' &&
              term?.status !== 'pending' && (
                <span>
                  {d.substitutions?.changes.length
                    ? 'Проверь изменения в расписании'
                    : weekend
                      ? 'На этот день пар нет'
                      : 'В расписании свободно'}
                </span>
              )}
            {ended && pendingCount > 0 && (
              <button onClick={journal}>
                Без отметки · {pendingCount}
                <Icon name="caret-right" size={14} />
              </button>
            )}
            {!onDate && first && (
              <span>
                Первый урок · {first.title} · {roomLabel(first.room)}
              </span>
            )}
          </div>
        )}
      </div>
      <WeekStrip
        changed={d.changed_days}
        shifts={term?.upcoming}
        date={requested}
        today={clock.date}
        select={select}
      />
      {term && transition && !changing && <SemesterLink d={d} t={term} open={openSeason} hideScores={hidden.includes('risks')}/>}
      {term?.status!=='practice'&&priorityPanel}
      <section
        key={d.date}
        data-panel="bells"
        class="ny-schedule"
        inert={changing}
      >
        <header class="ny-section-head">
          <h2>
            {term?.status === 'practice' ? 'Практика' : term?.status === 'break'
              ? 'После каникул'
              : term?.status === 'pending'
                ? 'Новый семестр'
                : d.events?.length
                  ? 'План дня'
                  : 'Расписание'}
          </h2>
          <div>
            {!!last && onDate && !ended && <small>До {last.end}</small>}
            {!onDate && (
              <button onClick={() => select(clock.date)}>Сегодня</button>
            )}
            <button
              onClick={journal}
              aria-label="Открыть журнал на выбранную дату"
            >
              <Icon name="calendar-dots" size={17} /> Журнал
            </button>
          </div>
        </header>
        <Attendance
          key={d.date}
          initial={initial}
          restore={restore}
          consumed={consumed}
          d={d}
          run={run}
          edit={edit}
          reload={reload}
          select={select}
          travel={travel}
          journalLesson={openLesson}
          discuss={discuss}
          summary
        />
      </section>
      <div class="ny-context" inert={changing}>
        {term?.status==='practice'&&priorityPanel}
        {!transition && !hidden.includes('risks') && (
          <MiniAttendance d={d} length={length} stats={stats} />
        )}
        {journey && (
          <section class="ny-return">
            <h2>Дорога домой</h2>
            <HomeJourney
              key={d.date}
              d={d}
              open={travel}
              add={() =>
                edit('trip', undefined, { date: d.date, direction: 'out' })
              }
            />
          </section>
        )}
        {advice}
      </div>
    </div>
  );
}

export function Attendance({
  travel,
  discuss,
  edit,
  d,
  run,
  reload,
  summary = false,
  restore,
  initial,
  consumed,
  journalLesson,
  select,
}: Props & {
  travel?:()=>void;
  journalLesson?: (start: string) => void;
  select: (date: string) => void;
  summary?: boolean;
}) {
  const [showChanges, toggleChanges] = useState(false);
  const changes = d.substitutions?.changes ?? [];
  const timeline = [
    ...d.lessons,
    ...changes.filter((change) => !change.subject),
  ].sort((a, b) => a.start.localeCompare(b.start));
  const [active, setActive] = useState<string | null>(null);
  const [quick, pick] = useState<string | null>(null);
  const targetLesson = d.lessons.find((l) => l.start === quick);
  function shortcuts(l: Desk['lessons'][number]): Shortcut[] {
    const draft = (kind: 'task' | 'note' | 'grade') => () =>
      edit(kind, undefined, lessonDraft(kind, d, l));
    const actions: Shortcut[] = [
      ['Новая заметка', 'notepad', draft('note')],
      ['Новая задача', 'check-square', draft('task')],
      ['Записать оценку', 'graduation-cap', draft('grade')],
    ];
    if (discuss)
      actions.push(['Обсудить с группой', 'users-three', () => discuss(l)]);
    actions.push(['Открыть занятие', 'calendar-dots', () => choose(l.start)]);
    return actions;
  }
  const [resume, setResume] = useState<LessonView>();
  const [bulk, setBulk] = useState(false);
  const [markError, setMarkError] = useState('');
  function choose(start: string | null, view?: LessonView) {
    setResume(view);
    setMarkError('');
    setActive(start);
  }
  const [busy, setBusy] = useState(false);
  const target = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (initial) {
      target.current?.focus({ preventScroll: true });
      if (!restore)
        target.current?.scrollIntoView({ block: 'center', behavior: 'instant' });
      choose(initial, restore);
      consumed?.();
    }
  }, [initial]);
  const now = useClock();
  const lock = useRef(false);
  const marks = new Map(
    d.records
      .filter((r) => r.kind === 'attendance' && r.data.date === d.date)
      .map((r) => [String(r.data.start), r]),
  );
  const allowed = (start: string) =>
    !marks.get(start)?.schedule_conflict &&
    (d.date < now.date ||
      (d.date === now.date && toMinutes(start) <= now.minutes));
  const remaining = d.lessons.filter(
    (l) => allowed(l.start) && !marks.has(l.start),
  );
  const automatic = d.lessons.filter(
    (l) => allowed(l.start) && marks.get(l.start)?.automatic,
  );
  const makeups = new Map(
    d.records
      .filter((r) => r.kind === 'makeup' && r.data.lesson_date === d.date)
      .map((r) => [r.id, r]),
  );
  function makeupFor(l: (typeof d.lessons)[number]) {
    const value = makeups.get(d.date + '.' + l.start);
    return value?.data.subject === l.subject ? value : undefined;
  }
  const lesson = d.lessons.find((l) => l.start === active);
  const replacement = changes.find((change) => change.start === active);
  const pair =
    pairsFor(d.lessons).find((g) => lesson && g.lessons.includes(lesson))
      ?.lessons ?? [];
  const next = lesson ? d.lessons[d.lessons.indexOf(lesson) + 1] : undefined;
  const [undo, setUndo] = useState<Change[] | null>(null);
  async function revert() {
    if (!undo || lock.current) return;
    lock.current = true;
    setBusy(true);
    await run(async () => {
      try {
        await api('changes', {
          username: d.username,
          calendar_revision: d.calendar_revision,
          changes: undo,
        });
        setUndo(null);
        await reload();
      } finally {
        lock.current = false;
        setBusy(false);
      }
    });
  }
  function mark(starts: string[], status: string, minutes?: number) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setMarkError('');
    run(async () => {
      try {
        const changes: Change[] = d.lessons
          .filter((l) => starts.includes(l.start) && allowed(l.start))
          .map((l) => ({
            id: d.date + '.' + l.start,
            kind: 'attendance',
            version: marks.get(l.start)?.version ?? 0,
            data: {
              date: d.date,
              start: l.start,
              end: l.end,
              subject: l.subject,
              status,
              ...(minutes === undefined ? {} : { minutes_present: minutes }),
            },
          }));
        if (changes.length) {
          try {
            await api('changes', {
              username: d.username,
              calendar_revision: d.calendar_revision,
              changes,
            });
          } catch (e) {
            if (!active && !bulk) throw e;
            setMarkError((e as Error).message);
            return;
          }
          haptic('medium');
          choose(null);
          setBulk(false);
          setUndo(
            changes.map((c) => ({
              ...c,
              version: c.version + 1,
              data: marks.get(String(c.data?.start))?.data ?? null,
              restore_auto: marks.get(String(c.data?.start))?.automatic,
            })),
          );
          await reload();
        }
      } finally {
        lock.current = false;
        setBusy(false);
      }
    });
  }
  if (
    d.semester &&
    ['break', 'pending', 'practice'].includes(d.semester.status)
  ) {
    return (
      <TermPanel
        travel={travel}
        d={d}
        term={d.semester}
        reload={reload}
        summary={summary}
        select={select}
      />
    );
  }
  if (d.events?.length) {
    return <EventList date={d.date} events={d.events} summary={summary} />;
  }
  return (
    <section class={'rq-journal ' + (summary ? 'ny-summary' : 'rq-card')}>
      {!summary && (
        <div class="ny-title">
          <h2>
            {new Date(d.date + 'T12:00Z').toLocaleDateString('ru-RU', {
              day: 'numeric',
              month: 'long',
              timeZone: 'UTC',
            })}
          </h2>
          {!!d.lessons.length && (
            <small>
              Отмечено{' '}
              {
                d.lessons.filter(
                  (l) =>
                    marks.has(l.start) &&
                    !marks.get(l.start)?.schedule_conflict,
                ).length
              }{' '}
              из {d.lessons.length}
            </small>
          )}
        </div>
      )}
      {!summary && (d.lessons.length > 0 || marks.size > 0) && (
        <DayMarks
          d={d}
          available={d.lessons.filter((l) => allowed(l.start))}
          marks={marks}
          busy={busy}
          mark={mark}
          error={markError}
          editing={bulk}
          change={(v) => {
            setMarkError('');
            setBulk(v);
          }}
        />
      )}
      <Substitutions d={d} open={showChanges} toggle={toggleChanges} />
      {d.records
        .filter((r) => r.schedule_conflict && r.data.date === d.date)
        .map((r) => (
          <p key={r.id} role="status">
            Отметка {String(r.data.start)} · {words[String(r.data.status)]}{' '}
            сохранена в истории. Расписание изменилось, поэтому отметка
            исключена из расчётов. При восстановлении урока она снова будет
            учтена.
          </p>
        ))}
      {!summary && automatic.length > 0 && (
        <div class="cal-auto">
          <span>Автопропуски · {automatic.length}</span>
          <button
            disabled={busy}
            onClick={() =>
              mark(
                automatic.map((l) => l.start),
                'present',
              )
            }
          >
            Отметить «Был»
          </button>
        </div>
      )}
      {undo && (
        <div class="ny-undo" role="status">
          Сохранено · {undo.length}{' '}
          <button disabled={busy} onClick={revert}>
            {undo[0]?.kind === 'makeup'
              ? 'Отменить изменение отработки'
              : 'Отменить отметку'}
          </button>
        </div>
      )}
      {timeline.length ? (
        <>
          <div class="ny-rows">
            {timeline.map((l) => {
              if (!('title' in l)) {
                return (
                  <div key={l.start} class="journal-row ptk-cancel">
                    <button
                      class="ny-lesson"
                      aria-haspopup="dialog"
                      onClick={() => toggleChanges(true)}
                    >
                      <time>
                        {l.start}
                        <small>{l.end}</small>
                      </time>
                      <i aria-hidden="true" />
                      <span>
                        <del>{l.previous && d.subjects[l.previous]?.short}</del>
                      </span>
                      <small class="ny-room">Отменён</small>
                    </button>
                  </div>
                );
              }
              const change = changes.find((c) => c.start === l.start);
              const i = d.lessons.indexOf(l);
              const gap = gapMinutes(d.lessons[i - 1], l);
              const current =
                d.date === now.date &&
                l.start <= hm(now.minutes) &&
                l.end > hm(now.minutes);
              const between =
                gap > 0 &&
                d.date === now.date &&
                now.minutes >= toMinutes(d.lessons[i - 1].end) &&
                now.minutes < toMinutes(l.start);
              const conflict = marks.get(l.start)?.schedule_conflict;
              const status = conflict
                ? ''
                : String(marks.get(l.start)?.data.status ?? '');
              return (
                <Fragment key={l.start}>
                  {summary && between && gap > 0 && (
                    <small class={between ? 'break-line active' : 'break-line'}>
                      Перемена ·{' '}
                      {between
                        ? 'ещё ' + (toMinutes(l.start) - now.minutes)
                        : gap}{' '}
                      мин
                    </small>
                  )}
                  <SwipeRow
                    label={l.title}
                    leading={
                      !busy && allowed(l.start)
                        ? {
                            id: 'present',
                            label: 'Был',
                            tone: 'success',
                            icon: 'check',
                            onAction: () => mark([l.start], 'present'),
                          }
                        : undefined
                    }
                    trailing={
                      !busy && allowed(l.start)
                        ? [
                            {
                              id: 'absent',
                              label: 'Пропуск',
                              tone: 'warning',
                              icon: 'calendar-x',
                              onAction: () => mark([l.start], 'absent'),
                            },
                          ]
                        : []
                    }
                  >
                    <div
                      class={'journal-row' + (current ? ' is-now' : '')}
                      aria-current={current ? 'time' : undefined}
                      data-tone={status}
                    >
                      <HoldButton
                        class="ny-lesson"
                        anchor={initial === l.start ? target : undefined}
                        disabled={busy}
                        open={() => choose(l.start)}
                        hold={() => pick(l.start)}
                        aria-haspopup="dialog"
                      >
                        <time>
                          {l.start}
                          <small>{l.end}</small>
                        </time>
                        <i aria-hidden="true" />
                        <span>
                          <strong>{l.title}</strong>
                          {change && <em>{changeLabel(change)}</em>}
                          {status === 'partial' && (
                            <small>
                              На уроке{' '}
                              {String(marks.get(l.start)?.data.minutes_present)}{' '}
                              мин
                            </small>
                          )}
                          {makeupFor(l) && (
                            <small>
                              Отработано ·{' '}
                              {String(makeupFor(l)?.data.date)
                                .split('-')
                                .reverse()
                                .join('.')}
                            </small>
                          )}
                        </span>
                        <small class="ny-room">{roomLabel(l.room)}</small>
                      </HoldButton>
                      <div class="mark-actions">
                        <button
                          data-status={status}
                          data-auto={!!marks.get(l.start)?.automatic}
                          disabled={busy || !allowed(l.start)}
                          aria-label={
                            (journalLesson
                              ? 'Отметить в журнале в '
                              : 'Отметка в ') +
                            l.start +
                            (status ? ' · ' + words[status] : '')
                          }
                          onClick={() =>
                            journalLesson
                              ? journalLesson(l.start)
                              : choose(l.start)
                          }
                        >
                          {status ? (
                            <span key={status} class="ny-mark">
                              {status === 'excused' ? 'Уважит.' : words[status]}
                              {marks.get(l.start)?.automatic && (
                                <small>Авто</small>
                              )}
                            </span>
                          ) : conflict ? (
                            'Изменён'
                          ) : (
                            <Icon
                              name={allowed(l.start) ? 'plus' : 'caret-right'}
                              size={allowed(l.start) ? 18 : 14}
                            />
                          )}
                        </button>
                      </div>
                    </div>
                  </SwipeRow>
                </Fragment>
              );
            })}
          </div>
          {remaining.length > 0 && (
            <button
              class="journal-bulk"
              disabled={busy}
              onClick={() =>
                mark(
                  remaining.map((l) => l.start),
                  'present',
                )
              }
            >
              <Icon name="check" size={18} /> Был на оставшихся ·{' '}
              {remaining.length}
            </button>
          )}
        </>
      ) : (
        <p>В расписании на этот день нет уроков.</p>
      )}
      {targetLesson && (
        <Shortcuts
          close={() => pick(null)}
          title={targetLesson.title}
          detail={[
            targetLesson.start + '–' + targetLesson.end,
            targetLesson.room && roomLabel(targetLesson.room),
            targetLesson.teacher,
          ].filter(Boolean).join(' · ')}
          items={shortcuts(targetLesson)}
        />
      )}
      {lesson && (
        <Sheet title={lesson.title} back close={() => choose(null)} scroll={resume?.scroll}>
          <LessonHub
            key={d.date+lesson.start+lesson.subject}
            d={d}
            lesson={lesson}
            edit={edit}
            initial={resume}
            discuss={discuss ? (view) => discuss(lesson, view) : undefined}
            next={next}
            advance={(start) => choose(start)}
            change={replacement && <ChangeNote d={d} change={replacement}/>}
          >
          {allowed(lesson.start) ? (
            <>
              <h3>Посещение</h3>
              {markError && (
                <p class="ny-save-error" role="alert">
                  {markError}
                </p>
              )}
              <div class="mark-options" aria-busy={busy}>
                {['present', 'absent', 'late', 'excused'].map((s) => (
                  <button
                    key={s}
                    disabled={busy}
                    data-tone={s}
                    aria-pressed={marks.get(lesson.start)?.data.status === s}
                    onClick={() => mark([lesson.start], s)}
                  >
                    <Icon
                      name={
                        s === 'present'
                          ? 'check-circle'
                          : s === 'absent'
                            ? 'calendar-x'
                            : s === 'late'
                              ? 'clock'
                              : 'shield-check'
                      }
                      size={19}
                    />
                    {words[s]}
                    {marks.get(lesson.start)?.data.status === s && (
                      <Icon name="check" size={18} />
                    )}
                  </button>
                ))}
              </div>
              {pair.length === 2 &&
                pair.every((l) => allowed(l.start) && !marks.has(l.start)) && (
                  <button
                    class="ny-pair"
                    disabled={busy}
                    onClick={() =>
                      mark(
                        pair.map((l) => l.start),
                        'present',
                      )
                    }
                  >
                    Был на всей паре · {pair[0].start}–{pair.at(-1)?.end}
                  </button>
                )}
              <AttendanceFacts
                key={lesson.date + lesson.start}
                lesson={lesson}
                mark={marks.get(lesson.start)}
                makeup={makeupFor(lesson)}
                partial={(m) => mark([lesson.start], 'partial', m)}
                saveMakeup={async (data) => {
                  const id = d.date + '.' + lesson.start;
                  const prior = makeups.get(id);
                  if (prior && prior.data.subject !== lesson.subject)
                    throw Error(
                      'На это время записана отработка по прежней дисциплине',
                    );
                  const version = prior?.version ?? 0;
                  await api('changes', {
                    username: d.username,
                    changes: [{ kind: 'makeup', id, version, data }],
                  });
                  setUndo([
                    {
                      kind: 'makeup',
                      id,
                      version: data ? version + 1 : 0,
                      data: prior?.data ?? null,
                    },
                  ]);
                  choose(null);
                  await reload();
                }}
              />
            </>
          ) : (
            <p>
              {marks.get(lesson.start)?.schedule_conflict
                ? 'Расписание изменилось. Старая отметка сохранена в истории.'
                : 'Отметка станет доступна с начала урока.'}
            </p>
          )}
          </LessonHub>
        </Sheet>
      )}
    </section>
  );
}
