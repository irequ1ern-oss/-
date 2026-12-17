import { useEffect, useState } from 'preact/hooks';
import { points } from '../../data/awards.json';
import { Icon } from '../ui/Icon';
import { api } from './client';
import { Avatar, type Person } from './Profile';
import { Sheet } from './Sheet';
import { definitions, levelFromXP } from './awards';
import {
  standings,
  contests,
  groups,
  format,
  type Category,
  type Scores,
} from './standings';
import './olympus.css';

type Player = Scores & Omit<Person, 'bio'>;
type Board = {
  username: string;
  period?: string;
  players: Player[];
  own?: Scores;
  shared?: boolean;
};
type Props = { username: string; collection: () => void };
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

export function Olympus(props: Props) {
  const [category, choose] = useState<Category>('awards');
  const [period, range] = useState(28);
  const [index, select] = useState(0);
  const dated = category !== 'awards' && category !== 'tasks';
  return (
    <section class="ol" data-group={category} aria-label="Рейтинг игроков">
      <div role="group" aria-label="Раздел рейтинга" class="ol-categories">
        {groups.map(([key, label]) => (
          <button
            key={key}
            aria-pressed={category === key}
            onClick={() => {
              choose(key);
              select(0);
            }}
          >
            {label}
          </button>
        ))}
      </div>
      <Ranking
        key={category + period}
        {...props}
        category={category}
        days={dated ? period : 0}
        index={index}
        select={select}
        range={dated ? range : undefined}
      />
    </section>
  );
}

