import { useEffect, useState } from 'preact/hooks';
import { moscowClock, type Clock } from '../core/time';

// One timer for the page. A static calendar needs no per-second wakeups.
const listeners = new Map<(clock: Clock) => void, boolean>();
let timer: number | undefined,
  secondsCount = 0,
  minute = '';
export function nextTick(ms: number, seconds: boolean) {
  const size = seconds ? 1000 : 60000;
  return size - (ms % size);
}
function schedule() {
  window.clearTimeout(timer);
  if (!document.hidden && listeners.size)
    timer = window.setTimeout(tick, nextTick(Date.now(), secondsCount > 0));
}
function tick() {
  if (!document.hidden && listeners.size) {
    const now = moscowClock();
    const key = now.date + '-' + now.minutes;
    for (const [notify, fast] of listeners)
      if (fast || key !== minute) notify(now);
    minute = key;
  }
  schedule();
}
export function refreshClock() {
  minute = '';
  tick();
}

export function useClock(seconds = false) {
  const [clock, set] = useState(moscowClock);
  useEffect(() => {
    const notify = (now: Clock) =>
      set((last) =>
        last.date === now.date &&
        last.minutes === now.minutes &&
        (!seconds || last.seconds === now.seconds)
          ? last
          : now,
      );
    listeners.set(notify, seconds);
    if (seconds) secondsCount++;
    if (listeners.size === 1) {
      minute = '';
      document.addEventListener('visibilitychange', tick);
      window.addEventListener('pageshow', tick);
      tick();
    } else {
      notify(moscowClock());
      if (seconds && secondsCount === 1) schedule();
    }
    return () => {
      listeners.delete(notify);
      if (seconds) secondsCount--;
      if (!listeners.size) {
        window.clearTimeout(timer);
        document.removeEventListener('visibilitychange', tick);
        window.removeEventListener('pageshow', tick);
      } else if (seconds && !secondsCount) schedule();
    };
  }, [seconds]);
  return clock;
}
