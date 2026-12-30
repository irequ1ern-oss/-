import { useLayoutEffect, useRef } from 'preact/hooks';
import { staticMotion } from './motion';

export const primary = ['desk', 'calendar', 'shay', 'stats', 'tools'];
// The previous route is usable only if the current account can still open it.
export function returnRoute(
  from: unknown,
  current: string,
  valid: readonly string[],
) {
  return typeof from === 'string' && from !== current && valid.includes(from)
    ? from
    : 'tools';
}
export function dockIndex(page: string) {
  const pos = primary.indexOf(page);
  return pos < 0 ? primary.length - 1 : pos;
}
export function dockPosition(x: number, left: number, step: number) {
  return Math.max(0, Math.min(primary.length - 1, (x - left) / step - 0.5));
}
export function releaseTab(position: number, velocity: number) {
  // A fast flick may finish a half-step, never skip several neighbours.
  return Math.max(
    0,
    Math.min(
      primary.length - 1,
      Math.round(position + Math.max(-0.34, Math.min(0.34, velocity * 55))),
    ),
  );
}
export function routeShift(a: string, b: string) {
  if (a === b) return 0;
  if (dockIndex(a) !== dockIndex(b))
    return Math.sign(dockIndex(b) - dockIndex(a));
  return b === 'tools' || (b === 'profile' && a === 'workshop') ? -1 : 1;
}

// Measure only the incoming viewport and the tapped title, never clone a page or a dialog.
export function useRouteMotion(page: string) {
  const old = useRef(page);
  const source = useRef<{ key: string; rect: DOMRect; tile?: DOMRect } | null>(
    null,
  );
  const remember = (to: string) => {
    source.current = null;
    if (page !== 'tools' && to !== 'tools') return;
    const key = page === 'tools' ? to : page;
    if (!['subjects', 'tasks', 'transit', 'oracle'].includes(key)) return;
    const label = document.querySelector<HTMLElement>(
      page === 'tools'
        ? '.nt-tile[data-tool="' + to + '"] .nt-label'
        : '.ny-subhead .page-title',
    );
    if (!label || staticMotion(label)) return;
    const rect = label.getBoundingClientRect();
    if (rect.height && rect.bottom > 0 && rect.top < innerHeight)
      source.current = {
        key,
        rect,
        tile: label.closest('.nt-tile')?.getBoundingClientRect(),
      };
  };
  useLayoutEffect(() => {
    const direction = routeShift(old.current, page);
    old.current = page;
    const mark = source.current;
    source.current = null;
    const body = document.querySelector<HTMLElement>('.rq-body');
    if (!direction || !body?.animate || staticMotion(body) || document.hidden)
      return;
    const playing: Animation[] = [];
    const ease = 'cubic-bezier(.18,.84,.21,1)';
    const target =
      mark &&
      body.querySelector<HTMLElement>(
        page === 'tools'
          ? '.nt-tile[data-tool="' + mark.key + '"] .nt-label'
          : '.ny-subhead .page-title',
      );
    // Collect geometry before starting any animation. Interleaving reads and
    // writes forces layout repeatedly during a route change on mobile.
    const blocks = Array.from(body.children)
      .filter(
        (el): el is HTMLElement =>
          el instanceof HTMLElement &&
          !el.matches('.rq-top,dialog,script') &&
          !(el.contains(target) && page !== 'tools'),
      )
      .slice(0, 8)
      .map((el) => ({ el, rect: el.getBoundingClientRect() }));
    if (target && mark && page !== 'tools') {
      const now = target.getBoundingClientRect();
      const dx = mark.rect.left - now.left,
        dy = mark.rect.top - now.top;
      if (now.height && Math.abs(dy) < innerHeight) {
        target.style.transformOrigin = 'left center';
        playing.push(
          target.animate(
            [
              {
                transform:
                  'translate3d(' + dx + 'px,' + dy + 'px,0) scale(.57)',
                opacity: 0.45,
              },
              { transform: 'none', opacity: 1 },
            ],
            { duration: 280, easing: ease },
          ),
        );
      }
    }
    const distance = direction * Math.min(innerWidth * 0.073, 38);
    for (const { el, rect } of blocks) {
      if (rect.height === 0 || rect.top > innerHeight || rect.bottom < 0)
        continue;
      const into = mark && page !== 'tools';
      // Expand the actual content from the tile. Cancel with the route, no cloned controls.
      if (
        into &&
        mark.tile &&
        !el.matches('aside') &&
        rect.height > 100 &&
        rect.width > 0
      ) {
        const src = mark.tile;
        const w = Math.min(src.width * 0.5, rect.width * 0.31);
        const h = Math.min(src.height * 0.5, rect.height * 0.42);
        const x = Math.min(
          rect.width - w,
          Math.max(w, src.left + src.width / 2 - rect.left),
        );
        const y = Math.min(
          rect.height - h,
          Math.max(h, src.top + src.height / 2 - rect.top),
        );
        const inset = [y - h, rect.width - x - w, rect.height - y - h, x - w]
          .map((n) => Math.max(0, n) + 'px')
          .join(' ');
        playing.push(
          el.animate(
            [
              { clipPath: 'inset(' + inset + ' round 22px)' },
              { clipPath: 'inset(0px round 0px)' },
            ],
            { duration: 320, easing: ease },
          ),
        );
      }
      playing.push(
        el.animate(
          [
            {
              opacity: 0.18,
              transform: into
                ? 'translateY(17px) scale(.992)'
                : 'translate3d(' + distance + 'px,0,0)',
            },
            { opacity: 1, transform: 'none' },
          ],
          { duration: into ? 275 : 225, easing: ease },
        ),
      );
    }
    if (page === 'tools' && target) {
      const tile = target.closest('.nt-tile');
      if (tile)
        playing.push(
          tile.animate(
            [
              { scale: '.93' },
              { scale: '1.018', offset: 0.65 },
              { scale: '1' },
            ],
            { duration: 310, easing: ease },
          ),
        );
    }
    // Clip only the moving frame. A desktop-to-phone resize can happen mid-slide.
    const shell = body.closest<HTMLElement>('.rq-shell');
    let active = true;
    if (playing.length && shell) shell.dataset.travel = '';
    const motion = matchMedia('(prefers-reduced-motion: reduce)');
    const stop = () => {
      release();
      playing.forEach((a) => a.cancel());
    };
    function release() {
      if (!active) return;
      if (shell) delete shell.dataset.travel;
      active = false;
      motion.removeEventListener('change', stop);
      window.removeEventListener('pageshow', stop);
      document.removeEventListener('visibilitychange', stop);
    }
    void Promise.allSettled(playing.map((a) => a.finished)).then(release);
    motion.addEventListener('change', stop);
    window.addEventListener('pageshow', stop);
    document.addEventListener('visibilitychange', stop);
    return stop;
  }, [page]);
  return remember;
}
