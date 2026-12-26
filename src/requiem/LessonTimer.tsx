import { useState } from 'preact/hooks';
import { useClock } from './useClock';
import { Sheet } from './Sheet';
import { countdown, lessonClock } from './lessonClock';
import { DayLine, roomLabel } from './DayLine';
import type { Entry, Lesson } from './client';

export function LessonTimer({
  lessons,
  date,
  compact = false,
  records,
  openLesson,
}: {
  lessons: Lesson[];
  date: string;
  compact?: boolean;
  records: Entry[];
  openLesson: (start: string) => void;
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
          current.label +
          ' · ' +
          current.lesson.title +
          ' · ' +
          roomLabel(current.lesson.room) +
          '. Открыть шкалу дня'
        }
      >
        <span>
          {compact
            ? current.label
            : current.during
              ? current.lesson.title
              : current.label === 'До первого урока'
                ? 'До первого урока'
                : 'Перемена'}
          {!compact && current.during && (
            <em> · {roomLabel(current.lesson.room)}</em>
          )}
        </span>
        <b class={'clock-face' + (current.seconds >= 3600 ? ' distant' : '')}>
          {countdown(current.seconds)}
        </b>
        {!compact && (
          <small>
            {current.during
              ? current.label + ' в ' + current.lesson.end
              : current.lesson.start +
                ' · ' +
                current.lesson.title +
                ' · ' +
                roomLabel(current.lesson.room)}{' '}
            <i aria-hidden="true">›</i>
          </small>
        )}
        {!compact && current.label !== 'До первого урока' && (
          <span class="ny-clock-track" aria-hidden="true">
            <i style={{transform: 'scaleX(' + current.progress + ')'}} />
          </span>
        )}
      </button>
      {open && (
        <Sheet title="Шкала дня" close={() => show(false)}>
          <DayLine
            lessons={lessons}
            records={records}
            date={date}
            open={(start) => {
              show(false);
              openLesson(start);
            }}
          />
        </Sheet>
      )}
    </>
  );
}
