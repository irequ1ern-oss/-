import { useMemo } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { Desk } from './client';
import { SeasonSky } from './SeasonSky';
import { dateLabel, pct } from './MiniAttendance';
import { termReport, seasonAt, type Season, type Term } from './terms';

export function SemesterLink({
  d,
  t,
  open,
  hideScores,
}: {
  d: Desk;
  t: Term;
  open: (s: Season) => void;
  hideScores: boolean;
}) {
  const season = seasonAt(t, d.date);
  const report = useMemo(() => termReport(d, t, season), [d, t, season]);
  const spring = season === 'spring',
    incoming = !report.started;
  return (
    <button class="se-home" data-spring={spring} onClick={() => open(season)}>
      <SeasonSky season={season} />
      <span>
        <Icon name={spring ? 'sparkle' : 'flag'} size={14} />
        {spring
          ? incoming
            ? 'С ' + dateLabel(t.first)
            : 'Начало · ' + dateLabel(t.first)
          : report.closed
            ? 'Завершён · ' + dateLabel(t.last)
            : 'Последний день · ' + dateLabel(t.last)}
      </span>
      <strong>
        {spring ? 'Новый семестр' : 'Итоги семестра'}{' '}
        <Icon name="caret-right" size={17} />
      </strong>
      <small>
        {!hideScores && report.score.rate !== null && (
          <b>{pct(report.score.rate)} посещаемости</b>
        )}
        {!hideScores && report.mean !== null && (
          <b>Балл {report.mean.toLocaleString('ru-RU')}</b>
        )}
        {(hideScores || (report.mean === null && report.score.rate === null)) &&
          (spring ? 'Открыть сводку' : 'Новый семестр с ' + dateLabel(t.first))}
      </small>
    </button>
  );
}
