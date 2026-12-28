import { useMemo } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { Desk } from './client';
import { awardsFor, levelFor } from './awards';
import { Medal } from './Achievements';
import {
  studyPeriod,
  studyInsights,
  percentage,
  attendanceTone,
} from './studyInsights';

export function ProfileSummary({
  d,
  length,
  navigate,
}: {
  d: Desk;
  length: number | 'month';
  navigate: (k: string) => void;
}) {
  const badges = awardsFor(d),
    rank = levelFor(badges);
  const recent = badges
    .filter((b) => b.earned)
    .sort((a, b) => String(b.earned).localeCompare(String(a.earned)))
    .slice(0, 3);
  const { rate, start, end } = useMemo(() => {
    const period = studyPeriod(d, length);
    const { current, start, end } = studyInsights(
      period.records,
      period.end,
      period.days,
    );
    return { start, end, rate: percentage(current.total) };
  }, [d, length]);
  const short = (date: string) => date.slice(5).split('-').reverse().join('.');
  return (
    <section class="ns-collection" aria-label="Личная статистика">
      <span class="ny-light" aria-hidden="true" />
      <button
        class="ns-rank"
        aria-label="Достижения"
        onClick={() => navigate('achievements')}
      >
        <span class="ns-rank-info">
          <small>
            {badges.length
              ? 'Уровень ' + rank.level + ' · ' + rank.xp + ' XP'
              : 'Моя коллекция'}
          </small>
          <strong>{badges.length ? rank.title : 'Достижения'}</strong>
        </span>
        <span class="ns-medals">
          {recent.length ? (
            recent.map((b) => <Medal key={b.id} badge={b} />)
          ) : (
            <Icon name="moon-stars" size={36} />
          )}
        </span>
        <Icon name="caret-right" size={17} />
        {badges.length > 0 && (
          <>
            <span class="ns-xp">
              <span style={{ transform: 'scaleX(' + rank.progress + ')' }} />
            </span>
            <span class="ns-rank-foot">
              <span>
                Достижения · {rank.count} / {badges.length}
              </span>
              <span>
                {rank.next
                  ? rank.next - rank.xp + ' XP до уровня ' + (rank.level + 1)
                  : 'Высший уровень'}
              </span>
            </span>
          </>
        )}
      </button>
      <div class="ns-profile-overview">
        <button
          data-attendance={attendanceTone(rate)}
          onClick={() => navigate('stats')}
        >
          <small>Посещаемость</small>
          <b>{rate === null ? '—' : rate.toLocaleString('ru-RU') + '%'}</b>
          <small>
            {short(start)} — {short(end)}
          </small>
        </button>
        <button onClick={() => navigate('subjects')}>
          <small>Дисциплины</small>
          <b>{d.stats.length}</b>
          <small>
            Ниже цели ·{' '}
            {
              d.stats.filter((s) => s.percent != null && s.percent < s.target)
                .length
            }
          </small>
        </button>
      </div>
    </section>
  );
}
