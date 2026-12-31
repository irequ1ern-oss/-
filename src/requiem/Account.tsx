import { useSwipe } from '../ui/swipe';
import type { DirectoryView } from './Directory';
import { useFeedback } from './motion';
import { Practice, Advice, Plan } from './Semester';
import type { SettingsDraft } from './Appearance';
import type { Feature } from './Navigation';
import { CommuteSettings, showJourney } from './Commute';
import { Sheet } from './Sheet';
import { colors, setDeviceLook } from './theme';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/hooks';
import { moscowClock } from '../core/time';
import {
  api,
  download,
  type Identity,
  type Desk,
  type Fields,
  type WorkspaceRead,
  type InitialRead,
} from './client';
import { ArchiveList } from './RecordList';
import { Attendance, Dashboard, type Edit } from './Desk';
import type { Runner } from './Tools';
import { opened, syncDrafts } from './vault';
import { RoomButton } from './RoomEntry';
import { Icon } from '../ui/Icon';
import { DatePicker } from '../ui/DatePicker';
import { Launcher } from './Launcher';
import { Dock, Search, sections } from './Navigation';
import { StudyCalendar } from './StudyCalendar';
import { Achievements, AwardNotice } from './Achievements';
import { LessonTimer } from './LessonTimer';
import type { Review } from './Statistics';
import type { Season } from './terms';
import { Profile } from './Profile';
import './overview.css';
import './motion.css';
import './polish.css';
import './daylight.css';
import type { Card } from './Group';
import './unified.css';
import './integration.css';
import './study.css';
import './commons.css';
import './journey.css';
import './notebook.css';
import './lumen.css';
import './refraction.css';
import './lesson.css';
import './work.css';
import type { LessonView } from './LessonHub';
import { ShiftLog, ShiftDiary } from './ShiftLog';
import { returnRoute, useRouteMotion } from './routeMotion';
import { lightAt } from './daily';
import { useClock, refreshClock } from './useClock';
import { panel, Pending } from './Panel';
import {
  MemoryContext,
  StudyMemory,
  RecentDays,
  useStudyMemory,
} from './studyMemory';

const statsModule = () => import('./Statistics');
const roomModule = () => import('./Room');
const Statistics = panel(() => statsModule().then((m) => m.Statistics));
const Room = panel(() => roomModule().then((m) => m.Room));
const ProfileSummary = panel(() =>
  import('./ProfileSky').then((m) => m.ProfileSummary),
);
const AiUsage = panel(() => import('./AiUsage').then((m) => m.AiUsage));
const Forecast = panel(() => import('./Forecast').then((m) => m.Forecast));
const MemoryReview = panel(() =>
  import('./Resources').then((m) => m.MemoryReview),
);
const Journal = panel(() => import('./Tools').then((m) => m.Journal));
const Transit = panel(() => import('./Tools').then((m) => m.Transit));
const AdminCatalog = panel(() => import('./Tools').then((m) => m.AdminCatalog));
const Editor = panel(() => import('./Editor').then((m) => m.Editor));
const Notebook = panel(() => import('./Notebook').then((m) => m.Notebook));
const Directory = panel(() => import('./Directory').then((m) => m.Directory));
const Settings = panel(() => import('./Appearance').then((m) => m.Settings));
const Agenda = panel(() => import('./Agenda').then((m) => m.Agenda));
const Inbox = panel(() => import('./Inbox').then((m) => m.Inbox));
const PushControl = panel(() =>
  import('./PushControl').then((m) => m.PushControl),
);
const Shay = panel(() => import('./Shay').then((m) => m.Shay));
const Accounts = panel(() => import('./Accounts').then((m) => m.Accounts));
const ScheduleEditor = panel(() =>
  import('./ScheduleEditor').then((m) => m.ScheduleEditor),
);

const redirects = new Map([
  ['academy', 'calendar'],
  ['journal', 'calendar'],
  ['ledger', 'stats'],
  ['chronos', 'stats'],
]);

export default function Account(props: {
  u: Identity;
  logout: () => void;
  first: InitialRead;
}) {
  const [memory] = useState(() => new StudyMemory());
  useEffect(() => () => memory.clear(), [memory]);
  return (
    <MemoryContext.Provider value={memory}>
      <Workspace {...props} />
    </MemoryContext.Provider>
  );
}

