import { useSwipe } from '../ui/swipe';
import { useEffect, useRef, useState } from 'preact/hooks';
import type { Desk } from './client';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { awardsFor, categories, levelFor, type Badge } from './awards';
import { Olympus } from './Olympus';
import './achievements.css';

export function Medal({ badge: b }: { badge: Badge }) {
  return (
    <span
      aria-hidden="true"
      class="ach-medal"
      data-locked={!b.earned}
      style={{ '--gem': b.color }}
    >
      <svg viewBox="0 0 100 100" fill="none" stroke="currentColor">
        <path d="M50 3 90 26V73L50 97 10 73V26Z" stroke-width="1.5" />
        <path d="M50 10 84 30V69L50 90 16 69V30Z" opacity=".52" />
        <path
          d="M10 26 50 3 90 26 84 30 50 10 16 30ZM16 69 50 90 84 69 90 73 50 97 10 73Z"
          fill="currentColor"
          opacity=".3"
          stroke="none"
        />
        <path d="m50 7 4 7-4 7-4-7zm0 72 4 7-4 7-4-7z" fill="currentColor" />
      </svg>
      <Icon
        name={b.secret ? 'moon-stars' : b.icon}
        weight={b.earned ? 'fill' : 'regular'}
        size={29}
      />
    </span>
  );
}

function Crest() {
  return (
    <svg viewBox="0 0 160 160" aria-hidden="true" class="ach-crest">
      <defs>
        <linearGradient id="ach-metal" x2=".8" y2="1">
          <stop stop-color="#fff5db" />
          <stop offset=".33" stop-color="#ffbbca" />
          <stop offset=".67" stop-color="#b83d64" />
          <stop offset="1" stop-color="#ffd9bc" />
        </linearGradient>
        <linearGradient id="ach-light" x2="0" y2="1">
          <stop stop-color="#fff8db" />
          <stop offset="1" stop-color="#ff91b5" />
        </linearGradient>
      </defs>
      <g fill="none" stroke="url(#ach-metal)">
        <circle cx="80" cy="80" r="52" stroke-opacity=".56" />
        <circle
          cx="80"
          cy="80"
          r="58"
          stroke-dasharray="1 5"
          stroke-width="3"
        />
        <g class="ach-orbit">
          <ellipse
            cx="80"
            cy="80"
            rx="78"
            ry="28"
            transform="rotate(-35 80 80)"
          />
          <circle cx="138" cy="38" r="3" fill="#fff5df" />
        </g>
      </g>
      <path
        d="M90 36a45 45 0 1 0 32 61A40 40 0 0 1 90 36Z"
        fill="url(#ach-metal)"
      />
      <path
        d="M94 41Q97 66 119 70Q97 74 94 99Q90 74 69 70Q90 66 94 41M124 35Q125 44 133 45Q125 47 124 55Q122 47 115 45Q122 44 124 35"
        fill="url(#ach-light)"
      />
    </svg>
  );
}

