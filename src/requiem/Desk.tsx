import { DirectJourney, commute } from './Commute';
import { Choice, contexts } from './Choice';
import { AttendanceFacts } from './AttendanceFacts';
import { DayLine, roomLabel } from './DayLine';
import { Silk } from './Silk';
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
  bells: 'Звонки',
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
  stats,
  openLesson,
}: Props & { journal: () => void; stats: () => void; openLesson: (start: string) => void }) {
  const clock = useClock();
  const pref = layout(d),
    current = d.lessons.find(
      (l) => l.start <= hm(clock.minutes) && l.end > hm(clock.minutes),
    ),
    onDate = clock.date === d.date;
  const first = d.lessons[0],
    last = d.lessons.at(-1);
  const next = onDate ? d.lessons.find(l => toMinutes(l.start) > clock.minutes) : first;
  const featured = onDate ? current ?? next : first;
  const recorded = new Set(d.records.filter(r => r.kind === 'attendance' &&
    r.data.date === d.date).map(r => r.data.start));
  const pending = d.lessons.filter(l => !recorded.has(l.start) &&
    (d.date < clock.date || (onDate && toMinutes(l.start) <= clock.minutes)));
  const quick = current && onDate && !recorded.has(current.start) ? current : pending[0];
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
      } catch (e) {
        report((e as Error).message);
        if (!custom) throw e;
      } finally {
        save(false);
      }
    });
  const actions: Record<string, () => preact.ComponentChildren> = {
    bells: () => <DayLine lessons={d.lessons} date={d.date}
      records={d.records} open={openLesson} />,
    travel: () => (
      <TravelCard
        d={d}
        edit={edit}
      />
    ),
    risks: () => (
      <>
        {d.stats
          .filter((s) => s.total)
          .slice()
          .sort((a, b) => (a.percent ?? 0) - (b.percent ?? 0))
          .slice(0, 5)
          .map((s) => (
            <button key={s.subject} class="risk-row" onClick={stats}>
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
  const focus = onDate ? preferred[context] : 'bells';
  return (
    <>
      <div class="rq-cover">
        <Silk compact />
        <div class="day-caption">
          <h1>{onDate ? 'Сегодня' : 'План дня'}</h1>
          <time dateTime={d.date}>{d.date.split('-').reverse().join('.')}</time>
        </div>
        <div class="day-focus">
          {onDate && <LessonTimer lessons={d.lessons} date={d.date} openLesson={openLesson} />}
          <div class="day-lead">
            {featured ? <>
              <small>{!onDate ? 'Первый урок' : current ? 'Сейчас' : next === first ? 'Начало занятий' : 'После перемены'}</small>
              <button onClick={() => openLesson(featured.start)} aria-haspopup="dialog">
                {featured.title}<Icon name="caret-right" size={19} />
              </button>
              <div>{featured.start}–{featured.end} · {roomLabel(featured.room)}</div>
              {featured.teacher && <div>{featured.teacher}</div>}
              {onDate && current && next && <p>Далее · {next.start} {next.title} · {roomLabel(next.room)}</p>}
            </> : <>
              <small>{first ? 'Занятия завершены' : 'Расписание'}</small>
              <strong>{!first ? 'День без занятий' : pending.length
                ? 'Без отметки · ' + pending.length : 'День закрыт'}</strong>
              {onDate && d.tomorrow[0] && <p>Завтра в {d.tomorrow[0].start} · {d.tomorrow[0].title} · {roomLabel(d.tomorrow[0].room)}</p>}
            </>}
          </div>
        </div>
        <div class="inline">
          <Choice
            title="Режим обзора"
            value={pref.context}
            options={contexts}
            change={(context) => {
              const lead = preferred[context === 'auto' ? auto : context];
              update({ context, order: [lead, ...ordered.filter(k => k !== lead)] });
            }}
          />
          <button aria-haspopup="dialog" onClick={() => customize(true)}><Icon name="gear-six" size={17} />Компоновка</button>
        </div>
      </div>
      <div class="desk-shortcuts">
        <button onClick={() => quick ? openLesson(quick.start) : journal()}>
          <Icon name="check-circle" size={19} />
          {quick ? 'Отметить урок' : 'Журнал'}
        </button>
        <button onClick={stats}>
          <Icon name="trend-up" size={19} />
          Посещаемость
        </button>
      </div>
      {custom && (
        <Sheet title="Компоновка" close={() => customize(false)}>
          {layoutError && <p role="alert">{layoutError}</p>}
          <fieldset class="layout-options" disabled={saving} aria-busy={saving}>
          <p>Выбери набор или измени порядок карточек. Ширина применяется на больших экранах.</p>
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
            <div class="layout-item" key={k}>
              <span>{panels[k as keyof typeof panels]}</span>
              <button
                disabled={i === 0}
                onClick={() => {
                  const a = [...ordered];
                  [a[i - 1], a[i]] = [a[i], a[i - 1]];
                  update({ order: a });
                }}
              >
                <Icon name="caret-up" label={'Выше · ' + panels[k as keyof typeof panels]} size={18} />
              </button>
              <button disabled={i === ordered.length - 1} onClick={() => {
                const a = [...ordered];
                [a[i + 1], a[i]] = [a[i], a[i + 1]];
                update({ order: a });
              }}>
                <Icon name="caret-down" label={'Ниже · ' + panels[k as keyof typeof panels]} size={18} />
              </button>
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
      <div class="rq-grid">
        {[...ordered]
          .sort((a, b) =>
            !d.records.some((r) => r.kind === 'layout')
              ? Number(b === focus) - Number(a === focus)
              : 0,
          )
          .filter((k) => !pref.hidden.includes(k))
          .map((k) => (
            <section
              key={k}
              class={'rq-card ' + (pref.wide.includes(k) ? 'wide' : '')}
            >
              <h2>{panels[k as keyof typeof panels]}</h2>
              {actions[k]()}
            </section>
          ))}
      </div>
    </>
  );
}
export function TravelCard({
  d,
  edit,
}: {
  d: Desk;
  edit: Edit;
}) {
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
      (e) =>
        e.dep - access - boarding >=
        (d.date === current.date ? clock : 0),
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
export function Attendance({ d, run, reload, initial, consumed }: Props & {
  initial?: string;
  consumed: () => void;
}) {
  const [active, choose] = useState<string | null>(initial ?? null);
  const [selected] = useState(initial);
  useEffect(() => {
    if (initial) consumed();
  }, [initial]);
  const [busy, setBusy] = useState(false);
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
  const logged = d.lessons.filter(l => marks.has(l.start) && !marks.get(l.start)?.schedule_conflict);
  const missed = logged.filter(l => marks.get(l.start)?.data.status === 'absent');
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
    <section class="rq-card rq-journal">
      <h2>Журнал уроков</h2>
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
        <div role="status">
          Обновлено записей · {undo.length}{' '}
          <button disabled={busy} onClick={revert}>
            {undo[0]?.kind === 'makeup'
              ? 'Отменить изменение отработки'
              : 'Отменить отметку'}
          </button>
        </div>
      )}
      {d.lessons.length ? (
        <>
          <div class="journal-overview">
            <span>Отмечено <b>{logged.length} из {d.lessons.length}</b></span>
            <span>Пропуски <b>{missed.length}</b></span>
          </div>
          <div class="day-strip" aria-label="Отметки за день">
            {d.lessons.map(l => {
              const m = marks.get(l.start);
              const status = !m || m.schedule_conflict ? '' : String(m.data.status);
              return <button key={l.start} data-tone={status} aria-haspopup="dialog"
                aria-label={l.title + ' · ' + l.start + ' · ' + (words[status] ?? 'Без отметки')}
                disabled={busy} onClick={() => choose(l.start)}>
                <span/>{l.start}
              </button>;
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
          {pairsFor(d.lessons).map((pair, pi, groups) => (
            <Fragment key={pair.lessons[0].start}>
            {gapMinutes(groups[pi - 1]?.lessons.at(-1), pair.lessons[0]) > 0 && (
              <small class="break-line">Перемена · {gapMinutes(groups[pi - 1].lessons.at(-1), pair.lessons[0])} мин</small>
            )}
            <details
              class="lesson-pair"
              key={pair.lessons[0].start}
              open={selected ? pair.lessons.some(l => l.start === selected) : pi === 0}
            >
              <summary>
                <strong>
                  {pair.number ? 'Пара ' + pair.number : 'Занятие'} ·{' '}
                  {[...new Set(pair.lessons.map((l) => l.title))].join(' / ')}
                </strong>
                <small>
                  {pair.lessons[0].start}–{pair.lessons.at(-1)?.end} ·{' '}
                  {[...new Set(pair.lessons.map(l => roomLabel(l.room)))].join(' / ')}
                  {' · '}{pair.lessons.filter(l => logged.includes(l)).length}/{pair.lessons.length}
                </small>
              </summary>
              {pair.lessons.length > 1 &&
                pair.lessons.every((l) => allowed(l.start) && !marks.has(l.start)) && (
                  <button
                    disabled={busy}
                    onClick={() =>
                      mark(
                        pair.lessons.map((l) => l.start),
                        'present',
                      )
                    }
                  >
                    Был на всей паре
                  </button>
                )}
              {pair.lessons.map((l, i) => {
                const conflict = marks.get(l.start)?.schedule_conflict;
                const status = conflict
                  ? ''
                  : String(marks.get(l.start)?.data.status ?? '');
                return (
                  <Fragment key={l.start}>
                    {gapMinutes(pair.lessons[i - 1], l) > 0 && (
                      <small class="break-line">
                        Перемена ·{' '}
                        {toMinutes(l.start) -
                          toMinutes(pair.lessons[i - 1].end)}{' '}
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
                        class="journal-row"
                        onContextMenu={(e) => {
                          if (allowed(l.start)) {
                            e.preventDefault();
                            choose(l.start);
                          }
                        }}
                      >
                        <button class="lesson-info" disabled={busy} onClick={() => choose(l.start)} aria-haspopup="dialog">
                          <small>
                            {l.start} – {l.end}
                            {' · ' + roomLabel(l.room)}
                            {l.teacher && ' · ' + l.teacher}
                          </small>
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
                        </button>
                        <div class="mark-actions">
                          {!status && allowed(l.start) && (
                            <button
                              disabled={busy}
                              aria-label={'Был в ' + l.start}
                              onClick={() => mark([l.start], 'present')}
                            >
                              Был
                            </button>
                          )}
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
                            {status
                              ? words[status]
                              : allowed(l.start)
                                ? 'Другая'
                                : conflict
                                  ? 'Изменён'
                                  : 'Позже'}
                          </button>
                        </div>
                      </div>
                    </SwipeRow>
                  </Fragment>
                );
              })}
            </details>
            </Fragment>
          ))}
        </>
      ) : (
        <p>В расписании на этот день нет уроков.</p>
      )}
      {lesson && (
        <Sheet title={lesson.title} close={() => choose(null)}>
          <p class="lesson-meta">
            {d.date.split('-').reverse().join('.')} · {lesson.start}–{lesson.end}<br/>
            {roomLabel(lesson.room)}{lesson.teacher && ' · ' + lesson.teacher}
          </p>
          {!allowed(lesson.start) ? <p>{marks.get(lesson.start)?.schedule_conflict
            ? 'Расписание изменилось. Старая отметка осталась в истории.'
            : 'Отметить посещение можно с начала урока.'}</p> : <>
          <h3>Посещение</h3>
          <div class="mark-options">
            {['present', 'absent', 'late', 'excused'].map((s) => (
              <button
                key={s}
                data-tone={s}
                disabled={busy}
                aria-pressed={marks.get(lesson.start)?.data.status === s}
                onClick={() => mark([lesson.start], s)}
              >
                <Icon name={s === 'present' ? 'check-circle' : s === 'absent' ? 'calendar-x' :
                  s === 'late' ? 'clock' : 'shield-check'} size={20} />
                {words[s]}
              </button>
            ))}
          </div>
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
          </>}
        </Sheet>
      )}
    </section>
  );
}