function Workspace({
  first,
  u,
  logout,
}: {
  first: InitialRead;
  u: Identity;
  logout: () => void;
}) {
  const memory = useStudyMemory();
  const skyPhase = lightAt(useClock().minutes);
  const [question, prefill] = useState('');

  const swipeBack = useSwipe(back, true);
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
  const payload = useRef<{
    revision: string;
    schemas: Desk['schemas'];
    records: Desk['records'];
    recordsRevision?: string;
  } | null>(null);
  const pending = useRef<AbortController | null>(null);
  const [recent] = useState(() => new RecentDays());
  useEffect(() => {
    const invalidate = () => recent.clear();
    window.addEventListener('focus', invalidate);
    document.addEventListener('visibilitychange', invalidate);
    return () => {
      window.removeEventListener('focus', invalidate);
      document.removeEventListener('visibilitychange', invalidate);
    };
  }, [recent]);
  const [archive, showArchive] = useState(false);
  const [showAiUsage, setShowAiUsage] = useState(false);
  const [assistantPanel, showAssistant] = useState(false);
  const [editor, open] = useState<{
      kind: string;
      id?: string;
      initial?: Fields;
    } | null>(null),
    [menu, showMenu] = useState<'search' | 'actions' | null>(null);
  const diaryEntry = useRef<string>();
  const [feature, panel] = useState<Feature | null>(null);
  const [restore, stage] = useState<{
    format: number;
    records: unknown[];
  } | null>(null);
  const canAdmin =
    u.permissions.accounts || u.permissions.schedule || u.permissions.catalog;
  const valid = Object.keys(sections).filter(
    (k) =>
      (k !== 'admin' || canAdmin) &&
      (k !== 'transit' || !snapshot || showJourney(snapshot)),
  );
  const bookTab =
    page === 'records/grades'
      ? 'grade'
      : page === 'records/study'
        ? 'study'
        : page === 'records'
          ? 'note'
          : null;
  const book = useRef<import('./Notebook').BookView | null>(null);
  const notification = page === 'oracle/received' || page === 'oracle/rules';
  const discussion = useRef<Card | undefined>(undefined);
  const post =
    /^room\/([1-9]\d{0,14}|questions|saved|assignments|lessons)$/.exec(
      page,
    )?.[1];
  const selected = bookTab
    ? 'records'
    : post
      ? 'room'
      : notification
        ? 'oracle'
        : (redirects.get(page) ?? (valid.includes(page) ? page : initial));
  useLayoutEffect(() => {
    if (bookTab || post || notification || page === selected) return;
    history.replaceState(history.state, '', '#' + selected);
    go(selected);
  }, [bookTab, notification, post, page, selected]);
  const secondary = [
    'subjects',
    'tasks',
    'records',
    'transit',
    'oracle',
    'admin',
  ].includes(selected);
  const [target, selectLesson] = useState<{
    day: string;
    start: string;
    subject?: string | null;
    title?: string | null;
    view?: LessonView;
  } | null>(null);
  const returnLesson = useRef<{
    page: string;
    target: NonNullable<typeof target>;
  } | null>(null);
  function matches(l: Desk['lessons'][number], to: NonNullable<typeof target>) {
    return (
      l.start === to.start &&
      (to.subject
        ? l.subject === to.subject
        : !to.title || to.title === l.title)
    );
  }
  const transitView = useRef<import('./Tools').TransitView | null>(null);
  const taskFilters = useRef<import('./Agenda').TaskFilters | null>(null);
  const preferences = useRef<SettingsDraft | null>(null);
  const settings = snapshot?.records.find((r) => r.kind === 'workshop');
  const config = settings?.data;
  const defaultDays = Number(config?.stats_days ?? 28);
  const [period, choosePeriod] = useState<{
    days: number | 'month' | 'term';
    preference: number;
  } | null>(null);
  const statsDays =
    period?.preference === defaultDays ? period.days : defaultDays;

  const directory = useRef<DirectoryView | null>(null);
  const [directoryKey, remountDirectory] = useState(0);
  const [review, resume] = useState<Review>();
  // The tentative lesson choices stay in memory during a visit to the journal.
  const forecastDraft = useRef<{ key: string; skip: Set<string> } | null>(null);
  const [fromStats, cameFromStats] = useState(false);
  const position = useRef<number | null>(null);
  const lastStats = useRef<Review | undefined>(undefined);
  const tabs = useRef(
    new Map<string, { key: string; top: number; view?: Review }>(),
  );
  const tabKey = JSON.stringify([
    day,
    d?.today,
    d?.calendar_revision,
    statsDays,
  ]);
  const openLesson = (
    when: string,
    start: string,
    view?: Review,
    subject?: string | null,
    title?: string | null,
  ) => {
    date(when);
    selectLesson({ day: when, start, subject, title });
    navigate('calendar', view);
  };
  const remember = useRouteMotion(selected);
  const previous = useRef('desk');
  // Prepare code, never personal data, after the journal is already visible.
  useEffect(() => {
    if (selected !== 'calendar' || !snapshot || document.hidden) return;
    const link = (
      navigator as Navigator & {
        connection?: { saveData?: boolean; effectiveType?: string };
      }
    ).connection;
    if (link?.saveData || link?.effectiveType?.includes('2g')) return;
    const t = setTimeout(() => {
      if (navigator.onLine && !document.hidden)
        void statsModule().catch(() => {});
    }, 450);
    return () => clearTimeout(t);
  }, [selected, !!snapshot]);
  const seasonReview=(season:Season):Review=>({
    length:statsDays,group:'subject',grades:false,missed:false,picked:null,filter:null,overview:true,season
  });
  const navigate = (k: string, view?: Review, dock = false, report?:Review) => {
    if (k === 'stats') void statsModule().catch(() => {});
    if (k === 'room' || k.startsWith('room/'))
      void roomModule().catch(() => {});
    if (
      (k === 'tools' || k === 'profile') &&
      history.state?.nyxFrom === k &&
      !menu &&
      [
        'profile',
        'workshop',
        'subjects',
        'tasks',
        'records',
        'transit',
        'oracle',
        'achievements',
        'admin',
      ].includes(selected)
    ) {
      history.back();
      return;
    }
    if ((k === 'room' || k.startsWith('room/')) && selected !== 'room')
      previous.current = selected;
    if (k === 'subjects') directory.current = null;
    if (k === 'transit') transitView.current = null;
    if (k === 'records' || k.startsWith('records/')) book.current = null;
    showArchive(false);
    panel(null);
    if (k !== 'calendar') selectLesson(null);
    if (k === 'desk' && selected === 'desk') {
      date(moscowClock().date);
      refreshClock();
    }
    if (page !== k) {
      if (['desk', 'calendar', 'stats', 'tools'].includes(selected) && d) {
        tabs.current.set(selected, {
          key: tabKey,
          top: window.scrollY,
          view: selected === 'stats' ? lastStats.current : undefined,
        });
      }
      remember(k);
      // Never store personal records, form data or search terms in browser history.
      const state = { nyxFrom: selected };
      if (
        history.state?.nyxLesson ||
        (selected === 'records' && k.startsWith('records')) ||
        (selected === 'oracle' && k.startsWith('oracle'))
      ) {
        // Replace a transient lesson or sibling tab so Back never visits an empty copy.
        if (!history.state?.nyxLesson) state.nyxFrom = history.state?.nyxFrom;
        history.replaceState(state, '', '#' + k);
      } else {
        history.replaceState(
          {
            nyxFrom: history.state?.nyxFrom,
            nyxTab: history.state?.nyxTab,
            nyx: { day, y: window.scrollY, view, fromStats },
          },
          '',
        );
        history.pushState(state, '', '#' + k);
      }
      const prior = dock ? tabs.current.get(k) : undefined;
      const saved = prior?.key === tabKey ? prior : undefined;
      // Start on explicit navigation, in parallel with the code download.
      // The mounted tab joins the same request and handles retry/errors.
      const term=d?.semester;
      const transition = dock && k==='stats' && term && d.date===d.today && d.today>=term.last && d.today<=term.first;
      const nextReview=report ?? saved?.view ?? (transition ? seasonReview(d.today===term.first?'spring':'autumn') : undefined);
      if (k === 'stats' && d && !nextReview?.grades && !nextReview?.overview)
        void memory.outlook(d).catch(() => {});
      resume(nextReview);
      cameFromStats(selected === 'stats' && k === 'calendar');
      position.current = saved?.top ?? null;
    }
    go(k);
    if (page === k || !position.current)
      window.scrollTo({ top: 0, behavior: 'instant' });
    showMenu(null);
  };
  function openSeason(season:Season){
    navigate('stats',undefined,false,seasonReview(season));
  }
  const from = useMemo(() => history.state?.nyxFrom, [page]);
  const up = returnRoute(from, selected, valid);
  const upLabel = up === 'tools' ? 'К инструментам' : 'Назад · ' + sections[up];
  function back() {
    if (history.state?.nyxFrom === up) history.back();
    else {
      history.replaceState(null, '', '#tools');
      go('tools');
      window.scrollTo({ top: 0, behavior: 'instant' });
    }
  }
  const run: Runner = useCallback(async (fn) => {
    try {
      fail('');
      await fn();
    } catch (e) {
      fail((e as Error).message);
    }
  }, []);
  const fetchDay = useCallback(
    async (switching: boolean) => {
      if (activeDay.current !== day) return;
      if (!switching || opened()?.drafts.length) recent.clear();
      pending.current?.abort();
      const request = new AbortController();
      pending.current = request;
      const { signal } = request;
      try {
        // Synchronise first so a successful reconnect only needs one workspace read.
        const initial = first.current;
        first.current = null;
        let syncError: unknown;
        if (opened()?.user === u.username && opened()?.drafts.length) {
          try {
            await syncDrafts(u.username);
          } catch (e) {
            syncError = e;
          }
        }
        if (signal.aborted || activeDay.current !== day) return;
        const cached = payload.current;
        const query = new URLSearchParams({ day });
        if (cached) query.set('schema_revision', cached.revision);
        const startup =
          !cached &&
          initial?.user === u.username &&
          initial.day === day &&
          !syncError
            ? await initial.data
            : null;
        if (signal.aborted || activeDay.current !== day) return;
        const data =
          startup ??
          (await api<WorkspaceRead>(
            'workspace?' + query,
            undefined,
            signal,
            cached?.recordsRevision,
          ));
        if (signal.aborted || activeDay.current !== day) return;
        if (data.username !== u.username) {
          window.dispatchEvent(new Event('session-ended'));
          return;
        }
        const schemas =
          data.schemas ??
          (cached?.revision === data.schema_revision ? cached?.schemas : null);
        const records =
          data.records ??
          (data.records_revision &&
          data.records_revision === cached?.recordsRevision
            ? cached.records
            : null);
        if (!schemas || !records || data.date !== day) {
          payload.current = null;
          throw new Error('Данные изменились. Обнови страницу.');
        }
        if (data.schema_revision)
          payload.current = {
            revision: data.schema_revision,
            schemas,
            records,
            recordsRevision: data.records_revision,
          };
        const next = { ...data, schemas, records };
        recent.remember(next);
        set(next);
        setStaleCalendar(false);
        if (syncError) throw syncError;
      } catch (e) {
        if (!signal.aborted && activeDay.current === day) throw e;
      } finally {
        if (pending.current === request) pending.current = null;
      }
    },
    [day, u.username, recent, first],
  );
  const reload = useCallback(() => fetchDay(false), [fetchDay]);
  // A connected private feed is refreshed at most once per foreground window.
  // Refreshes are also throttled server-side across different devices.
  const railCheck = useRef(0);
  const personalSource = !!(d?.personal_rail && d.transit_feed);
  useEffect(() => {
    if (!personalSource) return;
    let active = true;
    const update = async () => {
      if (document.hidden || !active || Date.now() < railCheck.current) return;
      railCheck.current = Date.now() + 3 * 3600000;
      try {
        const { saved } = await api<{ saved: number }>('transit/refresh', {
          username: u.username,
          automatic: true,
        });
        if (active && saved) await reload();
      } catch {
        railCheck.current = Date.now() + 15 * 60000;
      }
    };
    void update();
    document.addEventListener('visibilitychange', update);
    const timer = window.setInterval(update, 15 * 60000);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [personalSource, u.username, reload]);
  // Restore a recently visited day before paint, so the calendar does not
  // collapse to the loader and jump back to its previous height.
  const recalled = useMemo(
    () =>
      !opened()?.drafts.length &&
      navigator.onLine &&
      !document.hidden &&
      recent.find(day, u.username, moscowClock().date),
    [day, u.username, recent],
  );
  useLayoutEffect(() => {
    if (recalled) {
      fail('');
      set(recalled);
    }
  }, [recalled]);
  useEffect(() => {
    if (!recalled) void run(() => fetchDay(true));
    return () => {
      pending.current?.abort();
    };
  }, [fetchDay, recalled]);
  useLayoutEffect(() => {
    const prior = history.scrollRestoration;
    history.scrollRestoration = 'manual';
    return () => {
      history.scrollRestoration = prior;
    };
  }, []);
  useLayoutEffect(() => {
    if (!d || position.current === null) return;
    const top = position.current;
    position.current = null;
    const restore = () => window.scrollTo({ top, behavior: 'instant' });
    restore();
    if (top <= window.scrollY + 1 || typeof ResizeObserver === 'undefined')
      return;
    // A lazily loaded page may initially be shorter than its saved offset.
    const observer = new ResizeObserver(() => {
      restore();
      if (window.scrollY >= top - 1) stop();
    });
    const timer = window.setTimeout(stop, 1800);
    const input = ['wheel', 'touchstart', 'keydown', 'pointerdown'];
    function stop() {
      observer.disconnect();
      clearTimeout(timer);
      for (const event of input) window.removeEventListener(event, stop);
    }
    for (const event of input)
      window.addEventListener(event, stop, { passive: true });
    observer.observe(document.body);
    return stop;
  }, [d, selected]);
  useEffect(() => {
    const nav = () => {
        const next = location.hash.slice(1) || initial;
        remember(next);
        const saved = history.state?.nyx;
        open(null);
        showAssistant(false);
        setShowAiUsage(false);
        if (saved?.day) date(saved.day);
        if (saved?.view)
          choosePeriod({ days: saved.view.length, preference: defaultDays });
        resume(saved?.view);
        cameFromStats(!!saved?.fromStats);
        position.current = saved?.y ?? 0;
        const prior = returnLesson.current;
        returnLesson.current = null;
        if (prior?.page === next && selected === 'room') {
          date(prior.target.day);
          selectLesson(prior.target);
        } else selectLesson(null);
        go(next);
        panel(null);
        showMenu(null);
      },
      key = (e: KeyboardEvent) => {
        if (
          (e.ctrlKey || e.metaKey) &&
          (e.code === 'KeyK' || e.key.toLowerCase() === 'k')
        ) {
          if (selected === 'room') {
            if (e.repeat || document.querySelector('dialog[open]')) return;
            e.preventDefault();
            document
              .querySelector<HTMLButtonElement>(
                '.room-head [aria-label="Поиск по чату"]',
              )
              ?.click();
            return;
          }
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
  }, [reload, initial, defaultDays, menu, selected]);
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
          rail_revision?: string;
          alarm_version?: number;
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
          (live.rail_revision ?? '') !==
            (d.personal_rail?.watch?.revision ?? '') ||
          (live.alarm_version ?? 0) !==
            (d.personal_rail?.reminders?.version ?? 0) ||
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
  }, [
    d?.calendar_revision,
    d?.personal_rail?.watch?.revision,
    d?.personal_rail?.reminders?.version,
    d?.today,
    d?.date,
    u.username,
    reload,
    editor,
  ]);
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
  const discuss = (l: Desk['lessons'][number], view?: LessonView) => {
    returnLesson.current = view
      ? {
          page,
          target: {
            day: l.date || day,
            start: l.start,
            subject: l.subject,
            title: l.title,
            view,
          },
        }
      : null;
    discussion.current = {
      topic: 'lesson',
      subject: l.subject,
      day: l.date || day,
      start: l.start,
      title: l.title,
      room: l.room,
    };
    navigate('room');
  };
  useEffect(() => {
    if (selected !== 'room') {
      discussion.current = undefined;
      returnLesson.current = null;
    }
  }, [selected]);
  if (selected === 'room')
    return (
      <div
        class={'rq-shell room-shell' + (config?.reduced_motion ? ' still' : '')}
        style={colors()}
        data-sky={skyPhase}
      >
        <Room
          key={u.username + page}
          d={d}
          reload={reload}
          calendarDay={(date, start, subject, title) =>
            openLesson(date, start, undefined, subject, title)
          }
          initialMessage={(post && Number(post)) || undefined}
          initialView={
            post === 'questions'
              ? { section: 'question' }
              : post === 'saved'
                ? { section: 'saved' }
                : post === 'assignments'
                  ? { section: 'assignment' }
                  : post === 'lessons'
                    ? { section: 'lesson' }
                    : undefined
          }
          initialCard={discussion.current}
          u={u}
          back={() => {
            if (from === up) return history.back();
            history.replaceState(null, '', '#' + previous.current);
            go(previous.current);
          }}
        />
      </div>
    );
  return (
    <div
      style={colors()}
      data-sky={skyPhase}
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
        {secondary && (
          <div class="ny-subhead" {...swipeBack}>
            <button class="ny-up" aria-label={upLabel} onClick={back}>
              <Icon name="caret-left" size={19} />
            </button>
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
            back={back}
            backLabel={upLabel}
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
                      {d.records.some((r) =>
                        ['strategy', 'decision', 'ledger', 'pulse'].includes(
                          r.kind,
                        ),
                      ) && (
                        <details>
                          <summary>Архив планирования</summary>
                          {records(['strategy', 'decision', 'ledger', 'pulse'])}
                        </details>
                      )}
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
            draft={preferences}
            feature={panel}
            reload={reload}
            navigate={navigate}
            back={back}
            backLabel={upLabel}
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
              openSeason={openSeason}
              analytics={() => {
                choosePeriod({ days: 'month', preference: defaultDays });
                navigate('stats');
              }}
              back={
                fromStats ||
                ['records', 'tasks', 'subjects', 'oracle', 'room'].includes(up)
                  ? back
                  : undefined
              }
              backLabel={fromStats ? 'К аналитике' : upLabel}
            />
            {!d && !error && <Pending />}
            {d &&
              d.date === day &&
              d.semester?.status !== 'practice' &&
              d.records.some((r) => r.kind === 'shift_log' && r.id === day) && (
                <ShiftLog d={d} reload={reload} />
              )}
            {target?.day === day &&
              d?.date === day &&
              !d.lessons.some((l) => matches(l, target)) && (
                <p class="pw-gone" role="status">
                  Расписание изменилось. Исходного урока на это время больше
                  нет.
                </p>
              )}
            {props && d?.date === day && (
              <Attendance
                travel={() => navigate('transit')}
                discuss={discuss}
                key={day}
                {...props}
                select={date}
                initial={
                  target?.day === day &&
                  d.lessons.some((l) => matches(l, target))
                    ? target.start
                    : undefined
                }
                restore={target?.view}
                consumed={() => selectLesson(null)}
              />
            )}
          </div>
        )}
        {!d &&
          !error &&
          selected !== 'calendar' &&
          !(selected === 'desk' && snapshot) && <Pending />}
        {selected === 'desk' && snapshot && (
          <Dashboard
            initial={
              target?.view &&
              target.day === day &&
              snapshot.date === day &&
              snapshot.lessons.some((l) => matches(l, target))
                ? target.start
                : undefined
            }
            restore={target?.view}
            consumed={() => selectLesson(null)}
            tasks={() => navigate('tasks')}
            discuss={discuss}
            d={snapshot}
            requested={day}
            failed={!!error}
            edit={edit}
            run={run}
            reload={reload}
            length={statsDays}
            openSeason={openSeason}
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
            {selected === 'tools' && (
              <Launcher
                edit={edit}
                actions={() => showMenu('actions')}
                key={d.username}
                d={d}
                navigate={navigate}
              />
            )}
            {bookTab && (
              <Notebook
                {...props}
                tab={bookTab}
                view={book}
                changeTab={(tab) => {
                  const path =
                    tab === 'note'
                      ? 'records'
                      : 'records/' + (tab === 'grade' ? 'grades' : 'study');
                  history.replaceState(history.state, '', '#' + path);
                  go(path);
                }}
                lesson={(day, start, subject) =>
                  openLesson(day, start, undefined, subject)
                }
                subject={(id) => {
                  navigate('subjects');
                  directory.current = {
                    teachers: false,
                    trail: [{ kind: 'subject', key: id }],
                    filter: false,
                    limit: 6,
                    query: '',
                    position: 0,
                  };
                  remountDirectory((n) => n + 1);
                }}
              />
            )}
            {selected === 'achievements' && (
              <Achievements d={d} back={back} backLabel={upLabel} />
            )}
            {selected === 'stats' && (
              <>
                <Statistics
                  initial={review}
                  remember={lastStats}
                  draft={forecastDraft}
                  reload={reload}
                  openWork={(id) => edit('task', id)}
                  addGrade={(when) => edit('grade', undefined, { date: when ?? d.today })}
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
                  key={directoryKey}
                  d={d}
                  edit={edit}
                  initial={directory.current}
                  forecast={() => panel('forecast')}
                  records={(tab, subject, view) => {
                    directory.current = view;
                    navigate(
                      tab === 'note'
                        ? 'records'
                        : tab === 'grade'
                          ? 'records/grades'
                          : 'records/study',
                    );
                    book.current = { subject, query: '', kind: '' };
                  }}
                  journal={(when, start, view) => {
                    directory.current = view;
                    openLesson(when, start);
                  }}
                />
              </>
            )}
            {selected === 'transit' && (
              <Transit
                view={transitView}
                select={date}
                practice={() => panel('practice')}
                reminders={() => navigate('oracle/rules')}
                key={d.date}
                {...props}
              />
            )}
            {selected === 'tasks' && (
              <Agenda
                openLesson={(day, start, subject) =>
                  openLesson(day, start, undefined, subject)
                }
                filters={taskFilters}
                assignments={() => navigate('room/assignments')}
                openChat={(id) => navigate('room/' + id)}
                {...props}
                workload={!!config?.workload_lab}
              />
            )}
            {selected === 'oracle' && (
              <Inbox
                key={d.date + page}
                {...props}
                travel={() => navigate('transit')}
                journal={(when) => {
                  date(when);
                  navigate('calendar');
                }}
              >
                <PushControl
                  d={d}
                  refresh={d.personal_rail ? reload : undefined}
                />
                <details
                  class="nt-disclosure nx-rules"
                  open={d.records.some((e) => e.kind === 'rule')}
                >
                  <summary>Свои напоминания</summary>
                  {records(['rule'])}
                </details>
              </Inbox>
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
                  selectDay={date}
                  stale={staleCalendar}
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
            navigate={navigate}
            selectDay={date}
            stale={staleCalendar}
            close={() => showAssistant(false)}
          />
        </aside>
      )}
      <Dock
        actions={() => showMenu('actions')}
        selected={selected}
        navigate={(k) => navigate(k, undefined, true)}
      />
      {menu && (
        <Search
          key={menu}
          allActions={() => showMenu('actions')}
          openLesson={(start) => {
            if (d) openLesson(d.date, start);
          }}
          diary={(id) => {
            diaryEntry.current = id;
            showMenu(null);
            panel('diary');
          }}
          feature={panel}
          actionsFirst={menu === 'actions'}
          valid={valid}
          openDirectory={(target) => {
            navigate('subjects');
            directory.current = {
              teachers: target.kind === 'teacher',
              trail: [target],
              filter: false,
              limit: 6,
              query: '',
              position: 0,
            };
            remountDirectory((v) => v + 1);
          }}
          navigate={navigate}
          d={d}
          edit={edit}
          close={() => showMenu(null)}
        />
      )}
      {feature === 'diary' && d && (
        <ShiftDiary
          d={d}
          reload={reload}
          entryId={diaryEntry.current}
          close={() => panel(null)}
          plan={() => panel('practice')}
          selectDay={(when) => {
            navigate('desk');
            date(when);
          }}
        />
      )}
      {feature === 'practice' && d?.semester && (
        <Sheet title="Практика на заводе" close={() => panel(null)}>
          <Plan
            d={d}
            initial={d.semester.plan}
            saved={async () => {
              await reload();
              panel(null);
            }}
          />
        </Sheet>
      )}
      {feature === 'forecast' && d && (
        <Forecast
          standalone={() => panel(null)}
          d={d}
          edit={(id) => edit('subject', id, { subject: id })}
        />
      )}
      {feature === 'route' && d && (
        <Sheet title="Маршрут" close={() => panel(null)}>
          <CommuteSettings d={d} reload={reload} />
        </Sheet>
      )}
      {editor && d && (
        <Editor
          key={editor.kind + editor.id}
          desk={d}
          {...editor}
          fixedId={
            editor.kind === 'trip' && editor.id?.startsWith('base.')
              ? editor.id
              : undefined
          }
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
