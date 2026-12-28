import { addDays, startOfWeek, weekdayIndex } from '../core/time';
import { useDateSwipe } from './motion';

export function WeekStrip({
  date,
  today,
  changed,
  shifts,
  select,
}: {
  date: string;
  today: string;
  changed?: string[];
  shifts?: string[];
  select: (d: string) => void;
}) {
  const start = startOfWeek(date);
  const gesture = useDateSwipe(date, select, 7);
  return (
    <div
      class="ny-week"
      style={{ '--index': weekdayIndex(date) }}
      role="group"
      aria-label="Учебная неделя"
      {...gesture}
    >
      <span class="ny-week-focus" aria-hidden="true" />
      {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day, i) => {
        const d = addDays(start, i);
        return (
          <button
            key={day}
            onKeyDown={(e) => {
              const step =
                e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowRight' ? 1 : 0;
              if (!step || e.altKey || e.ctrlKey || e.metaKey) return;
              e.preventDefault();
              const next = addDays(d, step);
              e.currentTarget.parentElement
                ?.querySelectorAll('button')
                [weekdayIndex(next)].focus();
              select(next);
            }}
            data-shift={shifts?.includes(d)}
            data-changed={changed?.includes(d)}
            aria-description={
              changed?.includes(d)
                ? 'Расписание изменено'
                : shifts?.includes(d)
                  ? 'Практика'
                  : undefined
            }
            aria-current={d === today ? 'date' : undefined}
            aria-pressed={d === date}
            aria-label={day + ' ' + d.split('-').reverse().join('.')}
            onClick={() => {
              select(d);
            }}
          >
            {day}
            <b>{Number(d.slice(-2))}</b>
          </button>
        );
      })}
    </div>
  );
}
