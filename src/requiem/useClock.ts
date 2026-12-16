import { useEffect, useState } from 'preact/hooks';
import { moscowClock, type Clock } from '../core/time';

// One wall-clock tick for the visible cabinet. Minute subscribers skip seconds.
const listeners = new Set<(clock: Clock) => void>();
let timer: number | undefined;
function tick() {
  window.clearTimeout(timer);
  if (document.hidden || !listeners.size) return;
  const now = moscowClock();
  listeners.forEach((notify) => notify(now));
  timer = window.setTimeout(tick, 1000 - Date.now() % 1000);
}

export function useClock(seconds = false) {
  const [clock, set] = useState(moscowClock);
  useEffect(() => {
    const notify = (now: Clock) => set((last) =>
      last.date === now.date && last.minutes === now.minutes &&
      (!seconds || last.seconds === now.seconds) ? last : now,
    );
    listeners.add(notify);
    if (listeners.size === 1) {
      document.addEventListener('visibilitychange', tick);
      window.addEventListener('pageshow', tick);
      tick();
    } else notify(moscowClock());
    return () => {
      listeners.delete(notify);
      if (!listeners.size) {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', tick);
        window.removeEventListener('pageshow', tick);
      }
    };
  }, [seconds]);
  return clock;
}
