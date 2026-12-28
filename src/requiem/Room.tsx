import {
  Digest,
  EditMessage,
  MakePoll,
  Vote,
  Media,
  uploadFor,
  type Extra,
  type Upload,
  type Highlight,
} from './GroupExtras';
import { haptic } from '../ui/haptics';
import { staticMotion } from './motion';
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, ApiError, type Identity, type Desk } from './client';
import { Sheet } from './Sheet';
import { Avatar, ProfileCard, type Person } from './Profile';
import { Editor } from './Editor';
import {
  Tabs,
  Collection,
  AddCard,
  SearchGlyph,
  describeCard,
  type Card,
  type Topic,
  type View,
} from './Group';
import './room.css';

type Quote = { author: string; text: string };
type Message = Quote &
  Extra & {
    id: number;
    card: Card | null;
    saved: boolean;
    replies: number;
    mine: boolean;
    bot: boolean;
    posted: string;
    reply: (Quote & { id: number }) | null;
    person: Person | null;
    reactions: { emoji: string; count: number; mine: boolean }[];
    waiting: boolean;
    failed: boolean;
    failure?: string | null;
  };
type TaskSeed = Pick<Message, 'id' | 'text' | 'card' | 'origin'>;
type Status = { username: string; unread: number; last: number };
type Page = Status & {
  highlights?: Highlight[];
  pin?: { id: number; text: string } | null;
  version: string;
  messages?: Message[];
  older?: boolean;
};
const clock = new Intl.DateTimeFormat('ru-RU', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});
const calendar = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Moscow',
});
function check(data: Status, user: string) {
  if (data.username === user) return true;
  window.dispatchEvent(new Event('session-ended'));
  return false;
}
function watch(ms: number, read: (signal: AbortSignal) => Promise<void>) {
  const controller = new AbortController();
  let busy = false;
  async function tick() {
    if (document.hidden || busy || controller.signal.aborted) return;
    busy = true;
    try {
      await read(controller.signal);
    } finally {
      busy = false;
    }
  }
  void tick();
  const timer = window.setInterval(tick, ms);
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
  return () => {
    controller.abort();
    clearInterval(timer);
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('online', tick);
  };
}
function Bubbles() {
  return (
    <svg
      viewBox="0 0 32 32"
      width="25"
      height="25"
      stroke="currentColor"
      fill="none"
      stroke-width="1.85"
      stroke-linejoin="round"
      stroke-linecap="round"
      aria-hidden="true"
    >
      <path d="M22 13c0 5-4.4 8.6-10 8.6a11 11 0 0 1-3.8-.6L3 23l1.5-5A8 8 0 0 1 2.4 13c0-5 4-8.8 9.8-8.8S22 8 22 13Z" />
      <path d="M24.7 12.5c5.1 2.7 6.1 8 3 12l1.1 4.4-4.9-1.6c-4.4 1.4-8.8.2-11-3M8 13h.2M12 13h.2M16 13h.2" />
    </svg>
  );
}
export function RoomButton({ user, open }: { user: string; open: () => void }) {
  const [count, set] = useState(0);
  useEffect(
    () =>
      watch(20000, async (signal) => {
        try {
          const data = await api<Status>('room/status', undefined, signal);
          if (!signal.aborted && check(data, user)) set(data.unread);
        } catch {
          /* A lost connection should not interrupt the schedule. */
        }
      }),
    [user],
  );
  return (
    <button
      class="room-launch"
      aria-label="Общий чат"
      title="Общий чат"
      aria-description={count ? 'Непрочитанных ' + count : undefined}
      onClick={open}
    >
      <Bubbles />
      {count > 0 && <b>{count >= 100 ? '99+' : count}</b>}
    </button>
  );
}

