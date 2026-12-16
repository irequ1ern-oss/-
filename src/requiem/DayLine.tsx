import { Fragment } from 'preact';
import { Icon } from '../ui/Icon';
import { toMinutes } from '../core/time';
import { gapMinutes } from './lessonClock';
import { useClock } from './useClock';
import { words, type Entry, type Lesson } from './client';

export function roomLabel(room?: string) {
  const clean = room?.trim();
  if (!clean || /^[-—–]+$/.test(clean)) return 'Кабинет не указан';
  return /^\d/.test(clean) ? 'Каб. ' + clean : clean;
}

export function DayLine({ lessons, date, records = [], open }: {
  lessons: Lesson[];
  date: string;
  records?: Entry[];
  open?: (start: string) => void;
}) {
  const clock = useClock();
  const today = clock.date === date;
  const marks = new Map(records.filter(r => r.kind === 'attendance' && r.data.date === date &&
    !r.schedule_conflict).map(r => [r.data.start, String(r.data.status)]));
  if (!lessons.length) return <p>На этот день занятий нет.</p>;
  return <div class="day-line">
    {lessons.map((l,i) => {
      const gap = gapMinutes(lessons[i-1], l);
      const active = today && clock.minutes >= toMinutes(l.start) && clock.minutes < toMinutes(l.end);
      const between = today && gap > 0 && clock.minutes >= toMinutes(lessons[i-1].end)
        && clock.minutes < toMinutes(l.start);
      const status = marks.get(l.start);
      const body = <>
        <span class="slot-hours"><time>{l.start}</time><time>{l.end}</time></span>
        <span class="slot-name">
          <strong>{l.title}</strong>
          <small>{roomLabel(l.room)}{l.teacher && ' · ' + l.teacher}</small>
        </span>
        <span class="slot-state">
          {active && <small>Сейчас</small>}
          {status && <small data-tone={status}>{words[status]}</small>}
        </span>
        {open && <Icon name="caret-right" size={16} />}
      </>;
      return <Fragment key={l.start}>
        {gap > 0 && <div class={'slot-gap' + (between ? ' now' : '')}>
          <Icon name="coffee" size={14} />
          {between ? 'Перемена · ещё ' + (toMinutes(l.start)-clock.minutes) : 'Перемена · ' + gap} мин
        </div>}
        {open ? <button class="slot" aria-current={active ? 'time' : undefined}
          aria-haspopup="dialog" onClick={() => open(l.start)}>{body}</button>
          : <div class="slot" aria-current={active ? 'time' : undefined}>{body}</div>}
      </Fragment>;
    })}
  </div>;
}
