import { useLayoutEffect, useRef } from 'preact/hooks';
import { haptic } from './haptics';
import './swipe.css';

export function staticMotion(el: Element) {
  return (
    !!el.closest('.still, .quiet-motion, .nx-preview-still') ||
    matchMedia('(prefers-reduced-motion: reduce), (update: slow)').matches
  );
}

// Lock once. Vertical scrolling, an indecisive diagonal and the browser's
// edge gestures must never turn into a selection in the middle of a drag.
export function swipeAxis(dx: number, dy: number) {
  const x = Math.abs(dx),
    y = Math.abs(dy);
  if (Math.max(x, y) < 10) return 'pending';
  return x >= y * 1.5 ? 'x' : y >= x * 1.5 ? 'y' : 'cancel';
}

export function crossed(distance: number, drift: number, ms: number) {
  return (
    distance > Math.abs(drift) * 1.4 &&
    (distance > 53 || (distance > 32 && distance / Math.max(1, ms) > 0.44))
  );
}

type Drag = {
  id: number;
  x: number;
  y: number;
  at: number;
  active: boolean;
  motion: boolean;
  node: HTMLElement;
};

function begin(e: PointerEvent, node: HTMLElement): Drag {
  return {
    id: e.pointerId,
    x: e.clientX,
    y: e.clientY,
    at: e.timeStamp,
    active: false,
    motion: !staticMotion(node),
    node,
  };
}

function stepButton(node: HTMLElement, step: number) {
  const buttons = Array.from(
    node.querySelectorAll<HTMLButtonElement>(':scope > button[aria-pressed]'),
  );
  const index = buttons.findIndex(
    (b) => b.getAttribute('aria-pressed') === 'true',
  );
  const next = index >= 0 && buttons[index + step];
  if (!next || next.disabled) return false;
  next.click();
}

export function useSwipe(
  turn?: (step: -1 | 1) => void | false,
  backOnly = false,
) {
  const start = useRef<(Drag & { frame?: number; offset?: number }) | null>(
    null,
  );
  const suppress = useRef(false);

  function reset() {
    const g = start.current;
    if (!g) return;
    if (g.frame !== undefined) cancelAnimationFrame(g.frame);
    g.node.removeAttribute('data-moving');
    g.node.style.removeProperty('--offset');
    start.current = null;
  }
  useLayoutEffect(() => reset, []);
  return {
    'data-swipe': '',
    onPointerDown(e: PointerEvent) {
      reset();
      suppress.current = false;
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        e.clientX < 20 ||
        e.clientX > innerWidth - 20 ||
        !(e.target instanceof Element) ||
        e.target.closest('input,textarea,select,[contenteditable=true]')
      )
        return;
      const node = e.currentTarget as HTMLElement;
      if (e.target.closest('dialog') !== node.closest('dialog')) return;
      start.current = begin(e, node);
    },
    onPointerMove(e: PointerEvent) {
      const g = start.current;
      if (!g || g.id !== e.pointerId) return;
      const dx = e.clientX - g.x;
      if (!g.active) {
        const axis = swipeAxis(dx, e.clientY - g.y);
        if (axis === 'pending') return;
        if (axis !== 'x' || (backOnly && dx < 0)) return reset();
        g.node.setPointerCapture(e.pointerId);
        g.active = true;
        suppress.current = true;
      }
      if (!g.motion) return;
      g.offset =
        Math.sign(dx) *
        Math.min(backOnly ? 70 : 36, Math.abs(dx) * (backOnly ? 0.56 : 0.31));
      if (g.frame === undefined)
        g.frame = requestAnimationFrame(() => {
          g.frame = undefined;
          if (start.current !== g) return;
          g.node.dataset.moving = '';
          g.node.style.setProperty('--offset', g.offset + 'px');
        });
    },
    onPointerUp(e: PointerEvent) {
      const g = start.current;
      if (!g || e.pointerId !== g.id) return;
      reset();
      const dx = e.clientX - g.x;
      if (
        !g.active ||
        (backOnly && dx < 0) ||
        !crossed(Math.abs(dx), e.clientY - g.y, e.timeStamp - g.at)
      )
        return;
      const step = dx < 0 ? 1 : -1;
      if ((turn ? turn(step) : stepButton(g.node, step)) !== false) haptic();
    },
    onPointerCancel: reset,
    onLostPointerCapture(e: PointerEvent) {
      if (e.target === e.currentTarget) reset();
    },
    onClickCapture(e: MouseEvent) {
      if (!e.detail || !suppress.current) return;
      suppress.current = false;
      e.preventDefault();
      e.stopPropagation();
    },
  };
}

// Only the handle and the heading can dismiss a dialog. Its body remains
// native scrolling, even at scrollTop=0 or while a form is being edited.
export function usePullDown(dismiss: () => void, maxWidth = 959) {
  const drag = useRef<Drag | null>(null);
  const reset = () => {
    const el = drag.current?.node;
    drag.current = null;
    el?.removeAttribute('data-drag');
    el?.style.removeProperty('--pull');
    el?.style.removeProperty('--dimmer');
  };
  return {
    onPointerDown(e: PointerEvent) {
      reset();
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        !matchMedia('(max-width: ' + maxWidth + 'px)').matches ||
        !(e.target instanceof Element) ||
        e.target.closest('button')
      )
        return;
      const handle = e.currentTarget as HTMLElement;
      const node = handle.closest('dialog');
      if (!node?.open || node.dataset.closing) return;
      drag.current = begin(e, node);
      handle.setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      const g = drag.current;
      if (!g || e.pointerId !== g.id) return;
      const dy = Math.max(0, e.clientY - g.y);
      if (!g.active) {
        const axis = swipeAxis(e.clientX - g.x, e.clientY - g.y);
        if (axis === 'pending') return;
        if (axis !== 'y' || !dy) return reset();
        g.active = true;
        if (g.motion)
          g.node
            .getAnimations?.()
            .filter((a) => !(a.effect as KeyframeEffect | null)?.pseudoElement)
            .forEach((a) => a.cancel());
        g.node.dataset.drag = 'true';
      }
      if (!g.motion) return;
      g.node.style.setProperty('--pull', dy + 'px');
      g.node.style.setProperty(
        '--dimmer',
        String(Math.max(0.12, 1 - dy / 380)),
      );
    },
    onPointerCancel: reset,
    onLostPointerCapture: reset,
    onPointerUp(e: PointerEvent) {
      const g = drag.current;
      if (!g || e.pointerId !== g.id) return;
      if (
        g.active &&
        crossed(e.clientY - g.y, e.clientX - g.x, e.timeStamp - g.at)
      ) {
        haptic();
        dismiss();
      }
      reset();
    },
  };
}
