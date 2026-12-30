import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api } from './client';
import type { Result } from './Group';
import { excerpt } from './find';

type Results = { username: string; items: Result[]; more: boolean };
const stamp = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Moscow',
});

// The parent keys this component by account and query. Never show a stale
// response or keep typed text in a URL, a route snapshot or local storage.
export function RoomResults({
  user,
  term,
  full,
  expand,
  open,
}: {
  user: string;
  term: string;
  full: boolean;
  expand: () => void;
  open: (id: number) => void;
}) {
  const [results, set] = useState<Results>();
  const [cursor, page] = useState<number>();
  const [error, fail] = useState(false);
  const [busy, load] = useState(true);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const signal = controller.signal;
    load(true);
    fail(false);
    const timer = window.setTimeout(
      async () => {
        try {
          const data = await api<Results>(
            'room/find',
            { username: user, section: 'all', text: term, before: cursor },
            signal,
          );
          if (signal.aborted) return;
          if (data.username !== user) {
            window.dispatchEvent(new Event('session-ended'));
            return;
          }
          set((prev) =>
            cursor && prev
              ? { ...data, items: [...prev.items, ...data.items] }
              : data,
          );
        } catch {
          if (!signal.aborted) fail(true);
        } finally {
          if (!signal.aborted) load(false);
        }
      },
      cursor || attempt ? 0 : 280,
    );
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [user, term, cursor, attempt]);
  const items = results?.items || [];
  const more = !!results?.more || (!full && items.length > 3);
  return (
    <section class="sf-group sf-room">
      <h3>Общий чат</h3>
      {(full ? items : items.slice(0, 3)).map((m) => (
        <button key={m.id} onClick={() => open(m.id)}>
          <Icon
            name={
              m.topic === 'assignment'
                ? 'check-square'
                : m.topic === 'lesson'
                  ? 'calendar-dots'
                  : 'users-three'
            }
            size={20}
          />
          <span>
            <small>
              {m.author} · {stamp.format(new Date(m.posted))}
            </small>
            <strong>
              {excerpt(m.text || m.file?.name || m.title || 'Сообщение', term)}
            </strong>
            {m.file && m.text && <small>{m.file.name}</small>}
          </span>
          <Icon name="caret-right" size={16} />
        </button>
      ))}
      {busy ? (
        <p role="status">Ищу в чате…</p>
      ) : error ? (
        <button class="sf-more" onClick={() => retry((x) => x + 1)}>
          Чат недоступен · Повторить
        </button>
      ) : !items.length ? (
        <p role="status">В чате совпадений нет</p>
      ) : (
        more && (
          <button
            class="sf-more"
            onClick={() => (full ? page(items.at(-1)?.id) : expand())}
          >
            {full ? 'Ещё сообщения' : 'Все сообщения по запросу'}
            <Icon name="caret-right" size={15} />
          </button>
        )
      )}
    </section>
  );
}
