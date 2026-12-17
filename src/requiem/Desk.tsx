import { MiniAttendance } from './Statistics';
import { HomeJourney } from './HomeJourney';
import { Choice, contexts } from './Choice';
import { AttendanceFacts } from './AttendanceFacts';
import { Silk } from './Silk';
import { WeekStrip } from './WeekStrip';
import { roomLabel } from './DayLine';
import { LessonTimer } from './LessonTimer';
import { useClock } from './useClock';
import { gapMinutes, pairsFor } from './lessonClock';
import { SwipeRow } from '../ui/SwipeRow';
import { Fragment } from 'preact';
import { Sheet } from './Sheet';
import { Icon } from '../ui/Icon';
import { useEffect, useRef, useState } from 'preact/hooks';
import { toMinutes } from '../core/time';
import {
  api,
  hm,
  mins,
  type Change,
  type Desk,
  type Fields,
  type Plan,
  words,
} from './client';

export type Edit = (kind: string, id?: string, initial?: Fields) => void;
type Props = {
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
export function Summary({
  p,
  subjects,
}: {
  p: Plan;
  subjects: Desk['subjects'];
}) {
  return (
    <>
      <strong>
        {p.skip.length
          ? 'Пропустить уроки в ' + p.skip.join(', ')
          : 'Посетить все занятия'}
      </strong>
      <div class="rq-metrics">
        <span>
          Вне учёбы <b>{mins(p.away_saved)}</b>
        </span>
        <span>
          Восполнение <b>{mins(p.makeup)}</b>
        </span>
        <span>
          Чистая экономия <b>{mins(p.net)}</b>
        </span>
      </div>
      {p.home_at != null && (
        <p>
          Выход из дома в {hm(p.leave_home)} · дома около {hm(p.home_at)}
        </p>
      )}
      {p.train && (
        <p>
          Рейс {p.train.number} в {hm(p.train.dep)} · в месте высадки в{' '}
          {hm(p.train.arr)}
        </p>
      )}
      {p.impacts.map((v) => (
        <p>
          {subjects[v.subject]?.short ?? v.subject} · {v.before ?? '—'}% →{' '}
          {v.after}%
        </p>
      ))}
      {[...p.blocked, ...p.reasons, ...p.unknown].map((s) => (
        <p>{s}</p>
      ))}
    </>
  );
}
export function Dashboard({
  d,
  edit,
  run,
  reload,
  journal,
  openLesson,
  select,
  stats,
  travel,
  period,
  custom,
  closeLayout,
  openMark,
}: Props & {
  travel: () => void;
  period: number;
  custom: boolean;
  closeLayout: () => void;
  openMark: (date: string, start: string) => void;
  select: (date: string) => void;
  journal: () => void;
  openLesson: (start: string) => void;
  stats: () => void;
}) {
  const clock = useClock();
  const pref = layout(d),
    onDate = clock.date === d.date;
  const first = d.lessons[0],
    last = d.lessons.at(-1);
  const auto =
    clock.minutes < toMinutes(first?.start ?? '09:00')
      ? 'Dawn'
      : clock.minutes < toMinutes(last?.end ?? '15:00')
        ? 'Execution'
        : clock.minutes < 20 * 60
          ? 'Departure'
          : 'Nocturne';
  const context = pref.context === 'auto' ? auto : pref.context;
  const [saving, save] = useState(false);
  const [layoutError, report] = useState('');
  const update = (patch: Partial<typeof pref>) =>
    run(async () => {
      if (saving) return;
      save(true);
      report('');
      try {
        const entry = d.records.find((r) => r.kind === 'layout');
        await api('changes', {
          username: d.username,
          changes: [
            {
              kind: 'layout',
              id: 'default',
              version: entry?.version ?? 0,
              data: { ...pref, ...patch },
            },
          ],
        });
        await reload();
      } catch (error) {
        report((error as Error).message);
        throw error;
      } finally {
        save(false);
      }
    });
  const actions: Record<string, () => preact.ComponentChildren> = {
    bells: () => (
      <Attendance
        key={d.date}
        d={d}
        run={run}
        edit={edit}
        reload={reload}
        summary
      />
    ),
    travel: () => (
      <HomeJourney
        key={d.date}
        d={d}
        open={travel}
        add={() => edit('trip', undefined, { date: d.date, direction: 'out' })}
      />
    ),
    risks: () => (
      <MiniAttendance
        key={d.date}
        d={d}
        length={period}
        stats={stats}
        journal={openMark}
        editSubject={(id) => edit('subject', id, { subject: id })}
      />
    ),
  };
  const preferred: Record<string, string> = {
    Dawn: 'bells',
    Execution: 'bells',
    Departure: 'travel',
    Nocturne: 'risks',
  };
  const ordered = pref.order.filter((k) => k in panels);
  const focus = !onDate ? 'bells' : preferred[context];
  const ended = !!last && onDate && clock.minutes >= toMinutes(last.end);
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
    <>
      <div class="rq-cover">
        <Silk />
        <h1 class="ny-day-label">
          {onDate
            ? 'Сегодня'
            : new Date(d.date + 'T12:00Z').toLocaleDateString('ru-RU', {
                weekday: 'long',
                timeZone: 'UTC',
              })}{' '}
          · {d.date.split('-').reverse().join('.')}
        </h1>
        {onDate && first && !ended ? (
          <LessonTimer
            lessons={d.lessons}
            date={d.date}
            records={d.records}
            openLesson={openLesson}
          />
        ) : (
          <div class="ny-end">
            <strong>
              {!first
                ? 'Нет занятий'
                : ended
                  ? 'Пары закончились'
                  : first.start + ' – ' + last?.end}
            </strong>
            {ended && pendingCount > 0 && (
              <button onClick={journal}>
                Без отметки · {pendingCount}
                <Icon name="caret-right" size={14} />
              </button>
            )}
            {!onDate &&
              (first ? (
                <span>
                  Первый урок · {first.title} · {roomLabel(first.room)}
                </span>
              ) : (
                <button onClick={() => select(clock.date)}>
                  Вернуться к сегодняшнему дню
                </button>
              ))}
          </div>
        )}
      </div>
      <WeekStrip date={d.date} today={clock.date} select={select} />
      {custom && (
        <Sheet title="Обзор дня" close={closeLayout}>
          {layoutError && <p role="alert">{layoutError}</p>}
          <fieldset class="ny-configure" disabled={saving} aria-busy={saving}>
            <label>Режим обзора</label>
            <Choice
              title="Режим обзора"
              value={pref.context}
              options={contexts}
              change={(context) => {
                const lead = preferred[context === 'auto' ? auto : context];
                update({
                  context,
                  order: [lead, ...ordered.filter((k) => k !== lead)],
                });
              }}
            />
            <h3>Разделы</h3>
            <div class="rq-presets">
              {[
                { name: 'Все карточки', keys: defaultLayout.order },
                {
                  name: 'Только расписание',
                  keys: ['bells'],
                },
                {
                  name: 'День с поездкой',
                  keys: ['travel', 'bells', 'risks'],
                },
              ].map(({ name, keys }) => (
                <button
                  key={name}
                  onClick={() =>
                    update({
                      order: [
                        ...keys,
                        ...defaultLayout.order.filter((k) => !keys.includes(k)),
                      ],
                      hidden: defaultLayout.order.filter(
                        (k) => !keys.includes(k),
                      ),
                    })
                  }
                >
                  {name}
                </button>
              ))}
            </div>
            {ordered.map((k, i) => (
              <div class="ny-config-row" key={k}>
                <span>{panels[k as keyof typeof panels]}</span>
                {[-1, 1].map((delta) => (
                  <button
                    key={delta}
                    aria-label={
                      (delta < 0 ? 'Поднять' : 'Опустить') +
                      ' · ' +
                      panels[k as keyof typeof panels]
                    }
                    disabled={!ordered[i + delta]}
                    onClick={() => {
                      const order = [...ordered];
                      [order[i + delta], order[i]] = [
                        order[i],
                        order[i + delta],
                      ];
                      update({ order });
                    }}
                  >
                    <Icon
                      name={delta < 0 ? 'caret-up' : 'caret-down'}
                      size={17}
                    />
                  </button>
                ))}
                <button
                  onClick={() =>
                    update({
                      wide: pref.wide.includes(k)
                        ? pref.wide.filter((x) => x !== k)
                        : [...pref.wide, k],
                    })
                  }
                >
                  {pref.wide.includes(k) ? 'Уже' : 'Шире'}
                </button>
                <button
                  disabled={
                    !pref.hidden.includes(k) &&
                    ordered.filter((key) => !pref.hidden.includes(key))
                      .length === 1
                  }
                  onClick={() =>
                    update({
                      hidden: pref.hidden.includes(k)
                        ? pref.hidden.filter((x) => x !== k)
                        : [...pref.hidden, k],
                    })
                  }
                >
                  {pref.hidden.includes(k) ? 'Показать' : 'Скрыть'}
                </button>
              </div>
            ))}
          </fieldset>
        </Sheet>
      )}
      <div class="rq-grid ny-grid">
        {[...ordered]
          .sort((a, b) =>
            !onDate || !d.records.some((r) => r.kind === 'layout')
              ? Number(b === focus) - Number(a === focus)
              : 0,
          )
          .filter((k) => !pref.hidden.includes(k))
          .map((k) => (
            <section
              key={k}
              data-panel={k}
              class={'rq-card ' + (pref.wide.includes(k) ? 'wide' : '')}
            >
              {k !== 'bells' && <h2>{panels[k as keyof typeof panels]}</h2>}
              {actions[k]()}
            </section>
          ))}
      </div>
    </>
  );
}
export function Attendance({
  d,
  run,
  reload,
  summary = false,
  initial,
  consumed,
}: Props & { summary?: boolean; initial?: string; consumed?: () => void }) {
  const [active, choose] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (initial) {
      choose(initial);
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
        await api('changes', { username: d.username, changes: undo });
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
    choose(null);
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
          await api('changes', { username: d.username, changes });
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
  return (
    <section class={'rq-journal ' + (summary ? 'ny-summary' : 'rq-card')}>
      <div class="ny-title">
        <h2>
          {summary
            ? 'Расписание'
            : new Date(d.date + 'T12:00Z').toLocaleDateString('ru-RU', {
                day: 'numeric',
                month: 'long',
                timeZone: 'UTC',
              })}
        </h2>
        <small>
          {summary
            ? d.lessons.length
              ? 'До ' + d.lessons.at(-1)?.end
              : ''
            : !d.lessons.length
              ? ''
              : 'Отмечено ' +
                d.lessons.filter(
                  (l) =>
                    marks.has(l.start) &&
                    !marks.get(l.start)?.schedule_conflict,
                ).length +
                ' из ' +
                d.lessons.length}
        </small>
      </div>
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
      {d.lessons.length ? (
        <>
          <div class="ny-rows">
            {d.lessons.map((l, i) => {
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
                    <div class={'journal-row' + (current ? ' is-now' : '')}>
                      <button
                        class="ny-lesson"
                        disabled={busy}
                        onClick={() => choose(l.start)}
                        aria-haspopup="dialog"
                      >
                        <time>
                          {l.start}
                          <small>{l.end}</small>
                        </time>
                        <i aria-hidden="true" />
                        <span>
                          <strong>{l.title}</strong>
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
                      </button>
                      <div class="mark-actions">
                        <button
                          data-status={status}
                          data-auto={!!marks.get(l.start)?.automatic}
                          disabled={busy || !allowed(l.start)}
                          aria-label={
                            'Отметка в ' +
                            l.start +
                            (status ? ' · ' + words[status] : '')
                          }
                          onClick={() => choose(l.start)}
                        >
                          {status ? (
                            <>
                              {status === 'excused' ? 'Уважит.' : words[status]}
                              {marks.get(l.start)?.automatic && (
                                <small>Авто</small>
                              )}
                            </>
                          ) : conflict ? (
                            'Изменён'
                          ) : (
                            <Icon
                              name={allowed(l.start) ? 'circle' : 'caret-right'}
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
      {lesson && (
        <Sheet title={lesson.title} close={() => choose(null)}>
          <div class="ny-detail">
            <p>{d.subjects[lesson.subject]?.full}</p>
            <span>
              <Icon name="clock" size={17} />
              <time dateTime={d.date}>
                {d.date.split('-').reverse().join('.')}
              </time>{' '}
              · {lesson.start} – {lesson.end}
            </span>
            <span>
              <Icon name="map-pin" size={17} />
              {roomLabel(lesson.room)}
            </span>
            {lesson.teacher && (
              <span>
                <Icon name="user" size={17} />
                {lesson.teacher}
              </span>
            )}
            {next && (
              <p>
                Дальше · {next.title} в {next.start}
                {gapMinutes(lesson, next) > 0
                  ? ' · перемена ' + gapMinutes(lesson, next) + ' мин'
                  : ''}
              </p>
            )}
          </div>
          {allowed(lesson.start) ? (
            <>
              <h3>Посещение</h3>
              <div class="mark-options">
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
        </Sheet>
      )}
    </section>
  );
}
