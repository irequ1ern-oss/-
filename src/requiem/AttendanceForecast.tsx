import { useState } from 'preact/hooks';
import type { Stat } from './client';
import { attendanceProjection, currentMargin } from './attendanceProjection';

const percent = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('ru-RU') + '%';
const forms = new Intl.PluralRules('ru');
export function units(n: number, stat: Stat) {
  const minute = stat.unit === 'мин';
  const unit = forms.select(n);
  return (
    n +
    ' ' +
    (minute
      ? unit === 'one'
        ? 'минута'
        : unit === 'few'
          ? 'минуты'
          : 'минут'
      : unit === 'one'
        ? 'урок'
        : unit === 'few'
          ? 'урока'
          : 'уроков')
  );
}

function Margin({ stat }: { stat: Stat }) {
  const safety = stat.safety ?? 0;
  const m = currentMargin(stat.attended, stat.total, stat.target, safety);
  return (
    <section
      class="sv-margin"
      data-ok={m.kind === 'reserve' || m.kind === 'unlimited'}
    >
      <div>
        <span>
          По журналу <b>{percent(stat.percent)}</b>
        </span>
        <span>
          Цель <b>{stat.target}%</b>
        </span>
      </div>
      <div class="nt-meter" aria-hidden="true">
        <i style={{ transform: 'scaleX(' + (stat.percent ?? 0) / 100 + ')' }} />
        <em style={{ left: stat.target + '%' }} />
      </div>
      {m.kind === 'empty' && <strong>Пока нет отметок</strong>}
      {m.kind === 'unreachable' && (
        <strong>С текущими отметками достичь 100% уже не получится.</strong>
      )}
      {m.kind === 'unlimited' && (
        <strong>Цель 0% не ограничивает пропуски.</strong>
      )}
      {m.kind === 'recovery' && (
        <strong>До цели · {units(m.needed, stat)} подряд без пропусков</strong>
      )}
      {m.kind === 'reserve' && (
        <strong>Запас сейчас · {units(m.available, stat)}</strong>
      )}
      {stat.total > 0 && (
        <small>
          Зачтено {stat.attended} из {stat.total}
          {stat.unit === 'мин' ? ' мин' : ''}.
          {m.kind === 'reserve' && safety > 0
            ? ' На непредвиденное отложено ' +
              Math.min(safety, m.untilGoal) +
              '.'
            : ''}
        </small>
      )}
    </section>
  );
}

// X = missed units, Y = final percentage. The native slider retains fine control
// even when a long minute-based scenario is sampled to fit a small screen.
function Scenarios({
  stat,
  n,
  missed,
  change,
  rate,
}: {
  stat: Stat;
  n: number;
  missed: number;
  change: (n: number) => void;
  rate: number;
}) {
  const steps = Math.min(n, 24);
  const value = missed / n;
  const bars = Array.from({ length: steps + 1 }, (_, i) =>
    Math.round((i * n) / steps),
  );
  const total = stat.total + n;
  return (
    <>
      <div class="sv-sim">
        <div class="sv-plot" aria-hidden="true">
          {bars.map((m) => {
            const credited = stat.attended + n - m;
            return (
              <i
                key={m}
                data-good={100 * credited >= stat.target * total}
                style={{
                  left: (100 * m) / n + '%',
                  height: (100 * credited) / total + '%',
                  width: Math.min(7, 55 / steps) + '%',
                }}
              />
            );
          })}
          <s style={{ bottom: stat.target + '%' }} />
          <b style={{ left: value * 100 + '%', height: rate + '%' }} />
        </div>
        <input
          aria-label="Пропустить в сценарии"
          type="range"
          min="0"
          max={n}
          step="1"
          value={missed}
          aria-valuetext={
            units(missed, stat) + ' из ' + n + ', итог ' + percent(rate)
          }
          onInput={(e) => change(Number(e.currentTarget.value))}
        />
      </div>
      <div class="sv-limits">
        <span>0</span>
        <strong>Пропуски · {units(missed, stat)}</strong>
        <span>{n}</span>
      </div>
    </>
  );
}

