import { useEffect, useState } from 'preact/hooks';
import { points } from '../../data/awards.json';
import { Icon } from '../ui/Icon';
import { api } from './client';
import { Avatar, type Person } from './Profile';
import { Sheet } from './Sheet';
import { definitions, levelFromXP } from './awards';
import { standings, type Metric, type Scores } from './standings';
import './olympus.css';

type Player = Scores & Omit<Person, 'bio'>;
type Board = { username: string; period: string; players: Player[] };
const modes: [Metric, string][] = [
  ['xp', 'Опыт'],
  ['month', 'За месяц'],
  ['count', 'Награды'],
  ['legends', 'Легенды'],
];
const format = (score: number, key: Metric) =>
  score.toLocaleString('ru-RU') +
  (key === 'month' || key === 'xp' ? ' XP' : '');
const legendCount = definitions.filter((b) => b.tier === 'Легендарное').length;

function Crown() {
  return (
    <svg class="ol-crown" viewBox="0 0 42 27" aria-hidden="true">
      <path
        d="M5 8 14 15 21 3 28 15 37 8 33 21H9Z"
        fill="currentColor"
        opacity=".22"
      />
      <path
        d="M5 8 14 15 21 3 28 15 37 8 33 21H9ZM10 24H32"
        stroke="currentColor"
        stroke-width="1.6"
        stroke-linejoin="round"
        fill="none"
      />
      <path d="M21 11 23 15 21 18 19 15Z" fill="currentColor" />
    </svg>
  );
}

