import { useState, useMemo } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { api, type Entry, type Desk } from './client';
import {
  asPercent,
  shortDay,
  gradesReport,
  honorsPlan,
  initialHonors,
  type Honors,
} from './outlook';
const fmt = (n: number) =>
  n.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
const plural = new Intl.PluralRules('ru');
const fives = (n: number) =>
  n +
  ' ' +
  ({ one: 'пятёрка', few: 'пятёрки', many: 'пятёрок' }[
    plural.select(n) as 'one' | 'few' | 'many'
  ] ?? 'пятёрок');

export function GradeProgress({
  d,
  entries,
  reload,
  addGrade,
  archived = false,
}: {
  d: Desk;
  entries: Entry[];
  reload: () => Promise<void>;
  addGrade: () => void;
  archived?: boolean;
}) {
  const { mean, series, subjects } = useMemo(
    () => gradesReport(entries, d.stats),
    [entries, d.stats],
  );
  const [open, planner] = useState(false);
  const [picked, pick] = useState<number>();
  const selected =
    picked != null && series[picked] ? picked : series.length - 1;
  const row = series[selected];
  const record = d.records.find(
    (r) => r.kind === 'honors' && r.id === 'default',
  );
  const saved = record?.data as Honors | undefined;
  const plan = saved ? honorsPlan(saved) : null;
  const risk = subjects.filter((s) => s.need !== 0);
  const counts = [5, 4, 3, 2].map(
    (grade) => entries.filter((r) => r.data.grade === grade).length,
  );
  return (
    <div class="na-grades gp">
      <div>
        {mean !== null ? (
          <div class="gp-hero">
            <div class="gp-main">
              <span>
                <small>Средний балл</small>
                <strong>{fmt(mean)}</strong>
              </span>
              <button onClick={addGrade} aria-label="Добавить оценку">
                <Icon name="plus" size={20} />
              </button>
            </div>
            <div class="gp-counts">
              {counts.map((n, i) => (
                <div key={i} data-grade={5 - i}>
                  <b>{5 - i}</b>
                  <span>{n}</span>
                </div>
              ))}
            </div>
            {series.length > 1 && (
              <div class="gp-dynamic">
                <div aria-live="polite">
                  <span>Динамика среднего</span>
                  <strong>
                    {shortDay(row.date)} · {fmt(row.mean)}
                  </strong>
                </div>
                <GradeChart series={series} selected={selected} pick={pick} />
                <small>
                  {shortDay(series[0].date)}
                  <span>Всего оценок · {entries.length}</span>
                  {shortDay(series.at(-1)!.date)}
                </small>
              </div>
            )}
            {series.length === 1 && (
              <p>
                {shortDay(row.date)} · Оценок за день — {row.count}. График
                появится после второго дня с оценками.
              </p>
            )}
          </div>
        ) : (
          <section class="gp-hero gp-empty">
            <Icon name="book-open" size={29} />
            <h3>За этот период оценок нет</h3>
            <button onClick={addGrade}>
              <Icon name="plus" size={18} /> Добавить оценку
            </button>
          </section>
        )}
        {entries.some((r) => r.semester_date) && (
          <p class="se-info">Пересдачи учтены по дате первой попытки.</p>
        )}
        {!archived && (
          <button
            class="gp-honors"
            onClick={() => planner(true)}
            aria-haspopup="dialog"
          >
            <span class="gp-seal">
              <Icon name="graduation-cap" size={28} />
            </span>
            <span>
              <strong>Диплом с отличием</strong>
              <small>
                {plan && saved
                  ? plan.blocked
                    ? 'Нужно пересмотреть план'
                    : plan.completed
                      ? 'По введённым данным цель достигнута'
                      : plan.done
                        ? 'Пятёрки · ' + asPercent(plan.current) + ' без ГИА'
                        : 'Рассчитать итоговые оценки'
                  : 'Сколько пятёрок нужно до цели'}
              </small>
            </span>
            <Icon name="caret-right" size={17} />
          </button>
        )}
      </div>
      {subjects.length > 0 && (
        <div class="gp-subjects">
          <h3>По предметам</h3>
          {!archived && (
            <p>
              {risk.length ? 'Ниже цели · ' + risk.length : 'Цели достигнуты'} ·
              По оценкам за выбранный период
            </p>
          )}
          {subjects.map((g) => (
            <details key={g.key}>
              <summary>
                <span>
                  <strong>{d.subjects[g.key]?.short ?? g.key}</strong>
                  <small>
                    {archived
                      ? 'Оценок · ' + g.rows.length
                      : g.need === null
                        ? 'Среднее 5 уже недостижимо'
                        : g.need === 0
                          ? 'Цель ' + g.target + ' достигнута'
                          : 'До ' +
                            g.target +
                            ' · ' +
                            fives(g.need) +
                            ' подряд'}
                  </small>
                </span>
                <b data-low={g.need !== 0}>{fmt(g.average)}</b>
                <Icon name="caret-down" size={16} />
              </summary>
              {g.rows.map((r) => (
                <div class="gp-mark" key={r.id}>
                  <time>{shortDay(String(r.data.date))}</time>
                  <span>{r.data.title}</span>
                  <b data-grade={r.data.grade}>{r.data.grade}</b>
                </div>
              ))}
            </details>
          ))}
          <p>
            Все работы имеют одинаковый вес.
            {!archived && ' Цель берётся из настроек предмета.'}
          </p>
        </div>
      )}
      {open && (
        <Sheet title="Диплом с отличием" close={() => planner(false)}>
          <HonorsEditor
            key={d.username}
            d={d}
            reload={reload}
            record={record}
            close={() => planner(false)}
          />
        </Sheet>
      )}
    </div>
  );
}

