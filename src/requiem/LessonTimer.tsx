import { useEffect, useState } from 'preact/hooks';
import { moscowClock, toMinutes } from '../core/time';
import { Sheet } from './Sheet';
import { countdown, lessonClock, pairsFor } from './lessonClock';
import type { Lesson } from './client';

export function LessonTimer({
  lessons,
  date,
  compact = false,
}: {
  lessons: Lesson[];
  date: string;
  compact?: boolean;
}) {
  const [clock, tick] = useState(moscowClock),
    [open, show] = useState(false);
  useEffect(() => {
    let interval: number | undefined;
    const sync = () => {
      clearInterval(interval);
      tick(moscowClock());
      if (!document.hidden)
        interval = window.setInterval(() => tick(moscowClock()), 1000);
    };
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('pageshow', sync);
    return () => {
      clearInterval(interval);
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('pageshow', sync);
    };
  }, []);
  const current = lessonClock(lessons, date, clock);
  if (!current) return null;
  return (
    <>
      <button
        class={compact ? 'live-capsule' : 'lesson-hero'}
        onClick={() => show(true)}
        aria-label={
          current.label + ' · ' + current.lesson.title + '. Открыть шкалу дня'
        }
      >
        {!compact && (
          <svg aria-hidden="true" viewBox="0 0 100 100">
            <circle cx="50" cy="50" r="46" pathLength="100" />
            <circle
              cx="50"
              cy="50"
              r="46"
              pathLength="100"
              stroke-dasharray={String(100 * current.progress) + ' 100'}
            />
          </svg>
        )}
        <span>{current.label}</span>
        <b class="clock-face">{countdown(current.seconds)}</b>
        {!compact && <small>{current.lesson.title}</small>}
      </button>
      {open && (
        <Sheet title="Шкала дня" close={() => show(false)}>
          {pairsFor(lessons).map((p) => (
            <section key={p.lessons[0].start}>
              <h3>{p.number ? 'Пара ' + p.number : 'Занятие'}</h3>
              {p.lessons.map((l, i) => (
                <div key={l.start}>
                  {i > 0 && (
                    <small>
                      Перемена ·{' '}
                      {toMinutes(l.start) - toMinutes(p.lessons[i - 1].end)} мин
                    </small>
                  )}
                  <p>
                    {l.start}–{l.end} · {l.title}
                  </p>
                </div>
              ))}
            </section>
          ))}
        </Sheet>
      )}
    </>
  );
}