export function Room({
  u,
  back,
  d,
  reload,
  calendarDay,
  initialMessage,
  initialCard,
  initialView,
}: {
  u: Identity;
  back: () => void;
  d: Desk | null;
  reload: () => Promise<void>;
  calendarDay: (
    day: string,
    start: string,
    subject?: string | null,
    title?: string | null,
  ) => void;
  initialMessage?: number;
  initialCard?: Card;
  initialView?: View;
}) {
  const [board, browse] = useState<View | null>(initialView ?? null);
  const [mode, choose] = useState<Topic | 'choose' | null>(null);
  const [card, enclose] = useState<Card | null>(null);
  const [thread, scope] = useState<Card | null>(initialCard ?? null);
  const [scopeError, broken] = useState('');
  const since = useRef<number | null>(null);
  const [highlights, highlight] = useState<Highlight[]>([]),
    [digest, showDigest] = useState(false);
  const [editing, revise] = useState<Message | null>(null);
  const [announcement, announce] = useState(false);
  const [options, poll] = useState<string[] | null>(null),
    [making, configure] = useState(false);
  const [file, upload] = useState<Upload | null>(null),
    [preparing, prepare] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const draftFile = useRef(0);
  const [pinned, setPinned] = useState<Page['pin']>(null);
  const [version, hash] = useState('');
  const [task, plan] = useState<TaskSeed | null>(null);
  const tasks = useMemo(
    () =>
      new Map(
        d?.records
          .filter((r) => r.kind === 'task' && r.id.startsWith('room-'))
          .map((r) => [r.id, r]),
      ),
    [d?.records],
  );
  const taskFor = (id: number) => tasks.get('room-' + id);
  const firstMessage = useRef(initialMessage);
  const username = u.username;
  const [person, view] = useState<Person | null>(null);
  const [notice, notify] = useState('');
  const target = useRef<number | null>(null);
  const loadedTop = useRef<number | null>(null);
  const arrival = useRef<number | null>(null);
  const firstUnread = useRef<number | null>(null);
  const [unread, setUnread] = useState(0);
  const [reaction, pendingReaction] = useState<number | null>(null);
  const posting = useRef(false);
  const swipe = useRef<{ id: number; x: number; y: number; dx: number } | null>(
    null,
  );
  const emojis = ['❤️', '👍', '😂', '🔥', '💀', '👀'];
  const name = (m: Message) => m.person?.nickname || m.author;
  useEffect(() => {
    if (!notice) return;
    const t = setTimeout(() => notify(''), 2200);
    return () => clearTimeout(t);
  }, [notice]);
  const [messages, display] = useState<Message[]>([]),
    [pages, stack] = useState<number[]>([]),
    [older, more] = useState(false),
    [loading, load] = useState(true);
  const [input, type] = useState(''),
    [reply, quote] = useState<Message | null>(null),
    [chosen, pick] = useState<Message | null>(null),
    [confirm, ask] = useState(false);
  const [problem, fail] = useState(''),
    [offline, lost] = useState(false),
    [busy, work] = useState(false),
    [down, showDown] = useState(false),
    [revision, refresh] = useState(0),
    [info, explain] = useState(false);
  const screen = useRef<HTMLElement>(null),
    log = useRef<HTMLDivElement>(null),
    box = useRef<HTMLTextAreaElement>(null);
  const pin = useRef(true),
    seen = useRef(0),
    nonce = useRef(''),
    reading = useRef(false);
  const cursor = pages.at(-1);
  const latest = messages.at(-1)?.id ?? 0;
  const current = messages.find((m) => m.id === chosen?.id);
  const mentions =
    !!reply?.bot || /(^|[^\p{L}\p{N}_@])@nyx(?![\p{L}\p{N}_])/iu.test(input);
  const update = () => refresh((n) => n + 1);

  useEffect(() => {
    let known = '';
    return watch(2700, async (signal) => {
      const params = new URLSearchParams({ known });
      if (cursor) params.set('before', String(cursor));
      if (since.current !== null && !thread && !cursor)
        params.set('since', String(since.current));
      if (thread?.day && thread.start) {
        params.set('day', thread.day);
        params.set('start', thread.start);
        if (thread.subject) params.set('subject', thread.subject);
        if (thread.title) params.set('title', thread.title);
      }
      try {
        const p = await api<Page>('room?' + params, undefined, signal);
        if (signal.aborted || !check(p, username)) return;
        broken('');
        if (p.highlights && !thread) {
          since.current ??= p.last;
          highlight(p.highlights);
        }
        lost(false);
        load(false);
        seen.current = Math.max(seen.current, p.last);
        if (p.messages) {
          known = p.version;
          hash(p.version);
          setPinned(p.pin ?? null);
          if (!thread && !cursor && loadedTop.current === null && p.unread)
            firstUnread.current =
              p.messages.find((m) => !m.mine && m.id > p.last)?.id ?? null;
          const top = p.messages.at(-1)?.id ?? 0;
          if (!cursor && !pin.current && !thread) setUnread(p.unread);
          arrival.current =
            !cursor && loadedTop.current !== null && top > loadedTop.current
              ? top
              : null;
          loadedTop.current = top;
          more(!!p.older);
          display(p.messages);
        }
      } catch (e) {
        if (signal.aborted) return;
        if (thread && e instanceof ApiError && e.status === 409) {
          broken(e.message);
          load(false);
          display([]);
          return;
        }
        lost(true);
      }
    });
  }, [username, cursor, revision, thread]);
  function jump() {
    setUnread(0);
    pin.current = true;
    showDown(false);
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }
  function position() {
    const el = log.current;
    if (!el) return;
    pin.current = el.scrollHeight - el.scrollTop - el.clientHeight < 35;
    showDown(!pin.current);
    if (pin.current) setUnread(0);
  }
  useLayoutEffect(() => {
    if (pin.current) jump();
  }, [messages, reply, input, problem, offline, board, card, pinned]);
  function expand() {
    const field = box.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = Math.min(122, field.scrollHeight) + 'px';
    if (pin.current) jump();
  }
  useLayoutEffect(() => {
    if (!board) expand();
  }, [input, board]);
  useEffect(() => {
    function mark() {
      if (
        document.hidden ||
        thread ||
        digest ||
        board ||
        firstMessage.current ||
        target.current ||
        cursor ||
        loading ||
        !pin.current ||
        latest <= seen.current ||
        reading.current ||
        offline
      )
        return;
      reading.current = true;
      void api<{ last: number }>('room/read', { username, id: latest })
        .then((r) => {
          seen.current = Math.max(seen.current, r.last);
        })
        .catch(() => {})
        .finally(() => {
          reading.current = false;
        });
    }
    mark();
    const t = setInterval(mark, 3000);
    document.addEventListener('visibilitychange', mark);
    return () => {
      clearInterval(t);
      document.removeEventListener('visibilitychange', mark);
    };
  }, [username, cursor, latest, down, offline, loading, board, thread, digest]);
  useEffect(() => {
    const view = window.visualViewport;
    if (!view) return;
    const resize = () => {
      if (view.scale !== 1 || !screen.current) return;
      screen.current.style.height = view.height + 'px';
      screen.current.style.top = view.offsetTop + 'px';
      expand();
      if (pin.current) jump();
    };
    resize();
    view.addEventListener('resize', resize);
    view.addEventListener('scroll', resize);
    return () => {
      view.removeEventListener('resize', resize);
      view.removeEventListener('scroll', resize);
    };
  }, []);
  function changePage(next: number[]) {
    loadedTop.current = null;
    arrival.current = null;
    firstUnread.current = null;
    setUnread(0);
    pin.current = true;
    showDown(false);
    load(true);
    display([]);
    more(false);
    stack(next);
  }
  function edit(value: string) {
    nonce.current = '';
    type(value);
    fail('');
  }
  function focus() {
    box.current?.focus({ preventScroll: true });
  }
  function switchThread(next: Card | null) {
    if (busy) return;
    if (input.trim() || file || card || options || announcement || preparing) {
      notify('Сначала отправь или убери черновик.');
      return;
    }
    nonce.current = '';
    quote(null);
    broken('');
    fail('');
    target.current = null;
    browse(null);
    scope(next);
    changePage([]);
  }
  async function prepareFile(f: File) {
    const stamp = ++draftFile.current;
    prepare(true);
    fail('');
    try {
      const data = await uploadFor(f);
      if (stamp === draftFile.current) {
        upload(data);
        nonce.current = '';
      }
    } catch (e) {
      if (stamp === draftFile.current) fail((e as Error).message);
    } finally {
      if (stamp === draftFile.current) prepare(false);
    }
  }
  async function send() {
    if (
      busy ||
      posting.current ||
      preparing ||
      scopeError ||
      (!input.trim() && (!file || options || announcement || card))
    )
      return;
    posting.current = true;
    work(true);
    fail('');
    try {
      nonce.current ||= crypto.randomUUID();
      await api('room', {
        username,
        nonce: nonce.current,
        text: input.trim() || file!.name,
        origin: thread
          ? {
              day: thread.day,
              start: thread.start,
              title: thread.title,
              subject: thread.subject,
            }
          : undefined,
        options,
        announcement,
        file,
        card: card
          ? { topic: card.topic, day: card.day, start: card.start }
          : thread && !reply
            ? { topic: 'lesson', day: thread.day, start: thread.start }
            : undefined,
        reply: reply?.id ?? null,
      });
      edit('');
      upload(null);
      announce(false);
      poll(null);
      enclose(null);
      quote(null);
      pin.current = true;
      if (cursor) changePage([]);
      else update();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      posting.current = false;
      work(false);
    }
  }
  async function retryMention(id: number) {
    if (busy) return;
    work(true);
    fail('');
    try {
      await api('room/retry', { username, id });
      if (cursor) changePage([]);
      else update();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  async function remove(m: Message) {
    pick(null);
    ask(false);
    try {
      await api('room/remove', { username, id: m.id });
      if (reply?.id === m.id) quote(null);
      update();
    } catch (e) {
      fail((e as Error).message);
    }
  }
  useLayoutEffect(() => {
    if (reply) focus();
  }, [reply]);
  function respond(m: Message) {
    if (busy) return;
    quote(m);
    nonce.current = '';
    pick(null);
    fail('');
    focus();
  }
  async function react(m: Message, emoji: string) {
    if (reaction !== null) return;
    pendingReaction(m.id);
    pick(null);
    const pressed = m.reactions?.some((r) => r.mine && r.emoji === emoji);
    try {
      await api('room/reaction', {
        username,
        id: m.id,
        emoji: pressed ? null : emoji,
      });
      update();
    } catch (e) {
      notify((e as Error).message);
    } finally {
      pendingReaction(null);
    }
  }
  function locate(id: number) {
    const row = log.current?.querySelector<HTMLElement>(
      '[data-msg="' + id + '"]',
    );
    if (!row) return false;
    row.scrollIntoView({ block: 'center' });
    position();
    if (staticMotion(row) || !row.animate) {
      row
        .querySelector<HTMLButtonElement>('.room-content')
        ?.focus({ preventScroll: true });
      return true;
    }
    row.animate(
      [
        { boxShadow: '0 0 0 2px var(--rose)' },
        { boxShadow: '0 0 0 2px transparent' },
      ],
      { duration: 1200 },
    );
    return true;
  }
  function visit(id: number) {
    if (locate(id)) return;
    if (cursor === id + 1) {
      notify('Сообщение удалено');
      return;
    }
    target.current = id;
    changePage([...pages, id + 1]);
  }
  useLayoutEffect(() => {
    if (!loading && firstMessage.current) {
      const id = firstMessage.current;
      firstMessage.current = undefined;
      visit(id);
      return;
    }
    if (!loading && target.current) {
      if (!locate(target.current)) notify('Исходное сообщение удалено');
      target.current = null;
    }
  }, [messages, loading]);
  function tag() {
    if (!mentions && input.length <= 1995) edit('@nyx ' + input);
    focus();
  }
  function attach(c: Card | null) {
    nonce.current = '';
    enclose(c);
    choose(null);
    browse(null);
    fail('');
    requestAnimationFrame(focus);
  }
  async function flip(
    kind: 'save' | 'solve' | 'pin',
    m: Message,
    active: boolean,
  ) {
    pick(null);
    try {
      await api('room/' + kind, { username, id: m.id, active });
      update();
      notify(
        kind === 'save'
          ? active
            ? 'В твоих закладках'
            : 'Закладка убрана'
          : kind === 'pin'
            ? active
              ? 'Закреплено для всех'
              : 'Сообщение откреплено'
            : active
              ? 'Вопрос решён'
              : 'Вопрос снова открыт',
      );
    } catch (e) {
      notify((e as Error).message);
    }
  }
  useEffect(() => {
    if (!board) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !document.querySelector('dialog[open]')) {
        event.preventDefault();
        browse(null);
      }
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [board]);
  const parent = board?.parent
    ? messages.find((m) => m.id === board.parent)
    : null;
  function saveTask(m: TaskSeed) {
    pick(null);
    if (!d) {
      notify('Нет доступа к задачам. Проверь подключение.');
      return;
    }
    plan(m);
  }
  return (
    <>
      <section ref={screen} class="room" aria-label="Общий чат">
        <header class="room-head">
          <button
            aria-label="Назад"
            onClick={() =>
              board && board.section !== initialView?.section
                ? browse(null)
                : thread && !initialCard
                  ? switchThread(null)
                  : back()
            }
          >
            <Icon name="caret-left" size={23} />
          </button>
          <button
            class="gr-about"
            aria-label="О чате"
            aria-haspopup="dialog"
            onClick={() => explain(true)}
          >
            <i aria-hidden="true">
              <Bubbles />
            </i>
            <span>
              <strong>{thread?.title || 'Общий чат'}</strong>
              <small>
                {offline
                  ? 'Нет связи · повторяем'
                  : messages.some((m) => m.waiting)
                    ? 'NYX печатает…'
                    : thread
                      ? 'Обсуждение пары'
                      : 'Все участники NYX'}
              </small>
            </span>
          </button>
          {!thread && (
            <>
              {' '}
              <button
                aria-label="Поиск по чату"
                aria-pressed={board?.section === 'all'}
                onClick={() =>
                  browse(board?.section === 'all' ? null : { section: 'all' })
                }
              >
                <SearchGlyph />
              </button>
              <button
                aria-label="Закладки"
                aria-pressed={board?.section === 'saved'}
                onClick={() =>
                  browse(
                    board?.section === 'saved' ? null : { section: 'saved' },
                  )
                }
              >
                <Icon name="book-bookmark" size={22} />
              </button>
            </>
          )}
          {thread && (
            <button
              aria-label="Открыть в журнале"
              onClick={() =>
                calendarDay(
                  thread.day!,
                  thread.start!,
                  thread.subject,
                  thread.title,
                )
              }
            >
              <Icon name="calendar" size={23} />
            </button>
          )}
        </header>
        {thread ? (
          <div class="gx-thread">
            <span>
              {thread.day?.split('-').reverse().join('.')} · {thread.start}
            </span>
            <button onClick={() => switchThread(null)}>
              Все сообщения
              <Icon name="caret-right" size={14} />
            </button>
          </div>
        ) : (
          <>
            {' '}
            <Tabs view={board} open={browse} />
            {!board && (
              <button class="gr-digest" onClick={() => showDigest(true)}>
                <Icon name="sparkle" size={17} />
                <span>Важное</span>
                <small>
                  {highlights.length
                    ? 'Из непрочитанного · ' + highlights.length
                    : 'Объявления, опросы, файлы'}
                </small>
                <Icon name="caret-right" size={14} />
              </button>
            )}
            {!board && pinned && (
              <button class="gr-pin" onClick={() => visit(pinned.id)}>
                <Icon name="flag" size={18} />
                <span>
                  <b>Закреплено</b>
                  {pinned.text}
                </span>
                <Icon name="caret-right" size={15} />
              </button>
            )}
          </>
        )}
        {board && (
          <Collection
            key={board.section + board.parent}
            view={board}
            user={username}
            refresh={version}
            hasTask={(id) => !!taskFor(id)}
            task={({ id, text, day, origin }) =>
              saveTask({ id, text, origin, card: { topic: 'assignment', day } })
            }
            calendar={calendarDay}
            solved={parent?.card?.solved}
            resolve={
              parent?.mine
                ? () => flip('solve', parent, !parent.card?.solved)
                : undefined
            }
            visit={(id) => {
              browse(null);
              requestAnimationFrame(() => visit(id));
            }}
            compose={(topic) => {
              if (topic === 'question') attach({ topic });
              else choose(topic);
            }}
            close={() => browse(null)}
            reply={() => {
              browse(null);
              if (!parent) {
                if (board.parent)
                  requestAnimationFrame(() => visit(board.parent!));
                return;
              }
              requestAnimationFrame(() => respond(parent));
            }}
          />
        )}
        <div
          class="room-log"
          hidden={!!board}
          ref={log}
          onScroll={position}
          role="log"
          aria-label="Сообщения"
          aria-live="polite"
        >
          {older && messages.length > 0 && (
            <button
              class="room-page"
              onClick={() => changePage([...pages, messages[0].id])}
            >
              Предыдущие сообщения
            </button>
          )}
          {scopeError ? (
            <div class="room-empty" role="alert">
              {scopeError}
            </div>
          ) : loading ? (
            <div class="room-empty">
              {offline ? 'Ждём подключения…' : 'Загружаем беседу…'}
            </div>
          ) : !messages.length ? (
            <div class="room-empty">
              <div class="room-art">
                <Bubbles />
                <i>✦</i>
              </div>
              <h2>
                {cursor
                  ? 'Сообщения удалены'
                  : thread
                    ? 'Пока нет обсуждения'
                    : 'Кто начнёт?'}
              </h2>
              {!cursor && (
                <p>
                  {thread
                    ? 'Напиши первое сообщение по этой паре. Его увидит вся группа.'
                    : 'Задай вопрос, поделись заданием или обсуди пару.'}
                  <br />
                  Позови <b>@nyx</b>, чтобы подключить ИИ к разговору.
                </p>
              )}
            </div>
          ) : (
            messages.map((m, i) => {
              const stamp = new Date(m.posted),
                day = calendar.format(stamp),
                prev = messages[i - 1];
              const newDay =
                !prev || calendar.format(new Date(prev.posted)) !== day;
              const start =
                newDay ||
                m.author !== prev.author ||
                m.bot !== prev.bot ||
                stamp.getTime() - Date.parse(prev.posted) > 300000;
              return (
                <div key={m.id}>
                  {newDay && (
                    <div class="room-date">
                      <span>{day}</span>
                    </div>
                  )}
                  {m.id === firstUnread.current && (
                    <div class="room-unread">Новые сообщения</div>
                  )}
                  <div
                    class={
                      'room-row' +
                      (start ? ' first' : '') +
                      (m.mine ? ' mine' : m.bot ? ' bot' : '')
                    }
                  >
                    {!m.mine &&
                      (start ? (
                        m.person ? (
                          <button
                            class="room-person"
                            aria-label={'Профиль @' + m.author}
                            onClick={() => view(m.person)}
                          >
                            <Avatar person={m.person} />
                          </button>
                        ) : (
                          <span class="room-face" aria-hidden="true">
                            ✦
                          </span>
                        )
                      ) : (
                        <span />
                      ))}
                    <div
                      class="room-msg"
                      data-msg={m.id}
                      data-arrival={m.id === arrival.current}
                      aria-busy={reaction === m.id}
                      onPointerDown={(e) => {
                        if (!e.isPrimary || e.button !== 0) return;
                        swipe.current = {
                          id: e.pointerId,
                          x: e.clientX,
                          y: e.clientY,
                          dx: 0,
                        };
                      }}
                      onPointerMove={(e) => {
                        const start = swipe.current;
                        if (!start || start.id !== e.pointerId) return;
                        const dx = start.x - e.clientX,
                          dy = Math.abs(start.y - e.clientY);
                        const el = e.currentTarget;
                        if (!start.dx) {
                          if (dy > 9 || dx < -9) {
                            swipe.current = null;
                            return;
                          }
                          if (dx < 10 || dx < dy * 1.35) return;
                          el.setPointerCapture(e.pointerId);
                          el.classList.add('swiping');
                        }
                        start.dx = Math.max(0, dx);
                        if (dx >= 54 && !el.classList.contains('ready'))
                          haptic();
                        el.classList.toggle('ready', dx >= 54);
                        if (staticMotion(el)) return;
                        el.style.transform =
                          'translateX(-' + Math.min(78, start.dx) + 'px)';
                      }}
                      onLostPointerCapture={(e) => {
                        if (e.target !== e.currentTarget) return;
                        e.currentTarget.classList.remove('ready', 'swiping');
                        e.currentTarget.style.transform = '';
                        swipe.current = null;
                      }}
                      onPointerCancel={(e) => {
                        e.currentTarget.classList.remove('ready', 'swiping');
                        e.currentTarget.style.transform = '';
                        swipe.current = null;
                      }}
                      onPointerUp={(e) => {
                        const start = swipe.current;
                        if (!start || start.id !== e.pointerId) return;
                        swipe.current = null;
                        if (start.dx >= 54) respond(m);
                        e.currentTarget.classList.remove('ready', 'swiping');
                        e.currentTarget.style.transform = '';
                      }}
                    >
                      {start &&
                        !m.mine &&
                        (m.person ? (
                          <button
                            class="room-author"
                            onClick={() => view(m.person)}
                          >
                            {name(m)}
                          </button>
                        ) : (
                          <strong>
                            NYX <em>ИИ</em>
                          </strong>
                        ))}
                      {m.card && (!thread || m.card.topic !== 'lesson') && (
                        <div
                          class="gr-post"
                          data-topic={m.card.topic}
                          data-solved={!!m.card.solved}
                        >
                          <Icon
                            name={
                              m.card.topic === 'lesson'
                                ? 'calendar-dots'
                                : m.card.topic === 'assignment'
                                  ? 'notepad'
                                  : m.card.solved
                                    ? 'check-circle'
                                    : 'users-three'
                            }
                            size={18}
                          />
                          <span>{describeCard(m.card)}</span>
                        </div>
                      )}
                      {m.reply && (
                        <button
                          class="room-quote"
                          aria-label={'Перейти к сообщению · ' + m.reply.author}
                          onClick={() => visit(m.reply!.id)}
                        >
                          <b>{m.reply.author}</b>
                          {m.reply.text}
                        </button>
                      )}
                      {m.announcement && (
                        <strong class="gx-announcement">
                          <Icon name="flag" size={16} />
                          Объявление
                        </strong>
                      )}
                      <button
                        class="room-content"
                        aria-haspopup="dialog"
                        onClick={() => {
                          pick(m);
                          ask(false);
                        }}
                        onContextMenu={(e) => {
                          e.preventDefault();
                          pick(m);
                          ask(false);
                        }}
                      >
                        <span class="room-text" dir="auto">
                          {m.text
                            .split(
                              /((?<![\p{L}\p{N}_@])@nyx(?![\p{L}\p{N}_]))/iu,
                            )
                            .map((part, k) =>
                              k % 2 ? <b key={k}>{part}</b> : part,
                            )}
                        </span>
                        <time dateTime={m.posted}>
                          {m.waiting ? 'NYX думает · ' : ''}
                          {m.saved && (
                            <Icon
                              name="book-bookmark"
                              size={15}
                              label="В закладках"
                            />
                          )}
                          {m.edited && 'изменено · '}
                          {clock.format(stamp)}
                          {m.mine && (
                            <Icon name="check" size={14} label="Отправлено" />
                          )}
                        </time>
                      </button>
                      {m.file && (
                        <Media
                          file={m.file}
                          id={m.id}
                          compact={m.text === m.file.name}
                          ready={() => {
                            if (pin.current) jump();
                          }}
                        />
                      )}
                      {m.poll && (
                        <Vote
                          user={username}
                          poll={m.poll}
                          id={m.id}
                          notify={notify}
                          update={update}
                        />
                      )}
                      {m.origin &&
                        !thread &&
                        m.card?.topic !== 'lesson' &&
                        (!prev?.origin ||
                          prev.origin.start !== m.origin.start ||
                          prev.origin.day !== m.origin.day ||
                          prev.origin.title !== m.origin.title ||
                          newDay) && (
                          <button
                            class="gx-open"
                            onClick={() =>
                              switchThread({ ...m.origin!, topic: 'lesson' })
                            }
                          >
                            <Icon name="users-three" size={16} />
                            {m.origin.title} · Обсуждение
                            <Icon name="caret-right" size={14} />
                          </button>
                        )}
                      {m.card && (!thread || m.card.topic !== 'lesson') && (
                        <div class="gr-actions">
                          {m.origin && m.card.topic === 'lesson' && (
                            <button
                              class="gx-open"
                              onClick={() =>
                                switchThread({ ...m.origin!, topic: 'lesson' })
                              }
                            >
                              <Icon name="users-three" size={16} />
                              Обсуждение
                            </button>
                          )}
                          {m.card.topic === 'question' ? (
                            <>
                              <button onClick={() => respond(m)}>
                                <Icon name="arrow-u-up-left" size={16} />
                                Ответить
                              </button>
                              <button
                                onClick={() =>
                                  browse({
                                    section: 'answers',
                                    parent: m.id,
                                    text: m.text,
                                  })
                                }
                              >
                                Ответы · {m.replies}
                              </button>
                            </>
                          ) : m.card.topic === 'assignment' ? (
                            <button onClick={() => saveTask(m)}>
                              <Icon
                                name={taskFor(m.id) ? 'check-circle' : 'plus'}
                                size={16}
                              />
                              {taskFor(m.id)
                                ? 'В моих задачах'
                                : 'В мои задачи'}
                            </button>
                          ) : (
                            <button
                              onClick={() =>
                                calendarDay(
                                  m.card!.day!,
                                  m.card!.start!,
                                  m.origin?.subject,
                                  m.card?.title,
                                )
                              }
                            >
                              <Icon name="calendar" size={16} />В журнал
                            </button>
                          )}
                        </div>
                      )}
                      {m.mine && m.failed && (
                        <button
                          class="room-retry"
                          disabled={busy || offline}
                          onClick={() => retryMention(m.id)}
                        >
                          <span>{m.failure || 'NYX не ответила'}</span>
                          <strong>Повторить</strong>
                        </button>
                      )}
                      {!!m.reactions?.length && (
                        <div class="room-votes">
                          {m.reactions.map((r) => (
                            <button
                              key={r.emoji}
                              disabled={reaction !== null}
                              aria-pressed={r.mine}
                              onClick={() => react(m, r.emoji)}
                            >
                              <span key={r.count}>
                                {r.emoji} {r.count}
                              </span>
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {cursor && (
            <button
              class="room-page"
              onClick={() => changePage(pages.slice(0, -1))}
            >
              Следующие сообщения
            </button>
          )}
        </div>
        <div class="room-foot" hidden={!!board}>
          {(cursor || down) && (
            <button
              class="room-down"
              onClick={() => (cursor ? changePage([]) : jump())}
            >
              {cursor ? 'К последним' : unread ? 'Новые · ' + unread : 'Вниз'}{' '}
              <Icon name="caret-down" size={15} />
            </button>
          )}
          {reply && (
            <div class="room-context" key={reply.id}>
              <Icon name="arrow-u-up-left" size={20} />
              <button
                type="button"
                class="room-quote"
                onClick={() => visit(reply.id)}
                aria-label={'К сообщению · ' + name(reply)}
              >
                <b>{name(reply)}</b>
                {reply.text}
              </button>
              <button
                disabled={busy}
                aria-label="Убрать цитату"
                onClick={() => {
                  nonce.current = '';
                  quote(null);
                }}
              >
                <Icon name="x" size={18} />
              </button>
            </div>
          )}
          {card && (
            <div class="gr-draft">
              <button disabled={busy} onClick={() => choose('choose')}>
                {describeCard(card)}
              </button>
              <button
                disabled={busy}
                aria-label="Убрать вложение"
                onClick={() => attach(null)}
              >
                <Icon name="x" size={16} />
              </button>
            </div>
          )}
          <input
            ref={picker}
            type="file"
            hidden
            accept="image/jpeg,image/png,image/webp,.pdf,.txt"
            onChange={(e) => {
              const f = e.currentTarget.files?.[0];
              e.currentTarget.value = '';
              if (f) void prepareFile(f);
            }}
          />
          {(file || options || announcement || preparing) && (
            <div class="gx-drafts">
              {preparing && <span role="status">Готовлю фото…</span>}
              {file && (
                <button
                  disabled={busy}
                  onClick={() => {
                    upload(null);
                    nonce.current = '';
                  }}
                  aria-label="Убрать файл"
                >
                  <span>{file.name} · Для всех</span>
                  <Icon name="x" size={16} />
                </button>
              )}
              {options && (
                <>
                  <button disabled={busy} onClick={() => configure(true)}>
                    Опрос · {options.length}
                  </button>
                  <button
                    disabled={busy}
                    aria-label="Убрать опрос"
                    onClick={() => {
                      poll(null);
                      nonce.current = '';
                    }}
                  >
                    <Icon name="x" size={16} />
                  </button>
                </>
              )}
              {announcement && (
                <button
                  disabled={busy}
                  onClick={() => {
                    announce(false);
                    nonce.current = '';
                  }}
                >
                  Объявление <Icon name="x" size={16} />
                </button>
              )}
            </div>
          )}
          {problem && <div role="alert">{problem}</div>}
          <form
            class="room-form"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <button
              type="button"
              class="gr-add"
              disabled={busy}
              aria-label="Прикрепить к сообщению"
              onClick={() => choose('choose')}
            >
              <Icon name="plus" size={23} />
            </button>
            {u.permissions.ai && (
              <button
                type="button"
                disabled={busy || (!mentions && input.length > 1995)}
                class="room-tag"
                aria-pressed={mentions}
                aria-label="Позвать NYX"
                onClick={tag}
              >
                @
              </button>
            )}
            <textarea
              ref={box}
              rows={1}
              readOnly={busy}
              maxLength={2000}
              aria-label="Сообщение в общий чат"
              placeholder={
                options
                  ? 'Вопрос опроса'
                  : file
                    ? 'Подпись к файлу'
                    : announcement
                      ? 'Текст объявления'
                      : reply
                        ? 'Твой ответ'
                        : card?.topic === 'question'
                          ? 'Твой вопрос'
                          : card?.topic === 'assignment'
                            ? 'Что сдаём?'
                            : 'Сообщение'
              }
              value={input}
              onInput={(e) => edit(e.currentTarget.value)}
              onKeyDown={(e) => {
                if (e.key === 'Escape' && reply && !busy && !e.isComposing) {
                  e.preventDefault();
                  nonce.current = '';
                  quote(null);
                } else if (
                  e.key === 'Enter' &&
                  !e.shiftKey &&
                  !e.isComposing &&
                  matchMedia('(pointer:fine)').matches
                ) {
                  e.preventDefault();
                  void send();
                }
              }}
            />
            <button
              class="room-send"
              aria-busy={busy}
              type="submit"
              aria-label="Отправить в общий чат"
              disabled={
                busy ||
                preparing ||
                !!scopeError ||
                (!input.trim() &&
                  (!file || !!options || announcement || !!card))
              }
            >
              {busy ? (
                <Icon name="hourglass" size={20} />
              ) : (
                <Icon name="arrow-right" size={22} />
              )}
            </button>
          </form>
          <small class="room-privacy">
            {input.length > 1800 ? input.length + ' / 2000 · ' : ''}
            {mentions
              ? 'NYX ответит всем с учётом беседы'
              : 'Общая переписка доступна участникам и ИИ'}
          </small>
        </div>
        {notice && (
          <div class="room-note" role="status">
            {notice}
          </div>
        )}
        {person && (
          <Sheet title="Профиль" close={() => view(null)}>
            <ProfileCard person={person} />
          </Sheet>
        )}
        {current && (
          <Sheet
            title={confirm ? 'Удалить для всех?' : 'Сообщение'}
            close={() => pick(null)}
          >
            <div class="room-menu">
              {!confirm && (
                <div class="room-emojis" aria-label="Реакции">
                  {emojis.map((emoji) => (
                    <button
                      key={emoji}
                      disabled={reaction !== null}
                      aria-pressed={
                        !!current.reactions?.some(
                          (r) => r.emoji === emoji && r.mine,
                        )
                      }
                      onClick={() => react(current, emoji)}
                    >
                      {emoji}
                    </button>
                  ))}
                </div>
              )}
              <span class="room-quote">
                <b>{name(current)}</b>
                {current.text}
              </span>
              {!confirm && (
                <>
                  <button onClick={() => respond(current)}>
                    <Icon name="arrow-u-up-left" />
                    Ответить
                  </button>
                  {current.mine && (
                    <button
                      onClick={() => {
                        revise(current);
                        pick(null);
                      }}
                    >
                      <Icon name="pencil-simple" />
                      Изменить сообщение
                    </button>
                  )}
                  <button onClick={() => flip('save', current, !current.saved)}>
                    <Icon name="book-bookmark" />
                    {current.saved ? 'Убрать из закладок' : 'В закладки'}
                  </button>
                  {current.origin && !thread && (
                    <button
                      onClick={() => {
                        pick(null);
                        switchThread({ ...current.origin!, topic: 'lesson' });
                      }}
                    >
                      <Icon name="users-three" />
                      Обсуждение пары
                    </button>
                  )}
                  <button onClick={() => saveTask(current)}>
                    <Icon name="check-square" />
                    {taskFor(current.id) ? 'Открыть задачу' : 'В мои задачи'}
                  </button>
                  {current.mine && current.card?.topic === 'question' && (
                    <button
                      onClick={() =>
                        flip('solve', current, !current.card?.solved)
                      }
                    >
                      <Icon name="check-circle" />
                      {current.card.solved
                        ? 'Открыть заново'
                        : 'Отметить решённым'}
                    </button>
                  )}
                  {u.role !== 'Member' && (
                    <button
                      onClick={() =>
                        flip('pin', current, pinned?.id !== current.id)
                      }
                    >
                      <Icon name="flag" />
                      {pinned?.id === current.id
                        ? 'Открепить'
                        : 'Закрепить для всех'}
                    </button>
                  )}
                  <button
                    onClick={async () => {
                      try {
                        await navigator.clipboard.writeText(current.text);
                        notify('Текст скопирован');
                      } catch {
                        notify('Нет доступа к буферу обмена');
                      }
                      pick(null);
                    }}
                  >
                    <Icon name="notepad" />
                    Скопировать текст
                  </button>
                  {current.person && (
                    <button
                      onClick={() => {
                        view(current.person);
                        pick(null);
                      }}
                    >
                      <Icon name="user" />
                      Профиль
                    </button>
                  )}
                </>
              )}
              {(current.mine || u.role !== 'Member') && (
                <button
                  class="room-delete"
                  onClick={() => (confirm ? void remove(current) : ask(true))}
                >
                  <Icon name="trash" />
                  {confirm ? 'Удалить для всех' : 'Удалить'}
                </button>
              )}
              {confirm && <button onClick={() => pick(null)}>Отмена</button>}
            </div>
          </Sheet>
        )}
        {info && (
          <Sheet title="Общий чат" close={() => explain(false)}>
            <div class="room-about">
              <p>
                Обсуждения занятий видны всей группе. В «Важном» собраны
                объявления, опросы, файлы и до восьми сообщений, которые ты
                пропустил.
              </p>
              <p>
                Вложения доступны всем участникам. При отправке фото NYX сжимает
                его и убирает метаданные. Кнопка «Изменить сообщение» меняет
                текст. После первого голоса редактирование вопроса недоступно,
                пока есть голоса.
              </p>
              <p>
                Кнопка «+» добавляет к сообщению вопрос, задание со сроком или
                пару. Для поиска используй лупу. Закладки и задачи видишь только
                ты.{' '}
              </p>
              <p>
                {' '}
                Ты пишешь как <b>{username}</b>. Вся история доступна всем
                пользователям NYX после входа, в том числе новым.
              </p>
              <p>
                Упомяни <b>@nyx</b> или ответь на реплику ИИ. Провайдеру ИИ
                передаётся контекст общего чата с именами участников,
                прикреплёнными парами и сроками заданий. Длинные беседы частично
                пересказываются. В вопросах о занятиях NYX сверяется с общим
                расписанием на неделю. Провайдер получает время, предметы,
                кабинеты и изменения расписания без имён преподавателей.
              </p>
              <p>
                Личный чат и журнал остаются закрытыми. Для разбора посещаемости
                или оценок в группе напиши только те цифры, которыми хочешь
                поделиться со всеми.
              </p>
              <p>
                Запрос расходует лимит того, кто позвал NYX. Проведи по
                сообщению влево, чтобы ответить. Нажми на цитату для перехода к
                оригиналу, на аватар для просмотра профиля или на текст для
                реакций и других действий. Удаление вопроса убирает связанный
                ответ NYX. Время московское.
              </p>
            </div>
          </Sheet>
        )}
      </section>
      {digest && (
        <Digest
          highlights={highlights}
          close={() => showDigest(false)}
          view={(v) => {
            showDigest(false);
            browse(v);
          }}
          jump={(id) => {
            showDigest(false);
            requestAnimationFrame(() => visit(id));
          }}
        />
      )}
      {making && (
        <MakePoll
          options={options}
          close={() => configure(false)}
          attach={(arr) => {
            poll(arr);
            nonce.current = '';
            configure(false);
            requestAnimationFrame(focus);
          }}
        />
      )}
      {editing && (
        <EditMessage
          user={username}
          post={editing}
          close={() => revise(null)}
          saved={() => {
            revise(null);
            update();
            notify('Изменения сохранены');
          }}
        />
      )}
      {mode && (
        <AddCard
          user={username}
          mode={mode}
          thread={!!thread}
          extra={
            <>
              <button
                onClick={() => {
                  choose(null);
                  picker.current?.click();
                }}
              >
                <i>
                  <Icon name="tray" />
                </i>
                <span>
                  Фото или файл<small>Фото, PDF или TXT · до 3 МБ</small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
              <button
                onClick={() => {
                  choose(null);
                  configure(true);
                }}
              >
                <i>
                  <Icon name="list-bullets" />
                </i>
                <span>
                  Опрос<small>От 2 до 6 вариантов ответа</small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
              {u.role !== 'Member' && (
                <button
                  onClick={() => {
                    choose(null);
                    announce(!announcement);
                    nonce.current = '';
                    requestAnimationFrame(focus);
                  }}
                >
                  <i>
                    <Icon name="flag" />
                  </i>
                  <span>
                    {announcement ? 'Убрать объявление' : 'Объявление'}
                    <small>Выделить новость для всей группы</small>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              )}
            </>
          }
          initial={d?.date}
          attach={attach}
          close={() => choose(null)}
        />
      )}
      {task && d && (
        <Editor
          desk={d}
          kind="task"
          entry={taskFor(task.id)}
          fixedId={'room-' + task.id}
          initial={{
            title: task.text.replace(/\s+/g, ' ').slice(0, 180),
            subject:
              task.origin?.subject ||
              (task.origin?.title
                ? Object.values(d.subjects).find(
                    (s) => s.short === task.origin?.title,
                  )?.id
                : undefined) ||
              '',
            lesson: task.origin?.subject
              ? task.origin.day + '.' + task.origin.start
              : '',
            due:
              task.card?.topic === 'assignment'
                ? task.card.day || d.today
                : d.today,
          }}
          closed={() => plan(null)}
          saved={async () => {
            await reload();
            notify('Задача сохранена');
          }}
        />
      )}
    </>
  );
}
