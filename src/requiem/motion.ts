import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { addDays } from '../core/time';
import { haptic } from '../ui/haptics';

import { staticMotion, useSwipe } from '../ui/swipe';
export { staticMotion };

const sources =
  '.pw-status,.pw-summary,.pw-related button,.pw-grades button,.pw-actions button,.gr-digest,.goals-trigger,.goals-sim,.goal-open,.now-action,.settings-links button,.nt-action,.dir-card,.ny-change-shift,.pf-edit,.ny-placement,.room-content,.room-person,.ny-lesson,.nt-tile,.sf-group button,.now-more,.sp-diary,.sp-jumps button,.cal-score,.ny-pulse,.dir-person';
let tapped: HTMLElement | null = null;

// Listen for motion only during a press. Measure once, coalesce pointer
// events and let the rim fade in place after the pointer is released.
function reflection(host: HTMLElement, event: PointerEvent, done: () => void) {
  const box = host.getBoundingClientRect();
  let x = event.clientX - box.left;
  let frame = 0;
  function paint() {
    frame = 0;
    host.style.setProperty('--glint-x', Math.round(x) + 'px');
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== event.pointerId) return;
    x = e.clientX - box.left;
    if (!frame) frame = requestAnimationFrame(paint);
  }
  function stop(e?: PointerEvent) {
    if (e && e.pointerId !== event.pointerId) return;
    cancelAnimationFrame(frame);
    host.removeAttribute('data-lit');
    window.removeEventListener('pointermove', move, true);
    window.removeEventListener('pointerup', stop, true);
    window.removeEventListener('pointercancel', stop, true);
    window.removeEventListener('blur', blur);
    done();
  }
  function blur() {
    stop();
  }
  paint();
  host.dataset.lit = '';
  window.addEventListener('pointermove', move, {
    capture: true,
    passive: true,
  });
  window.addEventListener('pointerup', stop, true);
  window.addEventListener('pointercancel', stop, true);
  window.addEventListener('blur', blur);
  return blur;
}

// Keep a pointer trigger for just this dispatch on browsers that don't focus tapped buttons.
export function useFeedback() {
  useEffect(() => {
    let glow: Animation | undefined;
    let release: (() => void) | undefined;
    function press(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element))
        return;
      release?.();
      const pane = e.target.closest<HTMLElement>(
        '.rq-dock,.rq-sheet,.date-panel,.nt-tile,.ny-week,.date-trigger,.nt-hero',
      );
      if (pane && !staticMotion(pane))
        release = reflection(pane, e, () => {
          release = undefined;
        });
      const host = e.target.closest<HTMLElement>(
        '.rq-cover,.pf-card,.dir-hero,.room-head,.ns-collection,.nt-hero,.nt-tile',
      );
      const light = host?.querySelector<HTMLElement>('.ny-light');
      if (!host || !light?.animate || staticMotion(host)) return;
      const rect = host.getBoundingClientRect();
      const dx = e.clientX - rect.left,
        dy = e.clientY - rect.top;
      glow?.cancel();
      const point = 'translate3d(' + dx + 'px,' + dy + 'px,0) ';
      glow = light.animate(
        [
          { transform: point + 'scale(.17)', opacity: 0 },
          { transform: point + 'scale(.72)', opacity: 0.82, offset: 0.29 },
          { transform: point + 'scale(1.3)', opacity: 0 },
        ],
        { duration: 680, easing: 'ease-out' },
      );
    }
    function click(e: MouseEvent) {
      if (!(e.target instanceof Element)) return;
      const target = e.target.closest<HTMLElement>(sources);
      if (target) {
        tapped = target;
        requestAnimationFrame(() => {
          if (tapped === target) tapped = null;
        });
      }
      if (
        e.isTrusted &&
        e.detail &&
        e.target.closest(
          '.rq-dock button,.ny-week button,.room-emojis button,.room-votes button,.ny-weekdays button,.ns-next button,.dir-card,.dir-person,.na-period button,.room-send,.nt-tile,.nt-edit,.nt-person,.nt-awards,.nt-tabs button,.dir-switch button,.ny-up,.nx-shortcuts button,.nx-dates button,.ns-avatar,.ny-subhead .live-capsule,.nx-block summary',
        )
      )
        haptic();
    }
    document.addEventListener('pointerdown', press, {
      passive: true,
      capture: true,
    });
    document.addEventListener('click', click, true);
    return () => {
      release?.();
      glow?.cancel();
      tapped = null;
      document.removeEventListener('pointerdown', press, true);
      document.removeEventListener('click', click, true);
    };
  }, []);
}

export function revealSheet(el: HTMLDialogElement, trigger: Element | null) {
  const source =
    tapped ||
    (trigger instanceof HTMLElement && trigger.matches(sources)
      ? trigger
      : null);
  tapped = null;
  if (
    !source?.isConnected ||
    !el.animate ||
    staticMotion(el) ||
    el.contains(source)
  )
    return;
  const from = source.getBoundingClientRect();
  if (!from.width || from.bottom <= 0 || from.top >= innerHeight) return;
  // Animate once on the compositor. Never write layout or reflow text on each frame.
  el.dataset.expand = 'true';
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top - to.height / 2;
  const scale = Math.min(1, Math.max(0.22, from.width / to.width));
  const start =
    'translate3d(' +
    x +
    'px,' +
    y +
    'px,0) scale(' +
    scale +
    ',' +
    Math.max(0.1, Math.min(1, from.height / to.height)) +
    ')';
  el.animate(
    [
      { opacity: 0.12, transform: start },
      { opacity: 1, offset: 0.74, transform:'translate3d(0,0,0) scale(1.012)' },
      { opacity: 1, transform: 'translate3d(0,0,0)' },
    ],
    { duration: 315, easing: 'cubic-bezier(.21,.76,.28,1)' },
  );
}

export function useDateSwipe(
  date: string,
  select: (day: string) => void,
  days: number,
  rendered = date,
) {
  const old = useRef(rendered);
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const dir = old.current < rendered ? 1 : -1;
    const el = root.current;
    if (el && old.current !== rendered && !staticMotion(el)) {
      const target =
        days === 1 ? el.querySelector<HTMLElement>('.ny-end,.ny-live') : null;
      target?.animate?.(
        [
          { opacity: 0.35, translate: dir * 20 + 'px 0' },
          { opacity: 1, translate: '0px 0' },
        ],
        { duration: 230, easing: 'ease-out' },
      );
    }
    old.current = rendered;
  }, [rendered]);
  const swipe = useSwipe((step) => select(addDays(date, step * days)));
  return { ref: root, ...swipe };
}