const filters = ['Все', 'Получены', 'В процессе', 'Секретные'] as const;
export function Achievements({
  d,
  back,
  backLabel,
}: {
  d: Desk;
  back: () => void;
  backLabel: string;
}) {
  const swipeBack = useSwipe(back, true);
  const swipe = useSwipe();
  const filterSwipe = useSwipe();
  const [board, showBoard] = useState(false);
  const badges = awardsFor(d);
  const rank = levelFor(badges);
  const [picked, choose] = useState('');
  const [filter, show] = useState<(typeof filters)[number]>('Все');
  const current = badges.find((b) => b.id === picked);
  const visible = badges.filter(
    (b) =>
      filter === 'Все' ||
      (filter === 'Получены'
        ? b.earned
        : filter === 'Секретные'
          ? b.hint
          : !b.earned && !b.secret),
  );
  return (
    <section class="ach" aria-label="Коллекция достижений">
      <div class="ach-heading" {...swipeBack}>
        <button onClick={back} aria-label={backLabel}>
          <Icon name="caret-left" size={20} />
        </button>
        <h1>Достижения</h1>
        <span>
          {rank.count} / {badges.length}
        </span>
      </div>
      <div class="ol-switch" {...swipe} role="group" aria-label="Раздел достижений">
        <button aria-pressed={!board} onClick={() => showBoard(false)}>
          Коллекция
        </button>
        <button aria-pressed={board} onClick={() => showBoard(true)}>
          <Icon name="sparkle" size={16} /> Олимп
        </button>
      </div>
      {board ? (
        <Olympus
          key={d.username}
          username={d.username}
          collection={() => showBoard(false)}
        />
      ) : !badges.length ? (
        <p>Обнови страницу, чтобы загрузить коллекцию.</p>
      ) : (
        <>
          <div class="ach-rank">
            <Crest />
            <small>Уровень {rank.level}</small>
            <h2>{rank.title}</h2>
            <div class="ach-track">
              <i style={{ width: 100 * rank.progress + '%' }} />
            </div>
            <span>
              {rank.xp} XP{' '}
              {rank.next
                ? ' · ещё ' +
                  (rank.next - rank.xp) +
                  ' до уровня ' +
                  (rank.level + 1)
                : ' · Коллекция собрана'}
            </span>
          </div>
          <div class="ach-tabs" {...filterSwipe} role="group" aria-label="Показать достижения">
            {filters.map((f) => (
              <button
                key={f}
                aria-pressed={filter === f}
                onClick={() => show(f)}
              >
                {f}
              </button>
            ))}
          </div>
          {!visible.length && (
            <p>
              {filter === 'Получены'
                ? 'Пока пусто. Первая отметка «Был» откроет награду.'
                : 'Все открытые испытания пройдены.'}
            </p>
          )}
          {categories.map((category) => {
            const group = visible.filter((b) => b.category === category);
            return (
              group.length > 0 && (
                <section key={category} class="ach-group">
                  <h2>{category}</h2>
                  <div class="ach-grid">
                    {group.map((b) => (
                      <button
                        key={b.id}
                        class="ach-item"
                        aria-haspopup="dialog"
                        onClick={() => choose(b.id)}
                        style={{ '--gem': b.color }}
                        data-earned={!!b.earned}
                      >
                        <Medal badge={b} />
                        <strong>
                          {b.secret
                            ? 'Тайна №' +
                              (badges.filter((x) => x.hint).indexOf(b) + 1)
                            : b.title}
                        </strong>
                        {b.earned ? (
                          <small>
                            <Icon name="check" size={13} /> {b.xp} XP
                          </small>
                        ) : b.secret ? (
                          <small>Подсказка</small>
                        ) : (
                          <small>
                            <span class="ach-track">
                              <i
                                style={{
                                  width: (100 * b.value) / b.goal + '%',
                                }}
                              />
                            </span>
                            {b.value}/{b.goal}
                          </small>
                        )}
                      </button>
                    ))}
                  </div>
                </section>
              )
            );
          })}
        </>
      )}
      {current && (
        <Sheet
          title={current.secret ? 'Секретное достижение' : current.title}
          close={() => choose('')}
        >
          <div class="ach-details" style={{ '--gem': current.color }}>
            <Medal badge={current} />
            <strong>
              {current.tier} · {current.xp} XP
            </strong>
            <p>{current.secret ? current.hint : current.rule}</p>
            {!current.secret && current.subject && (
              <span>
                {d.subjects[current.subject]?.short ?? current.subject}
              </span>
            )}
            {current.earned ? (
              <>
                <blockquote>{current.joke}</blockquote>
                <small>
                  В коллекции с {current.earned.split('-').reverse().join('.')}
                </small>
              </>
            ) : (
              !current.secret && (
                <>
                  <div class="ach-track">
                    <i
                      style={{
                        width: (100 * current.value) / current.goal + '%',
                      }}
                    />
                  </div>
                  <small>
                    {current.value} из {current.goal}
                  </small>
                </>
              )
            )}
            {current.category === 'Изнанка' && (
              <small>
                За всё время в журнале. Автопропуски учитываются. Уважительные и
                уроки без отметок исключены.
              </small>
            )}
          </div>
        </Sheet>
      )}
    </section>
  );
}

export function AwardNotice({ d, open }: { d: Desk | null; open: () => void }) {
  const seen = useRef<Set<string> | null>(null);
  const [fresh, set] = useState<Badge[]>([]);
  useEffect(() => {
    if (!d?.achievements) return;
    const earned = awardsFor(d).filter((b) => b.earned);
    if (seen.current) {
      const added = earned.filter((b) => !seen.current?.has(b.id));
      if (added.length) set(added);
    }
    seen.current = new Set(earned.map((b) => b.id));
  }, [d]);
  useEffect(() => {
    if (!fresh.length) return;
    const timer = setTimeout(() => set([]), 5500);
    return () => clearTimeout(timer);
  }, [fresh]);
  return fresh.length ? (
    <aside class="ach-toast" role="status">
      <button
        onClick={() => {
          set([]);
          open();
        }}
      >
        <Medal badge={fresh[0]} />
        <span>
          <small>
            Получено · +{fresh.reduce((sum, b) => sum + b.xp, 0)} XP
          </small>
          {fresh[0].title}
          {fresh.length > 1 ? ' и ещё ' + (fresh.length - 1) : ''}
        </span>
      </button>
      <button aria-label="Скрыть награду" onClick={() => set([])}>
        <Icon name="x" size={17} />
      </button>
    </aside>
  ) : null;
}
