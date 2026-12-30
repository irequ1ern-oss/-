import { useEffect, useLayoutEffect, useRef } from 'preact/hooks';
import { addDays } from '../core/time';
import { haptic } from '../ui/haptics';

export function staticMotion(el: Element) {
  return (
    !!el.closest('.still, .quiet-motion, .nx-preview-still') ||
    matchMedia('(prefers-reduced-motion: reduce), (update: slow)').matches
  );
}

const sources =
  '.pw-status,.pw-summary,.pw-related button,.pw-grades button,.pw-actions button,.gr-digest,.goals-trigger,.goals-sim,.goal-open,.now-action,.settings-links button,.nt-action,.dir-card,.ny-change-shift,.pf-edit,.ny-placement,.room-content,.room-person,.ny-lesson,.cal-score,.ny-pulse,.dir-person';
let tapped: HTMLElement | null = null;

// Keep a pointer trigger for just this dispatch on browsers that don't focus tapped buttons.
export function useFeedback() {
  useEffect(() => {
    let glow: Animation | undefined;
    function press(e: PointerEvent) {
      if (!e.isPrimary || e.button !== 0 || !(e.target instanceof Element))
        return;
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
      { opacity: 1, offset: 0.66 },
      { opacity: 1, transform: 'translate3d(0,0,0)' },
    ],
    { duration: 285, easing: 'cubic-bezier(.2,.8,.21,1)' },
  );
}

export function useDateSwipe(
  date: string,
  select: (day: string) => void,
  days: number,
  rendered = date,
) {
  const drag = useRef<{
    id: number;
    x: number;
    y: number;
    at: number;
    active: boolean;
    motion: boolean;
    frame?: number;
    offset?: number;
  } | null>(null);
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
  useLayoutEffect(
    () => () => {
      if (drag.current?.frame !== undefined)
        cancelAnimationFrame(drag.current.frame);
    },
    [],
  );
  function reset() {
    if (drag.current?.frame !== undefined)
      cancelAnimationFrame(drag.current.frame);
    drag.current = null;
    const el = root.current;
    if (el) {
      el.removeAttribute('data-moving');
      el.style.removeProperty('--offset');
    }
  }
  return {
    ref: root,
    onPointerDown(e: PointerEvent) {
      if (!e.isPrimary) {
        reset();
        return;
      }
      if (
        e.button !== 0 ||
        e.clientX < 20 ||
        e.clientX > innerWidth - 20 ||
        !(e.target instanceof Element) ||
        e.target.closest('dialog,input,textarea,select')
      )
        return;
      drag.current = {
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
        at: e.timeStamp,
        active: false,
        motion: !staticMotion(e.target),
      };
    },
    onPointerMove(e: PointerEvent) {
      const g = drag.current,
        el = root.current;
      if (!g || !el || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x,
        dy = Math.abs(e.clientY - g.y);
      if (!g.active) {
        if (dy > 9 && dy >= Math.abs(dx) * 0.8) return reset();
        if (Math.abs(dx) < 11 || Math.abs(dx) < dy * 1.5) return;
        el.setPointerCapture(e.pointerId);
        g.active = true;
      }
      if (g.motion) {
        g.offset = Math.sign(dx) * Math.min(60, Math.abs(dx) * 0.39);
        if (g.frame === undefined)
          g.frame = requestAnimationFrame(() => {
            g.frame = undefined;
            if (drag.current !== g) return;
            if (!el.hasAttribute('data-moving')) el.dataset.moving = 'true';
            el.style.setProperty('--offset', g.offset + 'px');
          });
      }
    },
    onPointerUp(e: PointerEvent) {
      const g = drag.current;
      if (!g || e.pointerId !== g.id) return;
      const dx = e.clientX - g.x,
        dy = Math.abs(e.clientY - g.y);
      const velocity = Math.abs(dx) / Math.max(1, e.timeStamp - g.at);
      reset();
      if (
        g.active &&
        Math.abs(dx) > dy * 1.4 &&
        (Math.abs(dx) > 53 || (Math.abs(dx) > 32 && velocity > 0.44))
      ) {
        haptic();
        select(addDays(date, dx < 0 ? days : -days));
      }
    },
    onPointerCancel: reset,
    onLostPointerCapture(e: PointerEvent) {
      if (e.target === root.current) reset();
    },
  };
}
