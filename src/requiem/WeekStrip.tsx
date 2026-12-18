import { addDays, startOfWeek } from '../core/time';
import { useRef } from 'preact/hooks';

export function WeekStrip({
  date,
  today,
  changed,
  select,
}: {
  date: string;
  today: string;
  changed?: string[];
  select: (d: string) => void;
}) {
  const start = startOfWeek(date);
  const touch = useRef<{ x: number; y: number } | null>(null);
  const skipTap = useRef(false);
  return (
    <div
      class="ny-week"
      role="group"
      aria-label="Учебная неделя"
      onPointerDown={(e) => {
        skipTap.current = false;
        touch.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerCancel={() => (touch.current = null)}
      onPointerUp={(e) => {
        if (!touch.current) return;
        const dx = e.clientX - touch.current.x,
          dy = e.clientY - touch.current.y;
        touch.current = null;
        if (Math.abs(dx) > 50 && Math.abs(dx) > 2 * Math.abs(dy)) {
          skipTap.current = true;
          select(addDays(date, dx < 0 ? 7 : -7));
        }
      }}
    >
      {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day, i) => {
        const d = addDays(start, i);
        return (
          <button
            key={d}
            data-changed={changed?.includes(d)}
            aria-description={
              changed?.includes(d) ? 'Расписание изменено' : undefined
            }
            aria-current={d === today ? 'date' : undefined}
            aria-pressed={d === date}
            aria-label={day + ' ' + d.split('-').reverse().join('.')}
            onClick={(e) => {
              if (!skipTap.current || !e.detail) select(d);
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
