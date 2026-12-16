import { useState } from 'preact/hooks';
import { useClock } from './useClock';
import { Sheet } from './Sheet';
import { countdown, lessonClock } from './lessonClock';
import { DayLine, roomLabel } from './DayLine';
import type { Lesson } from './client';

export function LessonTimer({
  lessons,
  date,
  compact = false,
  openLesson,
}: {
  lessons: Lesson[];
  date: string;
  compact?: boolean;
  openLesson?: (start: string) => void;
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
          current.label + ' · ' + current.lesson.title + ' · ' + roomLabel(current.lesson.room) + '. Открыть шкалу дня'
        }
      >
        {!compact && (
          <svg aria-hidden="true" viewBox="0 0 100 100">
            <defs><linearGradient id="nyx-clock" x2="95%" y2="100%">
              <stop stop-color="#ffe3db"/><stop offset=".5" stop-color="var(--rose)"/>
              <stop offset="1" stop-color="var(--user-accent)"/>
            </linearGradient></defs>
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
        <b class={current.seconds >= 3600 ? 'clock-face long' : 'clock-face'}>{countdown(current.seconds)}</b>
        {!compact && <small>{current.during ? '' : 'Далее · '}{current.lesson.title}</small>}
      </button>
      {open && (
        <Sheet title="Шкала дня" close={() => show(false)}>
          <DayLine lessons={lessons} date={date} open={openLesson} />
        </Sheet>
      )}
    </>
  );
}
