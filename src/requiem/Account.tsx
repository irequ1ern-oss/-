import { ProfileSummary } from './ProfileSky';
import { Directory, type DirectoryView } from './Directory';
import { useFeedback } from './motion';
import { Practice, Advice } from './Semester';
import { AiUsage } from './AiUsage';
import { Sheet } from './Sheet';
import { colors, setDeviceLook } from './theme';
import { Settings } from './Appearance';
import { Choice, strategies } from './Choice';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'preact/hooks';
import { moscowClock, toMinutes } from '../core/time';
import { api, download, type Identity, type Desk, type Fields } from './client';
import { Editor } from './Editor';
import { Attendance, Dashboard, layout, type Edit } from './Desk';
import {
  AdminCatalog,
  ArchiveList,
  Oracle,
  Horizon,
  Journal,
  Reports,
  Simulator,
  Transit,
  type Runner,
} from './Tools';
import { MemoryReview } from './Resources';
import { opened, syncDrafts } from './vault';
import { PushControl } from './PushControl';
import { Room, RoomButton } from './Room';
import { Shay } from './Shay';
import { Icon } from '../ui/Icon';
import { DatePicker } from '../ui/DatePicker';
import { Dock, Launcher, Search, sections } from './Navigation';
import { ScheduleEditor } from './ScheduleEditor';
import { StudyCalendar } from './StudyCalendar';
import { Achievements, AwardNotice } from './Achievements';
import { Accounts } from './Accounts';
import { LessonTimer } from './LessonTimer';
import { Statistics, type Review } from './Statistics';
import { Profile } from './Profile';
import './overview.css';
import './motion.css';
export default function Account({
  u,
  logout,
}: {
  u: Identity;
  logout: () => void;
}) {
  const [question, prefill] = useState('');
  useFeedback();
  const initial = 'desk',
    [page, go] = useState(location.hash.slice(1) || initial),
    [day, date] = useState(() => moscowClock().date),
    [snapshot, set] = useState<Desk | null>(null),
    [error, fail] = useState(''),
    [busy, work] = useState(false);
  // Keep the frame while another date loads. Only the exact day may be edited.
  const d = snapshot?.date === day ? snapshot : null;
  const [staleCalendar, setStaleCalendar] = useState(false);
  const activeDay = useRef(day);
  activeDay.current = day;
  const forms = useRef<{ revision: string; schemas: Desk['schemas'] } | null>(
    null,
  );
  const pending = useRef<AbortController | null>(null);
  const [archive, showArchive] = useState(false);
  const [showAiUsage, setShowAiUsage] = useState(false);
  const [assistantPanel, showAssistant] = useState(false);
  const [editor, open] = useState<{
      kind: string;
      id?: string;
      initial?: Fields;
    } | null>(null),
    [menu, showMenu] = useState<'search' | null>(null),
    [focus, filter] = useState(false);
  const [restore, stage] = useState<{
    format: number;
    records: unknown[];
  } | null>(null);
  const canAdmin =
    u.permissions.accounts || u.permissions.schedule || u.permissions.catalog;
  const valid = Object.keys(sections).filter((k) => k !== 'admin' || canAdmin);
  const selected = ['academy', 'journal'].includes(page)
    ? 'calendar'
    : valid.includes(page)
      ? page
      : initial;
  const secondary = [
    'subjects',
    'tasks',
    'chronos',
    'ledger',
    'transit',
    'oracle',
    'admin',
  ].includes(selected);
  const [target, selectLesson] = useState<{
    day: string;
    start: string;
  } | null>(null);
  const settings = snapshot?.records.find((r) => r.kind === 'workshop');
  const config = settings?.data;
  const defaultDays = Number(config?.stats_days ?? 28);
  const [period, choosePeriod] = useState<{
    days: number | 'month';
    preference: number;
  } | null>(null);
  const statsDays =
    period?.preference === defaultDays ? period.days : defaultDays;

  const directory = useRef<DirectoryView | null>(null);
  const [review, resume] = useState<Review>();
  const [fromStats, cameFromStats] = useState(false);
  const position = useRef<number | null>(null);
  const openLesson = (when: string, start: string, view?: Review) => {
    date(when);
    selectLesson({ day: when, start });
    navigate('calendar', view);
  };
  const previous = useRef('desk');
  const navigate = (k: string, view?: Review) => {
    if (k === 'room' && selected !== 'room') previous.current = selected;
    if (k === 'subjects') directory.current = null;
    showArchive(false);
    if (k !== 'calendar') selectLesson(null);
    if (k === 'desk' && selected === 'desk') date(moscowClock().date);
    if (selected !== k) {
      // Only view preferences and coordinates, never the underlying records.
      history.replaceState(
        { nyx: { day, y: window.scrollY, view, fromStats } },
        '',
      );
      history.pushState(null, '', '#' + k);
      resume(undefined);
      cameFromStats(selected === 'stats' && k === 'calendar');
      position.current = null;
    }
    go(k);
    window.scrollTo({ top: 0, behavior: 'instant' });
    showMenu(null);
  };
  const run: Runner = useCallback(async (fn) => {
    try {
      fail('');
      await fn();
    } catch (e) {
      fail((e as Error).message);
    }
  }, []);
  const reload = useCallback(async () => {
    if (activeDay.current !== day) return;
    pending.current?.abort();
    const request = new AbortController();
    pending.current = request;
    const { signal } = request;
    try {
      // Synchronise first so a successful reconnect only needs one workspace read.
      let syncError: unknown;
      if (opened()?.user === u.username && opened()?.drafts.length) {
        try {
          await syncDrafts(u.username);
        } catch (e) {
          syncError = e;
        }
      }
      if (signal.aborted || activeDay.current !== day) return;
      const cached = forms.current;
      const query = new URLSearchParams({ day });
      if (cached) query.set('schema_revision', cached.revision);
      const data = await api<
        Omit<Desk, 'schemas'> & {
          schema_revision?: string;
          schemas: Desk['schemas'] | null;
        }
      >('workspace?' + query, undefined, signal);
      if (signal.aborted || activeDay.current !== day) return;
      if (data.username !== u.username) {
        window.dispatchEvent(new Event('session-ended'));
        return;
      }
      const schemas =
        data.schemas ??
        (cached?.revision === data.schema_revision ? cached?.schemas : null);
      if (!schemas) {
        forms.current = null;
        throw new Error('Не удалось загрузить формы. Обнови данные.');
      }
      if (data.schema_revision)
        forms.current = { revision: data.schema_revision, schemas };
      set({ ...data, schemas });
      setStaleCalendar(false);
      if (syncError) throw syncError;
    } catch (e) {
      if (!signal.aborted && activeDay.current === day) throw e;
    } finally {
      if (pending.current === request) pending.current = null;
    }
  }, [day, u.username]);
  useEffect(() => {
    void run(reload);
    return () => {
      pending.current?.abort();
    };
  }, [reload]);
  useLayoutEffect(() => {
    const prior = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = prior;
    };
  }, []);
  useLayoutEffect(() => {
    if (!d || position.current === null) return;
    window.scrollTo({ top: position.current, behavior: 'instant' });
    position.current = null;
  }, [d, selected]);
  useEffect(() => {
    const nav = () => {
        const next = location.hash.slice(1) || initial;
        const saved = history.state?.nyx;
        if (saved?.day) date(saved.day);
        if (saved?.view)
          choosePeriod({ days: saved.view.length, preference: defaultDays });
        resume(saved?.view);
        cameFromStats(!!saved?.fromStats);
        position.current = saved?.y ?? 0;
        selectLesson(null);
        go(next);
        showMenu(null);
      },
      key = (e: KeyboardEvent) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          (e.code === 'KeyK' || e.key.toLowerCase() === 'k')
        ) {
          if (e.repeat || (document.querySelector('dialog[open]') && !menu))
            return;
          e.preventDefault();
          showMenu((x) => (x === 'search' ? null : 'search'));
        }
      };
    const online = () => {
      void run(reload);
    };
    addEventListener('hashchange', nav);
    addEventListener('keydown', key);
    addEventListener('online', online);
    return () => {
      removeEventListener('hashchange', nav);
      removeEventListener('keydown', key);
      removeEventListener('online', online);
    };
  }, [reload, initial, defaultDays, menu]);
  useEffect(() => {
    if (!d?.calendar_revision) return;
    const controller = new AbortController();
    let checking = false;
    const check = async () => {
      if (
        checking ||
        pending.current ||
        document.hidden ||
        controller.signal.aborted
      )
        return;
      checking = true;
      try {
        const live = await api<{
          revision: string;
          today: string;
          username: string;
        }>('schedule/revision', undefined, controller.signal);
        if (controller.signal.aborted) return;
        if (live.username !== u.username)
          window.dispatchEvent(new Event('session-ended'));
        else if (live.today !== d.today && d.date === d.today) {
          if (!editor) date(live.today);
        } else if (
          live.revision !== d.calendar_revision ||
          live.today !== d.today
        )
          await reload();
        else setStaleCalendar(false);
      } catch {
        if (!controller.signal.aborted) setStaleCalendar(true);
      } finally {
        checking = false;
      }
    };
    const timer = window.setInterval(check, 60000);
    window.addEventListener('focus', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      controller.abort();
      clearInterval(timer);
      window.removeEventListener('focus', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [d?.calendar_revision, d?.today, d?.date, u.username, reload, editor]);
  const edit: Edit = (kind, id, initial) => {
    showMenu(null);
    open({ kind, id, initial });
  };
  const props = d ? { d, edit, run, reload } : null;
  function records(kinds: string[]) {
    return props && <ArchiveList {...props} kinds={kinds} />;
  }
  const realLogout = () =>
    run(async () => {
      work(true);
      try {
        await api('logout', {});
        logout();
      } finally {
        work(false);
      }
    });
  useEffect(() => {
    if (d) setDeviceLook(config ?? {});
  }, [config, d]);
  if (selected === 'room')
    return (
      <div
        class={'rq-shell room-shell' + (config?.reduced_motion ? ' still' : '')}
        style={colors()}
      >
        <Room
          key={u.username}
          u={u}
          back={() => {
            history.replaceState(null, '', '#' + previous.current);
            go(previous.current);
          }}
        />
      </div>
    );
  return (
    <div
      style={colors()}
      class={
        'rq-shell' +
        (config?.reduced_motion ? ' still' : '') +
        (assistantPanel && selected !== 'shay' ? ' has-assistant' : '')
      }
    >
      <div class="rq-body" data-page={selected}>
        {(selected !== 'shay' || !u.permissions.ai) && (
          <header class="rq-top">
            <button
              class="ny-brand"
              aria-label="На главную"
              onClick={() => navigate('desk')}
            >
              <strong class="wordmark">NYX</strong>
            </button>
            <div class="inline">
              <DatePicker
                label="Учебная дата"
                value={day}
                onChange={(v) => {
                  selectLesson(null);
                  resume(undefined);
                  date(v);
                }}
              />
              {u.permissions.ai && selected !== 'shay' && (
                <button
                  class="rq-assistant-toggle"
                  aria-expanded={assistantPanel}
                  onClick={() => showAssistant((v) => !v)}
                >
                  ИИ-ассистент
                </button>
              )}
              <RoomButton user={u.username} open={() => navigate('room')} />
              <button
                aria-keyshortcuts="Control+k Meta+k"
                onClick={() => showMenu('search')}
                aria-label="Поиск и команды"
              >
                <svg
                  width="20"
                  height="20"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  aria-hidden="true"
                >
                  <circle cx="10" cy="10" r="7" />
                  <path d="M15 15l6 6" />
                </svg>
                <kbd>
                  {/Mac|iPhone|iPad/.test(navigator.platform)
                    ? '⌘ K'
                    : 'Ctrl K'}
                </kbd>
              </button>
            </div>
          </header>
        )}
        {(secondary || selected === 'tools') && (
          <div class="ny-subhead">
            {secondary && (
              <button
                class="ny-up"
                aria-label="К инструментам"
                onClick={() => navigate('tools')}
              >
                <Icon name="caret-left" size={19} />
              </button>
            )}
            <h1 class="page-title" id="ny-tools-title">
              {sections[selected]}
            </h1>
            {d && (
              <LessonTimer
                lessons={d.lessons}
                date={d.date}
                records={d.records}
                openLesson={(start) => openLesson(d.date, start)}
                compact
              />
            )}
          </div>
        )}
        {staleCalendar && (
          <aside role="status">
            Показано последнее загруженное расписание.{' '}
            <button onClick={() => run(reload)}>Проверить обновления</button>
          </aside>
        )}
        {error && (
          <aside class="rq-error" role="alert">
            {snapshot && !d
              ? 'Не удалось загрузить данные на ' +
                day.split('-').reverse().join('.')
              : error}{' '}
            <button onClick={() => run(reload)}>Обновить</button>
          </aside>
        )}
        {selected === 'admin' && canAdmin && (
          <>
            {u.permissions.accounts && <Accounts />}
            {u.permissions.schedule && d && (
              <ScheduleEditor subjects={d.subjects} reload={reload} />
            )}
            {u.permissions.catalog && (
              <AdminCatalog
                run={run}
                owner={u.role === 'Owner'}
                reload={reload}
              />
            )}
          </>
        )}
        {selected === 'profile' && (
          <Profile
            key={u.username}
            u={u}
            navigate={navigate}
            logout={realLogout}
            busy={busy}
            summary={
              d && (
                <ProfileSummary d={d} length={statsDays} navigate={navigate} />
              )
            }
            practice={d && <Practice d={d} reload={reload} />}
          >
            {d ? (
              <section class="rq-card">
                <button
                  onClick={() =>
                    download(
                      'requiem-export.json',
                      JSON.stringify(
                        {
                          format: 1,
                          exported: new Date().toISOString(),
                          records: d.records,
                        },
                        null,
                        2,
                      ),
                    )
                  }
                >
                  Экспортировать JSON
                </button>
                <label class="file">
                  Импорт копии
                  <input
                    type="file"
                    accept=".json"
                    onChange={(e) => {
                      const f = e.currentTarget.files?.[0];
                      if (f)
                        run(async () => {
                          if (f.size > 700000)
                            throw Error('Файл слишком большой');
                          const data = JSON.parse(await f.text());
                          if (data.format !== 1 || !Array.isArray(data.records))
                            throw Error('Неверный формат копии');
                          stage({ format: 1, records: data.records });
                        });
                    }}
                  />
                </label>
                <details
                  open={archive}
                  onToggle={(e) => showArchive(e.currentTarget.open)}
                >
                  <summary>Память, семестры и журнал действий</summary>
                  {archive && (
                    <>
                      {records(['memory', 'term'])}
                      <MemoryReview d={d} run={run} reload={reload} />
                      <Journal run={run} />
                    </>
                  )}
                </details>
                {restore && (
                  <button
                    onClick={() =>
                      run(async () => {
                        await api('restore', restore);
                        stage(null);
                        await reload();
                      })
                    }
                  >
                    Подтвердить импорт · {restore.records.length} записей
                  </button>
                )}
              </section>
            ) : (
              <p>Учебные данные пока недоступны.</p>
            )}
          </Profile>
        )}
        {selected === 'workshop' && d && (
          <Settings
            key={u.username}
            u={u}
            d={d}
            entry={settings}
            reload={reload}
            navigate={navigate}
            canAdmin={canAdmin}
          />
        )}
        {selected === 'calendar' && (
          <div class="cal-layout">
            <StudyCalendar
              date={day}
              today={snapshot?.today ?? moscowClock().date}
              desk={d}
              select={date}
              analytics={() => {
                choosePeriod({ days: 'month', preference: defaultDays });
                navigate('stats');
              }}
              back={fromStats ? () => history.back() : undefined}
            />
            {!d && !error && (
              <div class="ny-loading-rows" role="status">
                Загружаю уроки…
              </div>
            )}
            {props && d?.date === day && (
              <Attendance
                key={day}
                {...props}
                select={date}
                initial={target?.day === day ? target.start : undefined}
                consumed={() => selectLesson(null)}
              />
            )}
          </div>
        )}
        {!d &&
          !error &&
          selected !== 'calendar' &&
          !(selected === 'desk' && snapshot) && (
            <div class="ny-pending" role="status">
              Загружаю данные…
            </div>
          )}
        {selected === 'desk' && snapshot && (
          <Dashboard
            d={snapshot}
            requested={day}
            failed={!!error}
            edit={edit}
            run={run}
            reload={reload}
            length={statsDays}
            stats={() => navigate('stats')}
            travel={() => navigate('transit')}
            openLesson={(start) => openLesson(snapshot.date, start)}
            select={date}
            journal={() => navigate('calendar')}
            advice={
              d &&
              d.date === d.today &&
              u.permissions.ai &&
              !staleCalendar &&
              config?.daily_hints !== false && (
                <Advice
                  key={d.username + d.today}
                  d={d}
                  ask={(q) => {
                    prefill(q);
                    navigate('shay');
                  }}
                />
              )
            }
          />
        )}
        {props && d && (
          <>
            {selected === 'tools' && <Launcher navigate={navigate} />}
            {selected === 'achievements' && (
              <Achievements d={d} back={() => navigate('tools')} />
            )}
            {selected === 'stats' && (
              <>
                <Statistics
                  initial={review}
                  length={statsDays}
                  choose={(days) =>
                    choosePeriod({ days, preference: defaultDays })
                  }
                  d={d}
                  editSubject={(id) => edit('subject', id, { subject: id })}
                  journal={(when, start, view) => {
                    if (when && start) return openLesson(when, start, view);
                    if (when) date(when);
                    navigate('calendar', view);
                  }}
                />
                {u.permissions.ai && (
                  <section class="rq-card ny-ai-link">
                    <div>
                      <h2>Использование ИИ</h2>
                      <p>Месячный расход и история токенов</p>
                    </div>
                    <button onClick={() => setShowAiUsage(true)}>
                      Статистика ИИ
                    </button>
                  </section>
                )}
                {showAiUsage && u.permissions.ai && (
                  <Sheet
                    title="Использование ИИ"
                    close={() => setShowAiUsage(false)}
                  >
                    <AiUsage />
                  </Sheet>
                )}
              </>
            )}
            {selected === 'subjects' && (
              <>
                <Directory
                  d={d}
                  edit={edit}
                  initial={directory.current}
                  journal={(when, start, view) => {
                    directory.current = view;
                    openLesson(when, start);
                  }}
                />
                <details class="dir-archive">
                  <summary>Оценки, заметки и правила</summary>
                  {records(['grade', 'teacher', 'observation', 'critical'])}
                </details>
              </>
            )}
            {selected === 'chronos' && (
              <>
                <Simulator key={d.date} {...props} />
                <section class="rq-card">
                  <h2>Активная стратегия</h2>
                  <Choice
                    title="Активная стратегия"
                    options={strategies(d)}
                    value={layout(d).strategy}
                    change={(strategy) => {
                      run(async () => {
                        const item = d.records.find((r) => r.kind === 'layout');
                        await api('changes', {
                          username: d.username,
                          changes: [
                            {
                              kind: 'layout',
                              id: 'default',
                              version: item?.version ?? 0,
                              data: {
                                ...layout(d),
                                strategy,
                              },
                            },
                          ],
                        });
                        await reload();
                      });
                    }}
                  />
                </section>
                {records(['strategy', 'decision'])}
                <Horizon d={d} run={run} />
              </>
            )}
            {selected === 'transit' && <Transit key={d.date} {...props} />}
            {selected === 'tasks' && config?.workload_lab && (
              <section class="rq-card">
                <h2>Нагрузка дня</h2>
                {(() => {
                  const due = d.tasks.filter((t) => t.due <= d.date);
                  const estimated = due.reduce(
                    (n, t) =>
                      n + Math.max(0, Number(t.minutes) - Number(t.spent)),
                    0,
                  );
                  const window = d.lessons
                    .slice(1)
                    .reduce(
                      (n, l, i) =>
                        n +
                        Math.max(
                          0,
                          toMinutes(l.start) - toMinutes(d.lessons[i].end),
                        ),
                      0,
                    );
                  return (
                    <p>
                      Дел со сроком к выбранной дате на {estimated} мин. Между
                      уроками {window} мин.{' '}
                      {estimated > window
                        ? 'Для части дел понадобится время за пределами учебного дня.'
                        : ''}
                    </p>
                  );
                })()}
              </section>
            )}
            {selected === 'tasks' && (
              <>
                <section class="rq-card">
                  <header>
                    <h2>План задач</h2>
                    <button onClick={() => filter(!focus)}>
                      {focus ? 'Все задачи' : 'Для дороги'}
                    </button>
                  </header>
                  {d.tasks
                    .filter((t) => !focus || (t.portable && !t.blocked))
                    .map((t) => (
                      <button class="line" onClick={() => edit('task', t._id)}>
                        {t.title}
                        <small>
                          {t.blocked ? 'Ждёт предыдущую задачу' : t.due} ·{' '}
                          {String(t.minutes)} мин
                        </small>
                      </button>
                    ))}
                </section>
                {records(['task'])}
              </>
            )}
            {selected === 'oracle' && (
              <>
                <Oracle {...props} />
                <PushControl />
                {records(['rule'])}
              </>
            )}
            {selected === 'ledger' && (
              <>
                <Reports key={d.date} {...props} />
                {records(['ledger', 'pulse'])}
              </>
            )}
            {selected === 'shay' &&
              (u.permissions.ai ? (
                <Shay
                  initialQuestion={question}
                  consumed={() => prefill('')}
                  d={d}
                  edit={edit}
                  reload={reload}
                  navigate={navigate}
                />
              ) : (
                <section class="rq-card">
                  <h2>Ассистент</h2>
                  <p>
                    Доступ к ИИ для этого аккаунта отключён администратором.
                  </p>
                </section>
              ))}
          </>
        )}
      </div>
      <AwardNotice
        key={u.username}
        d={d}
        open={() => navigate('achievements')}
      />
      {assistantPanel && selected !== 'shay' && u.permissions.ai && d && (
        <aside class="rq-assistant-panel" aria-label="Ассистент">
          <Shay
            d={d}
            edit={edit}
            reload={reload}
            close={() => showAssistant(false)}
          />
        </aside>
      )}
      <Dock selected={selected} navigate={navigate} />
      {menu && (
        <Search
          valid={valid}
          navigate={navigate}
          d={d}
          edit={edit}
          close={() => showMenu(null)}
        />
      )}
      {editor && d && (
        <Editor
          key={editor.kind + editor.id}
          desk={d}
          {...editor}
          entry={d.records.find(
            (r) => r.kind === editor.kind && r.id === editor.id,
          )}
          closed={() => open(null)}
          saved={reload}
        />
      )}
    </div>
  );
}