export function Olympus({
  username,
  collection,
}: {
  username: string;
  collection: () => void;
}) {
  const [metric, select] = useState<Metric>('xp');
  const [data, set] = useState<Board>();
  const [error, fail] = useState('');
  const [busy, loading] = useState(true);
  const [revision, refresh] = useState(0);
  const [dialog, open] = useState<string | null>(null);
  useEffect(() => {
    const c = new AbortController();
    loading(true);
    fail('');
    api<Board>('leaderboard', undefined, c.signal)
      .then((result) => {
        if (c.signal.aborted) return;
        if (result.username !== username) {
          window.dispatchEvent(new Event('session-ended'));
          return;
        }
        set(result);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      })
      .finally(() => {
        if (!c.signal.aborted) loading(false);
      });
    return () => c.abort();
  }, [username, revision]);
  const players = data?.players ?? [];
  const rows = standings(players, metric);
  const own = rows.find((p) => p.username === username);
  const score = own?.[metric] ?? 0;
  const ahead = rows[own ? own.rank - 2 : rows.length - 1];
  const month = data
    ? new Date(data.period + '-01T12:00:00').toLocaleDateString('ru-RU', {
        month: 'long',
      })
    : '';
  const title = {
    xp: 'Общий опыт',
    month: 'Опыт за ' + month,
    count: 'Всего наград',
    legends: 'Легендарные награды',
  }[metric];
  const inspected = players.find((p) => p.username === dialog);
  const caption =
    own?.rank === 1
      ? rows[1]?.rank === 1
        ? 'Делишь первое место'
        : 'Ты на вершине'
      : ahead
        ? 'До ' +
          ahead.rank +
          '-го места · ' +
          format(ahead[metric] - score, metric)
        : '';
  const rankings = inspected ? levelFromXP(inspected.xp) : null;
  return (
    <section class="ol" aria-label="Рейтинг игроков">
      <div class="ol-head">
        <button aria-label="Как устроен рейтинг" onClick={() => open('')}>
          <Icon name="info" size={20} />
        </button>
        <h2>{title}</h2>
        <button
          aria-label="Обновить рейтинг"
          onClick={() => refresh(revision + 1)}
          disabled={busy}
        >
          <Icon name="arrows-clockwise" size={19} />
        </button>
      </div>
      <div class="ol-modes" role="group" aria-label="Зачёт">
        {modes.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={metric === key}
            onClick={() => select(key)}
          >
            {label}
          </button>
        ))}
      </div>
      {error && (
        <p role="alert">
          {error}{' '}
          <button onClick={() => refresh(revision + 1)}>Повторить</button>
        </p>
      )}
      {!data && busy && <p role="status">Собираю рейтинг…</p>}
      {data &&
        (!rows.length ? (
          <div class="ol-empty">
            <Crown />
            <h3>
              {metric === 'legends'
                ? 'Легенд пока нет'
                : metric === 'month'
                  ? 'Новый месяц начался'
                  : 'Олимп ждёт первого игрока'}
            </h3>
            <p>
              {metric === 'legends'
                ? 'Открой легендарную награду, чтобы занять первое место.'
                : 'Первая полученная награда откроет зачёт.'}
            </p>
            <button onClick={collection}>
              К достижениям <Icon name="caret-right" size={16} />
            </button>
          </div>
        ) : (
          <>
            <div key={metric} class="ol-stage">
              {rows.slice(0, 3).map((p, i) => (
                <button
                  class="ol-winner"
                  key={p.username}
                  data-rank={p.rank}
                  style={{
                    order:
                      i === 0 && rows[1]?.rank !== 1
                        ? 1
                        : i === 1 && p.rank !== 1
                          ? 0
                          : i + 1,
                  }}
                  onClick={() => open(p.username)}
                  aria-haspopup="dialog"
                >
                  {p.rank === 1 && <Crown />}
                  <Avatar person={p} />
                  <strong>{p.nickname || p.username}</strong>
                  <small>
                    {p.username === username ? 'Это ты' : '@' + p.username}
                  </small>
                  <b>{format(p[metric], metric)}</b>
                  <span class="ol-step" aria-label={p.rank + ' место'}>
                    {p.rank}
                  </span>
                </button>
              ))}
            </div>
            <div class="ol-self" aria-live="polite">
              <span>{own ? 'Моё место · №' + own.rank : 'Пока без места'}</span>
              <b>{format(score, metric)}</b>
              <small>
                {!own
                  ? metric === 'legends'
                    ? 'Нужна первая легендарная награда'
                    : metric === 'month'
                      ? 'Открой награду в этом месяце'
                      : 'Открой первую награду'
                  : caption}
              </small>
            </div>
            {rows.length > 3 && (
              <div class="ol-list">
                {rows.slice(3).map((p) => (
                  <button
                    key={p.username}
                    data-self={p.username === username}
                    onClick={() => open(p.username)}
                    aria-haspopup="dialog"
                  >
                    <span>{p.rank}</span>
                    <Avatar person={p} />
                    <span>
                      <strong>{p.nickname || p.username}</strong>
                      <small>@{p.username}</small>
                    </span>
                    <b>{format(p[metric], metric)}</b>
                    <Icon name="caret-right" size={15} />
                  </button>
                ))}
              </div>
            )}
          </>
        ))}
      {dialog === '' && (
        <Sheet title="Правила Олимпа" close={() => open(null)}>
          <p>
            В рейтинг попадают участники NYX с первой полученной наградой.
            Равный результат даёт одинаковое место. Нулевые результаты остаются
            вне зачёта.
          </p>
          <p>
            За лёгкую награду дают {points.Лёгкое} XP, за редкую —{' '}
            {points.Редкое}, за эпическую — {points.Эпическое}, за легендарную —{' '}
            {points.Легендарное}. Каждая засчитывается один раз.
          </p>
          <p>
            Месячный зачёт начинается первого числа по Москве. В него идёт опыт
            за новые награды. Общий опыт сохраняется.
          </p>
          <p>
            Другие игроки видят твой ник, тег, аватар и суммарные результаты.
            Состав коллекции и учебные записи видишь только ты.
          </p>
        </Sheet>
      )}
      {inspected && rankings && (
        <Sheet title="Результаты игрока" close={() => open(null)}>
          <div class="ol-detail">
            <Avatar person={inspected} />
            <h3>{inspected.nickname || inspected.username}</h3>
            <span>@{inspected.username}</span>
            <p>
              Уровень {rankings.level} · {rankings.title}
            </p>
            <dl>
              {modes.map(([key]) => (
                <div key={key}>
                  <dt>
                    {
                      {
                        xp: 'Общий опыт',
                        month: 'Опыт за ' + month,
                        count: 'Награды',
                        legends: 'Легендарные',
                      }[key]
                    }
                  </dt>
                  <dd>
                    {format(inspected[key], key)}
                    {key === 'count'
                      ? ' / ' + definitions.length
                      : key === 'legends'
                        ? ' / ' + legendCount
                        : ''}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        </Sheet>
      )}
    </section>
  );
}