function Ranking({
  username,
  collection,
  category,
  days,
  index,
  select,
  range,
}: Props & {
  category: Category;
  days: number;
  index: number;
  select: (n: number) => void;
  range?: (n: number) => void;
}) {
  const study = category !== 'awards';
  const modes = contests[category];
  const [metric, , heading, rule] = modes[index];
  const section = groups.find(([key]) => key === category)![1];
  const [sharing, configure] = useState(false);
  const [saving, save] = useState(false);
  const [problem, warn] = useState('');
  const endpoint = study
    ? 'leaderboard/study?category=' + category + '&days=' + days
    : 'leaderboard';
  const [data, set] = useState<Board>();
  const [error, fail] = useState('');
  const [busy, loading] = useState(true);
  const [revision, refresh] = useState(0);
  const [dialog, open] = useState<string | null>(null);
  useEffect(() => {
    const c = new AbortController();
    loading(true);
    fail('');
    api<Board>(endpoint, undefined, c.signal)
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
  }, [username, revision, endpoint]);
  const players = data?.players ?? [];
  const rows = standings(players, metric);
  const own = rows.find((p) => p.username === username);

  const score = study ? data?.own?.[metric] : (own?.[metric] ?? 0);
  const ahead = own ? rows[own.rank - 2] : undefined;
  const month = data?.period
    ? new Date(data.period + '-01T12:00:00').toLocaleDateString('ru-RU', {
        month: 'long',
      })
    : '';
  const title = metric === 'month' && month ? 'Опыт за ' + month : heading;
  const inspected = players.find((p) => p.username === dialog);
  const neutral =
    category === 'absences' ||
    metric === 'twos' ||
    (metric === 'rate' && score === 0);
  const caption = neutral
    ? 'По убыванию · без начисления XP'
    : own?.rank === 1
      ? rows[1]?.rank === 1
        ? 'Делишь первое место'
        : 'Ты на вершине'
      : ahead && score != null
        ? 'До ' +
          ahead.rank +
          '-го места · ' +
          (metric === 'rate'
            ? (ahead[metric]! - score).toLocaleString('ru-RU', {
                maximumFractionDigits: 1,
              }) + ' п. п.'
            : format(ahead[metric]! - score, metric))
        : '';
  const rankings = inspected?.xp != null ? levelFromXP(inspected.xp) : null;
  async function share() {
    save(true);
    warn('');
    try {
      await api('leaderboard/sharing', {
        username,
        category,
        enabled: !data?.shared,
      });
      set(undefined);
      configure(false);
      refresh((v) => v + 1);
    } catch (e) {
      warn((e as Error).message);
    } finally {
      save(false);
    }
  }
  return (
    <>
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
        {modes.map(([key, label], i) => (
          <button
            key={key}
            aria-pressed={metric === key}
            onClick={() => select(i)}
          >
            {label}
          </button>
        ))}
      </div>

      {study && (
        <div class="ol-controls">
          {range ? (
            <select
              aria-label="Период рейтинга"
              value={days}
              onChange={(e) => range(Number(e.currentTarget.value))}
            >
              <option value="7">7 дней</option>
              <option value="28">28 дней</option>
              <option value="90">90 дней</option>
              <option value="0">Всё время</option>
            </select>
          ) : (
            <span>Всё время</span>
          )}
          <button
            disabled={busy || !data}
            aria-haspopup="dialog"
            data-shared={!!data?.shared}
            onClick={() => {
              configure(true);
              warn('');
            }}
          >
            {data?.shared ? 'Участвую' : 'Участвовать'}{' '}
            <Icon name="caret-right" size={14} />
          </button>
        </div>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          <button onClick={() => refresh(revision + 1)}>Повторить</button>
        </p>
      )}
      {!data && busy && <p role="status">Собираю рейтинг…</p>}

      {data && study && !rows.length && (
        <div class="ol-no-results">
          <h3>
            {data.players.length ? 'Пока нет результатов' : 'Зачёт открыт'}
          </h3>
          <p>{rule}</p>
        </div>
      )}
      {data && !study && !rows.length && (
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
      )}
      {data && rows.length > 0 && (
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
      )}
      {data && (study || rows.length > 0) && (
        <div class="ol-self" aria-live="polite">
          <span>
            {own
              ? 'Моё место · №' + own.rank
              : study && !data.shared
                ? 'Только для меня'
                : 'Пока без места'}
          </span>
          <b>{format(score, metric)}</b>
          <small>
            {own
              ? caption
              : !study
                ? metric === 'legends'
                  ? 'Нужна первая легендарная награда'
                  : metric === 'month'
                    ? 'Открой награду в этом месяце'
                    : 'Открой первую награду'
                : score == null
                  ? metric === 'mean'
                    ? 'Нужно минимум 3 оценки'
                    : 'Нужно минимум 5 учтённых уроков'
                  : !data.shared
                    ? 'Включи участие, чтобы сравнить результат'
                    : 'Пока нет результата для зачёта'}
          </small>
        </div>
      )}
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

      {sharing && (
        <Sheet title={'Участие · ' + section} close={() => configure(false)}>
          <p>
            {data?.shared
              ? 'Скрыть свои результаты в этом разделе? Они исчезнут из общего рейтинга после обновления.'
              : 'Участникам NYX будут видны твой ник, тег, аватар и эти четыре показателя за все доступные периоды.'}
          </p>
          {!data?.shared && category === 'journal' && (
            <p>
              По проценту посещаемости и числу посещённых уроков можно оценить
              количество пропусков.
            </p>
          )}
          <div class="ol-detail">
            <dl>
              {modes.map(([key, , label]) => (
                <div key={key}>
                  <dt>{label}</dt>
                  <dd>{format(data?.own?.[key], key)}</dd>
                </div>
              ))}
            </dl>
          </div>
          <p>
            {days
              ? 'Показаны последние ' + days + ' дней. '
              : 'Показаны данные за всё время. '}
            Остальные разделы настраиваются отдельно.
          </p>
          {problem && <p role="alert">{problem}</p>}
          <button class="primary" disabled={saving} onClick={share}>
            {saving
              ? 'Сохраняю…'
              : data?.shared
                ? 'Скрыть результаты'
                : 'Показывать результаты'}
          </button>
        </Sheet>
      )}
      {dialog === '' && study && (
        <Sheet title={title} close={() => open(null)}>
          <p>{rule}</p>
          <p>
            {category === 'tasks'
              ? 'Задачи считаются за всё время. Личные дела и напоминания исключены.'
              : 'Период заканчивается сегодня по Москве. Будущие даты и отметки с конфликтами расписания исключены.'}
          </p>
          <p>
            Места идут по убыванию. Одинаковые результаты делят место. Ноль
            учитывается только для процента посещаемости. Учебные зачёты не дают
            XP.
          </p>
          <p>
            Включить и отключить показ четырёх показателей раздела можно кнопкой
            участия. Содержимое записей остаётся личным.
          </p>
        </Sheet>
      )}
      {dialog === '' && !study && (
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
            Участие в учебных зачётах включается отдельно для каждого раздела.
          </p>
        </Sheet>
      )}
      {inspected && (
        <Sheet title="Результаты игрока" close={() => open(null)}>
          <div class="ol-detail">
            <Avatar person={inspected} />
            <h3>{inspected.nickname || inspected.username}</h3>
            <span>@{inspected.username}</span>
            <p>
              {rankings
                ? 'Уровень ' + rankings.level + ' · ' + rankings.title
                : section + ' · ' + (days ? days + ' дн.' : 'всё время')}
            </p>
            <dl>
              {modes.map(([key, , label]) => (
                <div key={key}>
                  <dt>{key === 'month' ? 'Опыт за ' + month : label}</dt>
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
    </>
  );
}
