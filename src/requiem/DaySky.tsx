import { ShiftBoard } from './ShiftBoard';
import { ShiftLog, ShiftDiary } from './ShiftLog';
import { Nightscape, type Light, type Sky } from './Nightscape';
import { useEffect, useRef, useState } from 'preact/hooks';
import { staticMotion } from './motion';
import { addDays } from '../core/time';
import { Icon } from '../ui/Icon';
import type { Desk } from './client';
import { Plan } from './Semester';
import { Sheet } from './Sheet';

function dayName(day: string) {
  return new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export const untilBreakEnds = (first: string) =>
  'До ' + dayName(addDays(first, -1)) + ' включительно';

// Move only the sky layers. The timetable and its swipe target stay fixed.
function useSkyDepth() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const sky = ref.current,
      hero = sky?.parentElement;
    if (!sky || !hero) return;
    const reduce = matchMedia(
      '(prefers-reduced-motion: reduce), (update: slow)',
    );
    let frame = 0,
      x = 0,
      y = 0,
      visible = true;
    function draw() {
      frame = 0;
      if (!sky || !hero) return;
      if (staticMotion(hero)) {
        sky.style.removeProperty('--sky-x');
        sky.style.removeProperty('--sky-y');
        return;
      }
      const top = hero.getBoundingClientRect().top;
      sky.style.setProperty('--sky-x', x.toFixed(1) + 'px');
      sky.style.setProperty(
        '--sky-y',
        (y + Math.min(16, Math.max(0, -top) * 0.085)).toFixed(1) + 'px',
      );
    }
    function refresh() {
      if (!frame && visible && !document.hidden)
        frame = requestAnimationFrame(draw);
    }
    function move(e: PointerEvent) {
      if (
        !e.isPrimary ||
        e.pointerType === 'touch' ||
        e.buttons ||
        reduce.matches
      )
        return;
      const b = hero!.getBoundingClientRect();
      x = 10 * ((e.clientX - b.left) / b.width - 0.5);
      y = 6 * ((e.clientY - b.top) / b.height - 0.5);
      refresh();
    }
    function reset() {
      x = y = 0;
      refresh();
    }
    const observer =
      typeof IntersectionObserver === 'undefined'
        ? null
        : new IntersectionObserver((entries) => {
            visible = entries[0].isIntersecting;
            sky.toggleAttribute('data-paused', !visible);
            if (visible) refresh();
          });
    observer?.observe(hero);
    hero.addEventListener('pointermove', move, { passive: true });
    hero.addEventListener('pointerleave', reset);
    window.addEventListener('scroll', refresh, { passive: true });
    reduce.addEventListener('change', reset);
    refresh();
    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      hero.removeEventListener('pointermove', move);
      hero.removeEventListener('pointerleave', reset);
      window.removeEventListener('scroll', refresh);
      reduce.removeEventListener('change', reset);
    };
  }, []);
  return ref;
}

export function DaySky({
  light,
  sky,
  live,
}: {
  light: Light;
  sky: Sky;
  live: boolean;
}) {
  const depth = useSkyDepth();
  return (
    <div ref={depth} class="ny-sky" aria-hidden="true">
      <Nightscape feature={live ? 'live' : 'day'} light={light} sky={sky} />
      {!live && <span class="ny-comet" />}
    </div>
  );
}

export function TermPanel({
  travel,
  d,
  term,
  reload,
  summary,
  select,
}: {
  d: Desk;
  term: NonNullable<Desk['semester']>;
  travel?: () => void;
  reload: () => Promise<void>;
  summary: boolean;
  select: (date: string) => void;
}) {
  const [editing, show] = useState(false);
  const holiday = term.status === 'break';
  const practice = term.status === 'practice';
  const { plan, first } = term;
  const upcoming =
    holiday || practice || (!!term.upcoming?.length && d.date === d.today);
  return (
    <section
      class={
        'rq-journal ny-term ' +
        (practice ? 'ny-events ' : '') +
        (summary ? 'ny-summary' : 'rq-card')
      }
    >
      {!summary && <h2>{holiday ? 'Каникулы' : dayName(d.date)}</h2>}
      {!summary && holiday && <p>{untilBreakEnds(first)}</p>}
      {upcoming ? (
        <ShiftBoard
          d={d}
          travel={travel}
          term={term}
          select={select}
          summary={summary}
          edit={() => show(true)}
        />
      ) : (
        <p>Пока расписание не опубликовано, пропуски не начисляются.</p>
      )}
      {practice && <ShiftLog d={d} reload={reload} />}
      {(practice ||
        holiday ||
        d.records.some((r) => r.kind === 'shift_log')) && (
        <ShiftDiary
          d={d}
          reload={reload}
          plan={() => show(true)}
          selectDay={select}
        />
      )}
      {!practice && (
        <button
          class="ny-change-shift"
          aria-haspopup="dialog"
          onClick={() => show(true)}
        >
          <Icon name="factory" size={17} />
          {plan.shift ? 'Настроить смену' : 'Выбрать смену'}
        </button>
      )}
      {editing && (
        <Sheet title="Практика на заводе" close={() => show(false)}>
          <Plan
            d={d}
            initial={plan}
            saved={async () => {
              await reload();
              show(false);
            }}
          />
        </Sheet>
      )}
    </section>
  );
}
