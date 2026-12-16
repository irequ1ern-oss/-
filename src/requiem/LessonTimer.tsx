import { useState } from 'preact/hooks';
import { useClock } from './useClock';
import { Sheet } from './Sheet';
import { countdown, gapMinutes, lessonClock, pairsFor } from './lessonClock';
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
  const clock = useClock(true);
  const [open, show] = useState(false);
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
          {pairsFor(lessons).map((p, index, groups) => (
            <section key={p.lessons[0].start}>
              {gapMinutes(groups[index - 1]?.lessons.at(-1), p.lessons[0]) > 0 && (
                <small>Перемена · {gapMinutes(groups[index - 1].lessons.at(-1), p.lessons[0])} мин</small>
              )}
              <h3>{p.number ? 'Пара ' + p.number : 'Занятие'}</h3>
              {p.lessons.map((l, i) => (
                <div key={l.start}>
                  {gapMinutes(p.lessons[i - 1], l) > 0 && (
                    <small>
                      Перемена ·{' '}
                      {gapMinutes(p.lessons[i - 1], l)} мин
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
