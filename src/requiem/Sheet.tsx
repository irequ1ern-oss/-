import type { ComponentChildren } from 'preact';
import { useLayoutEffect, useRef } from 'preact/hooks';
import { Icon } from '../ui/Icon';

import { revealSheet, foldSheet, staticMotion } from './motion';
import { usePullDown } from '../ui/swipe';

export function Sheet({
  title,
  close,
  children,
  back = false,
  allowClose,
  scroll = 0,
}: {
  title: string;
  close: () => void;
  children: ComponentChildren;
  back?: boolean;
  allowClose?: () => boolean;
  scroll?: number;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const latest = useRef(close);
  latest.current = close;

  const origin = useRef<HTMLElement | null>(null);
  const guard = useRef(allowClose);
  guard.current = allowClose;
  function dismiss(immediate = false) {
    const el = ref.current;
    if (!el?.open || el.dataset.closing) return true;
    if (guard.current && !guard.current()) return false;
    if (immediate || staticMotion(el) || !el.animate) latest.current();
    else foldSheet(el, origin.current, () => latest.current());
    return true;
  }
  useLayoutEffect(() => {
    const el = ref.current!;
    const trigger = document.activeElement;
    const parent = Array.from(
      document.querySelectorAll('dialog.rq-sheet[open][data-level]'),
    ).at(-1);
    const level = parent ? Number(parent.getAttribute('data-level')) + 1 : 1;
    const track = back || !!allowClose || !!parent;
    el.showModal();
    el.scrollTop = scroll;
    origin.current = revealSheet(el, trigger);
    const raised = () => {
      const next = el.scrollTop > 10;
      if (next !== el.hasAttribute('data-raised'))
        el.toggleAttribute('data-raised', next);
    };
    raised();
    el.addEventListener('scroll', raised, { passive: true });
    // A native back operation belongs to the top layer only. History carries
    // depth and page position, never a draft, title, subject or discussion.
    const push = () =>
      history.pushState(
        { ...history.state, nyxLesson: true, nyxDepth: level },
        '',
      );
    const action = (e: PopStateEvent) => {
      if ((e.state?.nyxDepth ?? 0) >= level) return;
      if (!dismiss()) push();
    };
    if (track) {
      el.dataset.level = String(level);
      if (!parent)
        history.replaceState(
          {
            ...history.state,
            nyx: { ...history.state?.nyx, y: window.scrollY },
          },
          '',
        );
      push();
      addEventListener('popstate', action);
    }
    return () => {
      el.removeEventListener('scroll', raised);
      if (track) {
        removeEventListener('popstate', action);
        if (history.state?.nyxDepth === level) history.back();
      }
      el.close();
      if (trigger instanceof HTMLElement && trigger.isConnected)
        trigger.focus({ preventScroll: true });
    };
  }, []);
  const drag = usePullDown(() => dismiss());
  return (
    <dialog
      class="rq-modal rq-sheet"
      ref={ref}
      aria-label={title}
      onCancel={(e) => {
        // Escape must release focus before the next keystroke.
        e.preventDefault();
        dismiss(true);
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
        <span aria-hidden="true" class="ny-glass">
          <i />
        </span>
        <h2>{title}</h2>
        <button type="button" aria-label="Закрыть" onClick={() => dismiss()}>
          <Icon name="x" size={19} />
        </button>
      </header>
      {children}
    </dialog>
  );
}
