import { useEffect, useState } from 'preact/hooks';
import { api } from './client';
import './room.css';

export type Status = { username: string; unread: number; last: number };
export function check(data: Status, user: string) {
  if (data.username === user) return true;
  window.dispatchEvent(new Event('session-ended'));
  return false;
}
export function watch(
  ms: number,
  read: (signal: AbortSignal) => Promise<void>,
) {
  const controller = new AbortController();
  let busy = false;
  let timer: number | undefined;
  async function tick() {
    clearTimeout(timer);
    if (
      document.hidden ||
      !navigator.onLine ||
      busy ||
      controller.signal.aborted
    )
      return;
    busy = true;
    try {
      await read(controller.signal);
    } finally {
      busy = false;
      if (!controller.signal.aborted && !document.hidden && navigator.onLine)
        timer = window.setTimeout(tick, ms);
    }
  }
  void tick();
  document.addEventListener('visibilitychange', tick);
  window.addEventListener('online', tick);
  window.addEventListener('offline', tick);
  return () => {
    controller.abort();
    clearTimeout(timer);
    document.removeEventListener('visibilitychange', tick);
    window.removeEventListener('online', tick);
    window.removeEventListener('offline', tick);
  };
}
export function Bubbles() {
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
