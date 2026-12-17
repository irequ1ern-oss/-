import { attendanceTone } from './studyInsights';
import { DirectJourney, commute } from './Commute';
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
import { addDays as nextDay, toMinutes } from '../core/time';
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
  tasks: 'Ближайшие дела',
  plan: 'Сценарий дня',
  tomorrow: 'Завтра',
};
export const defaultLayout = {
  context: 'auto',
  order: Object.keys(panels),
  wide: ['bells', 'plan'],
  hidden: [] as string[],
  strategy: 'Balance',
};
export function layout(d: Desk) {
  return {
    ...defaultLayout,
    ...d.records.find((r) => r.kind === 'layout')?.data,
  } as typeof defaultLayout;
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
}: Props & {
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
  const plan = d.scenario;
  const [custom, customize] = useState(false);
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
    travel: () => <TravelCard d={d} edit={edit} />,
    risks: () => (
      <>
        {d.stats
          .filter((s) => s.total)
          .slice()
          .sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0))
          .slice(0, 5)
          .map((s) => (
            <button
              key={s.subject}
              class="risk-row"
              data-attendance={attendanceTone(s.percent, s.target)}
              onClick={stats}
            >
              <span>{d.subjects[s.subject]?.short ?? s.subject}</span>
              <progress max={100} value={s.percent ?? 0} />
              <b>{s.percent == null ? '—' : s.percent + '%'}</b>
              <Icon name="caret-right" size={16} />
            </button>
          ))}
        {!d.stats.some((s) => s.total) && (
          <p>Первая отметка в журнале откроет статистику.</p>
        )}
      </>
    ),
    tasks: () => (
      <>
        {d.tasks.slice(0, 4).map((t) => (
          <button class="line" onClick={() => edit('task', t._id)}>
            {t.title}
            <small>{t.due}</small>
          </button>
        ))}
        {!d.tasks.length && <p>Открытых дел нет.</p>}
        <button onClick={() => edit('task')}>Добавить задачу</button>
      </>
    ),
    plan: () =>
      d.lessons.length ? (
        <Summary p={plan} subjects={d.subjects} />
      ) : (
        <p>На выбранный день занятий нет.</p>
      ),
    tomorrow: () => (
      <>
        {d.tomorrow.length ? (
          <p>
            {d.tomorrow[0].start} – {d.tomorrow.at(-1)?.end} ·{' '}
            {d.tomorrow.length} уроков
          </p>
        ) : (
          <p>Занятий нет.</p>
        )}
      </>
    ),
  };
  const preferred: Record<string, string> = {
    Dawn: 'plan',
    Execution: 'bells',
    Departure: 'travel',
    Nocturne: 'tomorrow',
  };
  const ordered = pref.order.filter((k) => k in panels);
  const focus = !onDate ? 'bells' : preferred[context];
  const ended = !!last && onDate && clock.minutes >= toMinutes(last.end);
  const tomorrow = d.tomorrow[0];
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
        <div class="ny-meta">
          <h1>
            {onDate
              ? 'Сегодня'
              : new Date(d.date + 'T12:00Z').toLocaleDateString('ru-RU', {
                  weekday: 'long',
                  timeZone: 'UTC',
                })}{' '}
            · {d.date.split('-').reverse().join('.')}
          </h1>
          <button
            aria-label="Настроить обзор"
            aria-haspopup="dialog"
            class="ny-config"
            onClick={() => customize(true)}
          >
            <Icon name="gear-six" size={20} />
          </button>
        </div>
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
            {onDate ? (
              <button onClick={() => select(nextDay(d.date, 1))}>
                Завтра
                {tomorrow
                  ? ' · ' +
                    tomorrow.start +
                    ' · ' +
                    tomorrow.title +
                    ' · ' +
                    roomLabel(tomorrow.room)
                  : ' без занятий'}{' '}
                <Icon name="caret-right" size={14} />
              </button>
            ) : first ? (
              <span>
                Первый урок · {first.title} · {roomLabel(first.room)}
              </span>
            ) : (
              <button onClick={() => select(clock.date)}>
                Вернуться к сегодняшнему дню
              </button>
            )}
          </div>
        )}
      </div>
      <WeekStrip date={d.date} today={clock.date} select={select} />
      {custom && (
        <Sheet title="Обзор дня" close={() => customize(false)}>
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
                  name: 'Учёба и дедлайны',
                  keys: ['bells', 'tasks', 'risks', 'tomorrow'],
                },
                {
                  name: 'День с поездкой',
                  keys: ['travel', 'bells', 'plan', 'tomorrow'],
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
      <div class="desk-shortcuts">
        <button onClick={journal}>
          <Icon name="check-circle" size={19} />
          Журнал
        </button>
        <button onClick={stats}>
          <Icon name="trend-up" size={19} />
          Посещаемость
        </button>
      </div>
    </>
  );
}
export function TravelCard({ d, edit }: { d: Desk; edit: Edit }) {
  const scheduled = commute(d).scheduled;
  const current = useClock(scheduled);
  const clock = current.seconds / 60;
  if (!scheduled) return <DirectJourney key={d.date} d={d} />;
  const p = d.records.find((e) => e.kind === 'travel')?.data ?? {};
  const legacy = !commute(d).entry;
  const access =
      Number(p.metro ?? (legacy ? 28 : 0)) +
      Number(p.walk ?? (legacy ? 12 : 0)),
    ideal = Number(p.cushion ?? (legacy ? 20 : 0)),
    boarding = Number(p.boarding ?? (legacy ? 15 : 0));
  const train = d.records
    .filter(
      (e) =>
        e.kind === 'trip' &&
        e.data.date === d.date &&
        e.data.direction === 'out' &&
        !e.data.cancelled,
    )
    .map((e) => ({
      ...e,
      dep: toMinutes(String(e.data.departure)) + Number(e.data.delay),
    }))
    .filter(
      (e) => e.dep - access - boarding >= (d.date === current.date ? clock : 0),
    )
    .sort((a, b) => a.dep - b.dep)[0];
  if (!train)
    return (
      <>
        <p>На эту дату доступных обратных рейсов нет.</p>
        <button onClick={() => edit('trip')}>Добавить рейс</button>
      </>
    );
  const leave = train.dep - access - ideal,
    remaining = Math.ceil(leave - clock);
  return (
    <>
      <p>
        {String(p.station ?? 'Место посадки')} →{' '}
        {String(p.destination ?? 'Место высадки')}
      </p>
      <div class="rq-big">{hm(leave)}</div>
      <p>
        {d.date !== current.date
          ? 'Комфортный выход'
          : remaining > 0
            ? 'Выйти через ' + remaining + ' мин'
            : remaining === 0
              ? 'Пора выходить'
              : 'Выходи сейчас, запас до посадки сокращается'}
      </p>
      <p>
        Рейс {String(train.data.number)} в {hm(train.dep)} · выход к посадке до{' '}
        {hm(train.dep - access - boarding)}
      </p>
      <small>
        Ручное расписание на {d.date} · запись от {train.updated.slice(0, 10)}
      </small>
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
        <h2>{summary ? 'Расписание' : 'Журнал уроков'}</h2>
        <small>
          {summary
            ? d.lessons.length
              ? 'До ' + d.lessons.at(-1)?.end
              : ''
            : 'Отмечено ' +
              d.lessons.filter(
                (l) =>
                  marks.has(l.start) && !marks.get(l.start)?.schedule_conflict,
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
                  {(!summary || between) && gap > 0 && (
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
                          disabled={busy || !allowed(l.start)}
                          aria-label={
                            'Отметка в ' +
                            l.start +
                            (status ? ' · ' + words[status] : '')
                          }
                          onClick={() => choose(l.start)}
                        >
                          {status ? (
                            words[status]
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
          {!summary && (
            <p class="ny-hint">
              Нажми на урок для подробностей. Свайп вправо — был, влево —
              пропуск.
            </p>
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
