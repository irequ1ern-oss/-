import { useState } from 'preact/hooks';
import type { Stat } from './client';
import { attendanceProjection } from './attendanceProjection';

const percent = (n: number | null) =>
  n === null ? '—' : n.toLocaleString('ru-RU') + '%';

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
  return (
    <div class="attendance-budget">
      <p>
        По журналу на сегодня <strong>{percent(stat.percent)}</strong> · зачтено{' '}
        {stat.attended} из {stat.total}. Личная цель {stat.target}%.
      </p>
      <button onClick={edit}>Правила и цель по предмету</button>
      <h3>Прогноз до конца семестра</h3>
      <label>
        Сколько {unit} осталось
        <input
          type="number"
          min="0"
          max="5000"
          step="1"
          inputMode="numeric"
          value={remaining}
          onInput={(e) => {
            setRemaining(e.currentTarget.value);
            setMissed(0);
          }}
        />
      </label>
      {!valid && (
        <p>
          {remaining === ''
            ? 'Введи предполагаемый остаток по расписанию, чтобы увидеть прогноз.'
            : 'Допустимо целое число от 0 до 5000.'}
        </p>
      )}
      {model && (
        <>
          <label>
            Пропустить в сценарии · {simulated} {unit}
            <input
              aria-label="Пропустить в сценарии"
              type="range"
              min="0"
              max={n}
              step="1"
              disabled={n === 0}
              value={simulated}
              onInput={(e) => setMissed(Number(e.currentTarget.value))}
            />
          </label>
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
          {model.percent != null && (
            <div class="nt-meter" aria-hidden="true">
              <i
                style={{
                  transform: 'scaleX(' + (model.maximum ?? 0) / 100 + ')',
                }}
              />
              <i style={{ transform: 'scaleX(' + model.percent / 100 + ')' }} />
              <em style={{ left: stat.target + '%' }} />
            </div>
          )}
          {model.attainable === true && (
            <p>
              До цели нужно посетить ещё {model.required} из {n}. Резерв
              пропусков с учётом запаса на непредвиденное ({emergency}) ·{' '}
              <b>{model.available}</b> {unit}.
            </p>
          )}
          {model.attainable === false && (
            <p>
              Даже если посетить всё оставшееся, максимум составит{' '}
              {percent(model.maximum)}. До цели не хватает {model.shortBy}{' '}
              {unit} посещения за весь период.
            </p>
          )}
          {model.reachesTarget && simulated > model.available && (
            <p>Этот вариант расходует запас на непредвиденное.</p>
          )}
        </>
      )}
      <small>
        Сценарий предполагает посещение всех остальных занятий. Изменения здесь
        действуют только в прогнозе.
      </small>
    </div>
  );
}
