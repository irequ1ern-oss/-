import { useMemo } from 'preact/hooks';
import type { Desk } from './client';
import { Icon } from '../ui/Icon';
import {
  studyPeriod,
  studyInsights,
  attendanceTone,
  defaultTarget,
} from './studyInsights';

const formatter = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 1 });
const dates = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
export const fmt = (n: number) => formatter.format(n);
export const pct = (n: number | null) => (n === null ? '—' : fmt(n) + '%');
export const dateLabel = (d: string) => dates.format(new Date(d + 'T12:00Z'));
export function MiniAttendance({
  d,
  length,
  stats,
}: {
  d: Desk;
  length: number | 'month' | 'term';
  stats: () => void;
}) {
  const { start, current, end } = useMemo(() => {
    const data = studyPeriod(d, length);
    return studyInsights(data.records, data.end, data.days);
  }, [d, length]);
  const rate = current.score.rate;
  return (
    <button
      class="ny-pulse"
      onClick={stats}
      data-attendance={attendanceTone(rate)}
    >
      <span>
        Посещаемость
        <small>
          {dateLabel(start)} — {dateLabel(end)}
        </small>
      </span>
      <strong>{rate === null ? 'Нет данных' : pct(rate)}</strong>
      <Icon name="caret-right" size={17} />
      {rate !== null && (
        <span class="ny-meter" aria-hidden="true">
          <i style={{ transform: 'scaleX(' + rate / 100 + ')' }} />
          <b style={{ left: defaultTarget + '%' }} />
        </span>
      )}
    </button>
  );
}
