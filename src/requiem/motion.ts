import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { addDays } from '../core/time';
import { haptic } from '../ui/haptics';

import { staticMotion, useSwipe } from '../ui/swipe';
export { staticMotion };

const sources =
  '.pw-status,.pw-summary,.pw-row .nt-main,.wk-more,.wk-current,.wk-actions button,.wk-grading button,.wk-memo button,.gr-digest,.goals-trigger,.goals-sim,.goal-open,.now-action,.settings-links button,.nt-action,.dir-card,.ny-change-shift,.pf-edit,.ny-placement,.room-content,.room-person,.ny-lesson,.lh-actions button,.lh-items button,.lh-add,.lh-teacher,.ny-quick button,.bk-item,.ach-item,.ol-winner,.sp-entry,.nn-hero button,.nt-tile,.sf-group button,.now-more,.sp-diary,.sp-jumps button,.cal-score,.ny-pulse,.dir-person';
let tapped: HTMLElement | null = null;

// Listen for motion only during a press. Measure once, coalesce pointer
// events and let the rim fade in place after the pointer is released.
function reflection(host: HTMLElement, event: PointerEvent, done: () => void) {
  const box = host.getBoundingClientRect();
  const lens = host.classList.contains('rq-sheet')
    ? host.querySelector<HTMLElement>(':scope > header > .ny-glass i')
    : null;
  let x = event.clientX - box.left;
  let previous = -Infinity;
  let frame = 0;
  function paint() {
    frame = 0;
    const pixel = Math.round(x);
    if (Math.abs(pixel - previous) < 2) return;
    previous = pixel;
    if (lens) lens.style.transform = 'translate3d(' + pixel + 'px,0,0)';
    else host.style.setProperty('--glint-x', pixel + 'px');
  }
  function move(e: PointerEvent) {
    if (e.pointerId !== event.pointerId) return;
    if (e.pointerType === 'touch' && Math.abs(e.clientY - event.clientY) > 14)
      return stop(e);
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
    document.removeEventListener('visibilitychange', blur);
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
  document.addEventListener('visibilitychange', blur);
  return blur;
}

// Keep a pointer trigger for just this dispatch on browsers that don't focus tapped buttons.
export function useFeedback() {
  useEffect(() => {
    let glow: Animation | undefined;
    let release: (() => void) | undefined;
    const solid = matchMedia(
      '(prefers-reduced-transparency: reduce), (update: slow)',
    );
    function press(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element))
        return;
      release?.();
      if (solid.matches || document.hidden) return;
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
          '.rq-dock button,.lh-tabs button[aria-pressed=false],.lh-next,.ny-week button,.room-emojis button,.room-votes button,.ny-weekdays button,.ns-next button,.dir-card,.dir-person,.na-period button,.room-send,.nt-tile,.nt-edit,.nt-person,.nt-awards,.nt-tabs button,.dir-switch button,.ny-up,.nx-shortcuts button,.nx-dates button,.ns-avatar,.ny-subhead .live-capsule,.nx-block summary',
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

function destination(
  el: HTMLDialogElement,
  source: HTMLElement | null,
  pull = 0,
) {
  if (
    !source?.isConnected ||
    el.contains(source) ||
    source.closest('dialog:not([open])')
  )
    return;
  const from = source.getBoundingClientRect();
  if (
    !from.width ||
    !from.height ||
    from.bottom <= 0 ||
    from.top >= innerHeight ||
    from.left >= innerWidth ||
    from.right <= 0
  )
    return;
  const to = el.getBoundingClientRect();
  if (!to.width || !to.height) return;
  const x = from.left + from.width / 2 - to.left - to.width / 2;
  const y = from.top + from.height / 2 - to.top + pull - to.height / 2;
  return (
    'translate3d(' +
    x +
    'px,' +
    y +
    'px,0) scale(' +
    Math.min(1, Math.max(0.14, from.width / to.width)) +
    ',' +
    Math.min(1, Math.max(0.07, from.height / to.height)) +
    ')'
  );
}

export function revealSheet(el: HTMLDialogElement, trigger: Element | null) {
  const source =
    tapped ||
    (trigger instanceof HTMLElement && trigger.matches(sources)
      ? trigger
      : null);
  tapped = null;
  if (!source || !el.animate || staticMotion(el)) return null;
  el.dataset.expand = 'true';
  const start = destination(el, source);
  if (!start) {
    delete el.dataset.expand;
    return null;
  }
  el.animate(
    [
      {
        opacity: 0.08,
        transform: start,
        easing: 'cubic-bezier(.16,.76,.25,1)',
      },
      {
        opacity: 1,
        transform: 'scale(1.012)',
        offset: 0.74,
        easing: 'ease-out',
      },
      { opacity: 1, transform: 'none' },
    ],
    { duration: 315 },
  );
  return source;
}

// Resolve the live bounds again on return: a tab, keyboard or rotation may
// have changed both rectangles. Never read geometry in an animation loop.
export function foldSheet(
  el: HTMLDialogElement,
  source: HTMLElement | null,
  done: () => void,
) {
  const style = getComputedStyle(el);
  const transform = style.transform,
    opacity = style.opacity;
  const pull = Math.max(0, parseFloat(style.getPropertyValue('--pull')) || 0);
  el.dataset.closing = 'true';
  for (const effect of el.getAnimations()) {
    if (!(effect.effect as KeyframeEffect | null)?.pseudoElement)
      effect.cancel();
  }
  const end = destination(el, source, pull);
  const side = matchMedia('(min-width:960px)').matches;
  const exit = el.animate(
    [
      { transform, opacity },
      {
        transform:
          end ??
          (side ? 'translateX(42px)' : 'translateY(' + (pull + 66) + 'px)'),
        opacity: 0,
      },
    ],
    {
      duration: end ? 225 : 148,
      easing: end ? 'cubic-bezier(.36,.03,.38,1)' : 'ease-in',
      fill: 'forwards',
    },
  );
  exit.onfinish = () => {
    if (el.open) done();
  };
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
