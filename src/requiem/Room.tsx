import { haptic } from '../ui/haptics';
import { staticMotion } from './motion';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, type Identity } from './client';
import { Sheet } from './Sheet';
import { Avatar, ProfileCard, type Person } from './Profile';
import './room.css';

type Quote = { author: string; text: string };
type Message = Quote & {
  id: number;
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
type Status = { username: string; unread: number; last: number };
type Page = Status & { version: string; messages?: Message[]; older?: boolean };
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

export function Room({ u, back }: { u: Identity; back: () => void }) {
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
      try {
        const p = await api<Page>('room?' + params, undefined, signal);
        if (signal.aborted || !check(p, username)) return;
        lost(false);
        load(false);
        seen.current = Math.max(seen.current, p.last);
        if (p.messages) {
          known = p.version;
          if (!cursor && loadedTop.current === null && p.unread)
            firstUnread.current =
              p.messages.find((m) => !m.mine && m.id > p.last)?.id ?? null;
          const top = p.messages.at(-1)?.id ?? 0;
          if (!cursor && !pin.current) setUnread(p.unread);
          arrival.current =
            !cursor && loadedTop.current !== null && top > loadedTop.current
              ? top
              : null;
          loadedTop.current = top;
          more(!!p.older);
          display(p.messages);
        }
      } catch {
        if (!signal.aborted) lost(true);
      }
    });
  }, [username, cursor, revision]);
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
  }, [messages, reply, input, problem, offline]);
  function expand() {
    const field = box.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = Math.min(122, field.scrollHeight) + 'px';
    if (pin.current) jump();
  }
  useLayoutEffect(expand, [input]);
  useEffect(() => {
    function mark() {
      if (
        document.hidden ||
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
  }, [username, cursor, latest, down, offline, loading]);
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
  async function send() {
    if (!input.trim() || busy || posting.current) return;
    posting.current = true;
    work(true);
    fail('');
    try {
      nonce.current ||= crypto.randomUUID();
      await api('room', {
        username,
        nonce: nonce.current,
        text: input.trim(),
        reply: reply?.id ?? null,
      });
      edit('');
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
    target.current = id;
    changePage([...pages, id + 1]);
  }
  useLayoutEffect(() => {
    if (!loading && target.current) {
      if (!locate(target.current)) notify('Исходное сообщение удалено');
      target.current = null;
    }
  }, [messages, loading]);
  function tag() {
    if (!mentions && input.length <= 1995) edit('@nyx ' + input);
    focus();
  }
  return (
    <section ref={screen} class="room" aria-label="Общий чат">
      <header class="room-head">
        <span class="ny-light" aria-hidden="true" />
        <svg
          class="room-night"
          aria-hidden="true"
          viewBox="0 0 400 72"
          preserveAspectRatio="xMidYMid slice"
        >
          <g stroke="#ffb5ce" fill="none" stroke-width=".58" opacity=".34">
            <path d="M-20 62 47 49 90 14 112 27 139 5M240 -7 303 21 326 10 362 50 402 54" />
            <path
              d="M-6 69Q33 78 102 37T202 -12M198 94Q345 60 401 4"
              opacity=".6"
            />
          </g>
          <g fill="#ffd7d9">
            {[
              [47, 49],
              [90, 14],
              [112, 27],
              [139, 5],
              [303, 21],
              [326, 10],
              [362, 50],
            ].map(([x, y]) => (
              <circle cx={x} cy={y} r="1.18" />
            ))}
          </g>
        </svg>
        <button aria-label="Назад" onClick={back}>
          <Icon name="caret-left" size={23} />
        </button>
        <div>
          <h1>Общий чат</h1>
          <small>
            {offline
              ? 'Нет связи · повторяем'
              : messages.some((m) => m.waiting)
                ? 'NYX печатает…'
                : 'Все пользователи NYX'}
          </small>
        </div>
        <button aria-label="О чате" onClick={() => explain(true)}>
          <Icon name="info" size={23} />
        </button>
      </header>
      <div
        class="room-log"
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
        {loading ? (
          <div class="room-empty">
            {offline ? 'Ждём подключения…' : 'Загружаем беседу…'}
          </div>
        ) : !messages.length ? (
          <div class="room-empty">
            <div class="room-art">
              <Bubbles />
              <i>✦</i>
            </div>
            <h2>{cursor ? 'Сообщения удалены' : 'Кто начнёт?'}</h2>
            {!cursor && (
              <p>
                Здесь можно писать всей группе.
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
                      if (dx >= 54 && !el.classList.contains('ready')) haptic();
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
                          .split(/((?<![\p{L}\p{N}_@])@nyx(?![\p{L}\p{N}_]))/iu)
                          .map((part, k) =>
                            k % 2 ? <b key={k}>{part}</b> : part,
                          )}
                      </span>
                      <time dateTime={m.posted}>
                        {m.waiting ? 'NYX думает · ' : ''}
                        {clock.format(stamp)}
                        {m.mine && (
                          <Icon name="check" size={14} label="Отправлено" />
                        )}
                      </time>
                    </button>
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
      <div class="room-foot">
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
        {problem && <div role="alert">{problem}</div>}
        <form
          class="room-form"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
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
            placeholder={reply ? 'Твой ответ' : 'Сообщение'}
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
            disabled={busy || !input.trim()}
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
              Ты пишешь как <b>{username}</b>. Вся история доступна всем
              пользователям NYX после входа, в том числе новым.
            </p>
            <p>
              Упомяни <b>@nyx</b> или ответь на реплику ИИ. Провайдеру ИИ
              передаётся контекст общего чата с именами участников. Длинные
              беседы частично пересказываются. В вопросах о занятиях NYX
              сверяется с общим расписанием на неделю. Провайдер получает время,
              предметы, кабинеты и изменения расписания без имён преподавателей.
            </p>
            <p>
              Личный чат и журнал остаются закрытыми. Для разбора посещаемости
              или оценок в группе напиши только те цифры, которыми хочешь
              поделиться со всеми.
            </p>
            <p>
              Запрос расходует лимит того, кто позвал NYX. Проведи по сообщению
              влево, чтобы ответить. Нажми на цитату для перехода к оригиналу,
              на аватар для просмотра профиля или на текст для реакций и других
              действий. Удаление вопроса убирает связанный ответ NYX. Время
              московское.
            </p>
          </div>
        </Sheet>
      )}
    </section>
  );
}
