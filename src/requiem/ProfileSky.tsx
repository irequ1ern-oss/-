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

// Hand-drawn orbit and star field, shared by public avatar cards. No personal stats here.
const dust = Array.from({ length: 58 }, (_, i) => ({
  x: (i * 109 + 11) % 400,
  y: 8 + ((i * i * 73 + i * 19) % 160),
  r: i % 11 === 0 ? 1.18 : 0.45 + (i % 4) / 9,
}));
export function ProfileSky() {
  return (
    <svg
      class="pf-sky"
      aria-hidden="true"
      viewBox="0 0 400 175"
      preserveAspectRatio="xMidYMin slice"
    >
      <g fill="#ffd7d8">
        {dust.map(({ x, y, r }, i) => (
          <circle cx={x} cy={y} r={r} opacity={0.28 + (i % 5) * 0.1} />
        ))}
      </g>
      <g fill="none" stroke="#fdadbd" stroke-width=".66">
        <path
          d="M-25 129L33 76 63 84 80 46 122 24 164 30M246 17 314 51 325 96 367 82 403 115"
          opacity=".39"
        />
        <path
          d="M-14 145Q107 3 227 24T420 3M-14 132Q90 6 226 19T413 -3"
          opacity=".15"
        />
        <ellipse
          cx="200"
          cy="87"
          rx="162"
          ry="42"
          transform="rotate(-16 200 87)"
          opacity=".32"
        />
        <path d="M0 174Q156 80 400 136" opacity=".16" />
      </g>
      <g fill="#ffdfdf" class="pf-nodes">
        {[
          [33, 76],
          [63, 84],
          [80, 46],
          [122, 24],
          [314, 51],
          [325, 96],
          [367, 82],
        ].map(([x, y]) => (
          <g transform={'translate(' + x + ' ' + y + ')'}>
            <circle r="4.3" opacity=".1" />
            <circle r="1.25" />
          </g>
        ))}
      </g>
      <path
        d="M80 35Q80 46 72 46Q80 46 80 57Q80 46 88 46Q80 46 80 35M325 89Q325 96 319 96Q325 96 325 103Q325 96 331 96Q325 96 325 89"
        fill="#fff3db"
      />
    </svg>
  );
}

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
