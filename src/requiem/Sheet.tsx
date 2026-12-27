import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../ui/Icon';

function staticMotion(el: HTMLElement) {
  return (
    !!el.closest('.still, .quiet-motion') ||
    matchMedia('(prefers-reduced-motion: reduce), (update: slow)').matches
  );
}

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
  const start = useRef<number | null>(null);
  const ref = useRef<HTMLDialogElement>(null);
  const latest = useRef(close);
  latest.current = close;

  function dismiss() {
    const el = ref.current;
    if (!el?.open || el.dataset.closing) return;
    if (staticMotion(el) || !el.animate) return latest.current();
    el.dataset.closing = 'true';
    const side = matchMedia('(min-width: 960px)').matches;
    const exit = el.animate(
      [
        {
          transform: getComputedStyle(el).transform,
          opacity: getComputedStyle(el).opacity,
        },
        {
          transform: side ? 'translateX(42px)' : 'translateY(52px)',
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
    // A lesson is a level below its day. Back dismisses it before leaving the day.
    const action = () => dismiss();
    if (back) {
      history.pushState({ nyxLesson: true }, '');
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
      <div
        class="ny-handle"
        aria-hidden="true"
        onPointerDown={(e) => {
          if (!e.isPrimary || e.button !== 0) return;
          start.current = e.clientY;
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (start.current === null || !e.isPrimary) return;
          const el = ref.current!;
          if (staticMotion(el)) return;
          el.dataset.drag = 'true';
          el.style.setProperty(
            '--pull',
            Math.max(0, e.clientY - start.current) + 'px',
          );
        }}
        onPointerCancel={reset}
        onPointerUp={(e) => {
          if (start.current !== null && e.clientY - start.current > 48)
            dismiss();
          reset();
        }}
      />
      <header>
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={dismiss}>
          <Icon name="x" size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