export function AttendanceForecast({
  stat,
  edit,
}: {
  stat: Stat;
  edit: () => void;
}) {
  const [remaining, setRemaining] = useState(stat.remaining?.toString() ?? '');
  const [missed, setMissed] = useState(0);
  const n = Number(remaining);
  const valid =
    remaining.trim() !== '' && Number.isInteger(n) && n >= 0 && n <= 5000;
  const simulated = valid ? Math.min(n, missed) : 0;
  const emergency = stat.safety ?? 0;
  const model = valid
    ? attendanceProjection(
        stat.attended,
        stat.total,
        n,
        simulated,
        stat.target,
        emergency,
      )
    : null;
  const unit = stat.unit === 'мин' ? 'минут' : 'уроков';
  function amount(v: string) {
    setRemaining(v);
    setMissed(0);
  }
  return (
    <div class="attendance-budget" tabIndex={-1}>
      <Margin stat={stat} />
      <button class="sv-rules" onClick={edit}>
        Правила и цель по предмету
      </button>
      <h3>Прогноз до конца семестра</h3>
      <label>
        Сколько {unit} осталось
        <input
          type="number"
          min="0"
          max="5000"
          step="1"
          inputMode="numeric"
          placeholder="По твоей оценке"
          value={remaining}
          onInput={(e) => amount(e.currentTarget.value)}
        />
      </label>
      {!valid &&
        (remaining === '' ? (
          <>
            <div class="sv-quick">
              {(stat.unit === 'мин' ? [45, 225, 450] : [5, 10, 20]).map((x) => (
                <button key={x} onClick={() => amount(String(x))}>
                  {x}
                  {stat.unit === 'мин' ? ' мин' : ' ур.'}
                </button>
              ))}
            </div>
            <p>Укажи остаток по расписанию или выбери число для примера.</p>
          </>
        ) : (
          <p role="alert">Введи целое число от 0 до 5000.</p>
        ))}
      {model && (
        <>
          <div
            class="projected-rate"
            data-below={model.reachesTarget === false}
            aria-live="polite"
          >
            <strong>{percent(model.percent)}</strong>
            <span>
              {model.reachesTarget === null
                ? 'Пока нет уроков для прогноза'
                : model.reachesTarget
                  ? 'Прогноз достигает цели'
                  : 'Прогноз ниже цели'}
            </span>
          </div>
          {n > 0 && model.percent != null && (
            <>
              <Scenarios
                stat={stat}
                n={n}
                missed={simulated}
                change={setMissed}
                rate={model.percent}
              />
              <div class="sv-quick">
                <button
                  aria-pressed={simulated === 0}
                  onClick={() => setMissed(0)}
                >
                  Без пропусков
                </button>
                {model.available > 0 && model.available < n && (
                  <button
                    aria-pressed={simulated === model.available}
                    onClick={() => setMissed(model.available)}
                  >
                    С запасом
                  </button>
                )}
                <button
                  aria-pressed={simulated === n}
                  onClick={() => setMissed(n)}
                >
                  Все
                </button>
              </div>
            </>
          )}
          {model.attainable === true && n > 0 && (
            <p>
              Нужно посетить {model.required} из {n}. Резерв пропусков с учётом
              запаса на непредвиденное ({emergency}) ·{' '}
              <b>{units(model.available, stat)}</b>.
            </p>
          )}
          {model.attainable === false && (
            <p>
              Максимум за семестр · {percent(model.maximum)}. Даже с полным
              посещением до цели не хватает {units(model.shortBy, stat)}.
            </p>
          )}
          {model.reachesTarget && simulated > model.available && (
            <p>Этот вариант расходует запас на непредвиденное.</p>
          )}
        </>
      )}
      <small>
        Остальные занятия считаются посещёнными. Прогноз не меняет журнал.
      </small>
    </div>
  );
}
