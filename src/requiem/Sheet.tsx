import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../ui/Icon';

import { revealSheet, staticMotion } from './motion';
import { haptic } from '../ui/haptics';

export function Sheet({
  title,
  close,
  children,
  back = false,
  scroll = 0,
}: {
  title: string;
  close: () => void;
  children: ComponentChildren;
  back?: boolean;
  scroll?: number;
}) {
  const start = useRef<{ y: number; time: number } | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const latest = useRef(close);
  latest.current = close;

  function dismiss() {
    const el = ref.current;
    if (!el?.open || el.dataset.closing) return;
    if (staticMotion(el) || !el.animate) return latest.current();
    el.dataset.closing = 'true';
    const pull = Math.max(
      0,
      parseFloat(el.style.getPropertyValue('--pull')) || 0,
    );
    const side = matchMedia('(min-width: 960px)').matches;
    const exit = el.animate(
      [
        {
          transform: getComputedStyle(el).transform,
          opacity: getComputedStyle(el).opacity,
        },
        {
          transform: side
            ? 'translateX(42px)'
            : 'translateY(' + (pull + 66) + 'px)',
          opacity: 0,
        },
      ],
      { duration: 145, easing: 'ease-in', fill: 'forwards' },
    );
    exit.onfinish = () => {
      if (el.open) latest.current();
    };
  }

  useLayoutEffect(() => {
    const el = ref.current!;
    const trigger = document.activeElement;
    el.showModal();
    el.scrollTop = scroll;
    revealSheet(el, trigger);
    // A lesson is a level below its day. Back dismisses it before leaving the day.
    const action = () => dismiss();
    if (back) {
      // Preserve the day and origin for actions that open a page from the lesson.
      history.replaceState(
        { ...history.state, nyx: { ...history.state?.nyx, y: window.scrollY } },
        '',
      );
      history.pushState({ ...history.state, nyxLesson: true }, '');
      addEventListener('popstate', action);
    }
    return () => {
      if (back) {
        removeEventListener('popstate', action);
        if (history.state?.nyxLesson) history.back();
      }
      el.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  const reset = () => {
    start.current = null;
    ref.current?.removeAttribute('data-drag');
    ref.current?.style.removeProperty('--pull');
    ref.current?.style.removeProperty('--dimmer');
  };
  const drag = {
    onPointerDown(e: PointerEvent) {
      if (
        !e.isPrimary ||
        e.button !== 0 ||
        matchMedia('(min-width: 960px)').matches ||
        (e.target instanceof Element && e.target.closest('button'))
      )
        return;
      start.current = { y: e.clientY, time: e.timeStamp };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove(e: PointerEvent) {
      const el = ref.current;
      if (!el || !start.current || !e.isPrimary || staticMotion(el)) return;
      const dy = Math.max(0, e.clientY - start.current.y);
      if (!el.dataset.drag && dy < 3) return;
      if (!el.dataset.drag)
        el.getAnimations?.()
          .filter(
            (a) =>
              !a.effect || (a.effect as KeyframeEffect).pseudoElement == null,
          )
          .forEach((a) => a.cancel());
      el.dataset.drag = 'true';
      el.style.setProperty('--pull', dy + 'px');
      el.style.setProperty('--dimmer', String(Math.max(0.12, 1 - dy / 380)));
    },
    onPointerCancel: reset,
    onLostPointerCapture: reset,
    onPointerUp(e: PointerEvent) {
      if (!start.current || !e.isPrimary) return;
      const dy = e.clientY - start.current.y;
      if (
        dy > 50 ||
        (dy > 26 && dy / Math.max(1, e.timeStamp - start.current.time) > 0.5)
      ) {
        haptic();
        dismiss();
      }
      reset();
    },
  };
  return (
    <dialog
      class="rq-modal rq-sheet"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // Escape must release focus before the next keystroke.
        e.preventDefault();
        latest.current();
      }}
      onClick={(e) => {
        if (e.target !== e.currentTarget) return;
        const r = e.currentTarget.getBoundingClientRect();
        if (
          e.clientX < r.left ||
          e.clientX > r.right ||
          e.clientY < r.top ||
          e.clientY > r.bottom
        )
          dismiss();
      }}
    >
      <div class="ny-handle" aria-hidden="true" {...drag} />
      <header {...drag}>
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={dismiss}>
          <Icon name="x" size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