function GradeChart({
  series,
  selected,
  pick,
}: {
  series: ReturnType<typeof gradesReport>['series'];
  selected: number;
  pick: (n: number) => void;
}) {
  const n = series.length;
  const x = (i: number) => 6 + (i * 308) / (n - 1);
  const y = (mean: number) => 8 + (5 - mean) * 28;
  const path = series
    .map((p, i) => (i ? 'L' : 'M') + x(i) + ' ' + y(p.mean))
    .join(' ');
  return (
    <div class="gp-chart">
      <svg viewBox="0 0 320 100" aria-hidden="true" preserveAspectRatio="none">
        <defs>
          <linearGradient id="gp-light" x2="0" y2="1">
            <stop stop-color="#f3a4b8" stop-opacity=".42" />
            <stop offset="1" stop-color="#f3a4b8" stop-opacity="0" />
          </linearGradient>
          <linearGradient id="gp-line">
            <stop stop-color="#e589ac" />
            <stop offset=".6" stop-color="#ffebce" />
            <stop offset="1" stop-color="#ffafc8" />
          </linearGradient>
        </defs>
        {[8, 36, 64, 92].map((y) => (
          <path
            key={y}
            d={'M0 ' + y + 'h320'}
            stroke="#ffe0ec23"
            stroke-dasharray="3 5"
          />
        ))}
        <path d={path + 'L314 100H6Z'} fill="url(#gp-light)" />
        <path
          d={path}
          fill="none"
          stroke="url(#gp-line)"
          stroke-width="2.5"
          stroke-linejoin="round"
          stroke-linecap="round"
        />
        {n <= 22 &&
          series.map((v, i) => (
            <circle
              key={v.date}
              cx={x(i)}
              cy={y(v.mean)}
              r="2.7"
              fill="#ffe2e2"
            />
          ))}
        <g style={{ transform: 'translateX(' + x(selected) + 'px)' }}>
          <path d="M0 0V100" stroke="#ffd8dc99" stroke-dasharray="3 4" />
          <circle
            cy={y(series[selected].mean)}
            r="5"
            fill="#fff3e7"
            stroke="#a53b5d"
            stroke-width="2"
          />
        </g>
      </svg>
      <input
        aria-label="Динамика среднего балла"
        type="range"
        min={0}
        max={n - 1}
        step={1}
        value={selected}
        aria-valuetext={
          shortDay(series[selected].date) + ' · ' + fmt(series[selected].mean)
        }
        onInput={(e) => pick(e.currentTarget.valueAsNumber)}
      />
    </div>
  );
}

