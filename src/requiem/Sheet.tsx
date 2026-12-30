import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../ui/Icon';

import { revealSheet, staticMotion } from './motion';
import { usePullDown } from '../ui/swipe';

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
  const drag = usePullDown(dismiss);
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