function HonorsEditor({
  d,
  record,
  reload,
  close,
}: {
  d: Desk;
  record?: Entry;
  reload: () => Promise<void>;
  close: () => void;
}) {
  const [model, change] = useState<Honors>(() =>
    record ? (record.data as Honors) : initialHonors,
  );
  const [version] = useState(record?.version ?? 0);
  const [busy, work] = useState(false);
  const [error, fail] = useState('');
  const [written, stored] = useState(false);
  const plan = honorsPlan(model);
  const caption = !plan.total
    ? 'Введи итоговые оценки'
    : !model.gia
      ? 'Укажи число оценок ГИА'
      : !plan.done && !model.left
        ? 'Укажи остальные итоги'
        : model.gia_status === 'other'
          ? 'Для отличия нужна пятёрка за каждое испытание ГИА'
          : model.lower
            ? 'Сначала исправь оценки ниже четырёх'
            : plan.fix
              ? 'Не хватает пятёрок даже при отличных результатах. Нужно исправить оценок · ' +
                plan.fix
              : plan.completed
                ? 'По введённым данным условия выполнены'
                : model.left
                  ? plan.need
                    ? 'Нужно ' +
                      fives(plan.need) +
                      ' из ' +
                      model.left +
                      ' оставшихся оценок'
                    : 'По оставшимся предметам хватит четвёрок'
                  : 'Осталось сдать ГИА на отлично';
  const fields: [keyof Omit<Honors, 'gia_status'>, string][] = [
    ['fives', 'Пятёрок'],
    ['fours', 'Четвёрок'],
    ['lower', 'Ниже 4'],
    ['left', 'Ещё нет оценки'],
    ['gia', 'Испытаний ГИА'],
  ];
  async function save() {
    if (busy) return;
    work(true);
    fail('');
    try {
      if (!written) {
        await api('changes', {
          username: d.username,
          changes: [{ kind: 'honors', id: 'default', version, data: model }],
        });
        stored(true);
      }
      await reload();
      close();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <form
      class="gp-form"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <div class="gp-preview" role="status">
        <small>Цель · не менее 75% пятёрок</small>
        <h3>{caption}</h3>
        {plan.total > 0 && model.gia > 0 && (
          <>
            <p>
              Минимум пятёрок с ГИА · {plan.threshold} из {plan.total}
            </p>
            {!plan.blocked && model.left > 0 && (
              <p>Можно получить четвёрок · {plan.allowable}</p>
            )}
            {plan.best !== null && !plan.completed && (
              <p>Максимальная доля пятёрок · {asPercent(plan.best)}</p>
            )}
          </>
        )}
      </div>
      <p>
        Укажи количество оценок из приложения к диплому СПО за всё обучение.
        Исключи зачёты и ГИА. Текущие оценки сюда не попадают.
      </p>
      <fieldset disabled={busy || written}>
        {fields.map(([key, label]) => (
          <label key={key}>
            {label}
            <input
              type="number"
              min="0"
              max={key === 'gia' ? 99 : 999}
              step="1"
              inputMode="numeric"
              name={key}
              required
              value={model[key]}
              onFocus={(e) => e.currentTarget.select()}
              onInput={(e) => {
                const n = e.currentTarget.valueAsNumber;
                change({
                  ...model,
                  [key]: Number.isFinite(n)
                    ? Math.min(
                        key === 'gia' ? 99 : 999,
                        Math.max(0, Math.trunc(n)),
                      )
                    : 0,
                  ...(key === 'gia' && !n
                    ? { gia_status: 'pending' as const }
                    : {}),
                });
              }}
            />
          </label>
        ))}
        <label>
          Результат ГИА
          <select
            name="gia_status"
            value={model.gia_status}
            disabled={!model.gia}
            onChange={(e) =>
              change({
                ...model,
                gia_status: e.currentTarget.value as Honors['gia_status'],
              })
            }
          >
            <option value="pending">Ещё впереди</option>
            <option value="excellent">Только 5</option>
            <option value="other">Есть ниже 5</option>
          </select>
        </label>
      </fieldset>
      <p>
        ГИА указана отдельно. Для отличия нужны пятёрки за все её испытания.
        Остальные итоговые должны быть не ниже четырёх. Расчёт предварительный,
        по п. 14 приказа Минпросвещения № 906.
      </p>
      {error && (
        <p role="alert">
          {written ? 'План сохранён. ' : ''}
          {error}
        </p>
      )}
      <button type="submit" class="gp-save" disabled={busy}>
        {busy
          ? 'Сохраняю…'
          : written
            ? 'Обновить данные'
            : 'Сохранить личный план'}
      </button>
    </form>
  );
}
