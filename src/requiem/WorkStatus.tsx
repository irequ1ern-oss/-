import type { Entry, Desk } from './client';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import {
  type Stage,
  steps,
  stages,
  stageOf,
  deadline,
  bySubject,
  progress,
  workSummary,
} from './progress';

export function StepOptions({
  value,
  choose,
  disabled,
  busy,
}: {
  value: Stage;
  choose: (s: Stage) => void;
  disabled?: boolean;
  busy?: boolean;
}) {
  return (
    <div class="pw-steps" role="group" aria-label="Статус работы">
      {stages.map((step) => (
        <button
          type="button"
          key={step}
          disabled={busy || (disabled && step === 'submitted')}
          aria-pressed={step === value}
          data-step={step}
          onClick={() => choose(step)}
        >
          <i />
          {steps[step]}
          {step === value && <Icon name="check" size={18} />}
        </button>
      ))}
    </div>
  );
}
export function StepTitle({ row }: { row: Entry }) {
  return (
    <span data-step={stageOf(row.data)} class="pw-step">
      <i />
      {steps[stageOf(row.data)]}
    </span>
  );
}
export function WorkSummary({
  tasks,
  open,
}: {
  tasks: Entry[];
  open: () => void;
}) {
  const { count, total, percent } = progress(tasks);
  return (
    <button
      class="pw-summary"
      onClick={open}
      aria-label={
        total
          ? 'Работы по предметам · Сдано ' + count.submitted + ' из ' + total
          : 'Работы по предметам'
      }
    >
      <svg viewBox="0 0 70 70" width="60" height="60" aria-hidden="true">
        <circle
          cx="35"
          cy="35"
          r="29"
          stroke="#ffeaff1f"
          fill="none"
          stroke-width="5"
        />
        <circle
          class="pw-arc"
          cx="35"
          cy="35"
          r="29"
          pathLength={100}
          stroke="#ffc3db"
          stroke-linecap="round"
          fill="none"
          stroke-width="5"
          stroke-dasharray={percent + ' 100'}
          transform="rotate(-90 35 35)"
          opacity={percent ? 1 : 0}
        />
        <text
          x="35"
          y="40"
          fill="currentColor"
          text-anchor="middle"
          font-size="16"
        >
          {percent}%
        </text>
      </svg>
      <span>
        <b>По предметам</b>
        <small>
          {total
            ? 'Сдано ' + count.submitted + ' из ' + total
            : 'Сроки и прогресс'}
          {count.revise > 0 && ' · Исправить ' + count.revise}
        </small>
      </span>
      <Icon name="caret-right" size={18} />
    </button>
  );
}
export function WorkOverview({
  d,
  tasks,
  close,
  pick,
}: {
  d: Desk;
  tasks: Entry[];
  close: () => void;
  pick: (subject: string | null, stage: Stage | null) => void;
}) {
  const { count } = progress(tasks);
  return (
    <Sheet title="Работы по предметам" close={close} back>
      <div class="pw-board">
        <div class="pw-legend">
          {stages.map((s) => (
            <button
              data-step={s}
              onClick={() => pick(null, s)}
              disabled={!count[s]}
            >
              <i />
              {steps[s]} <strong>{count[s]}</strong>
            </button>
          ))}
        </div>
        {bySubject(tasks).map((g) => (
          <button key={g.id} class="pw-group" onClick={() => pick(g.id, null)}>
            <span>
              <b>{d.subjects[g.id]?.short || 'Без предмета'}</b>
              <small>
                Сдано {g.count.submitted} из {g.total}
              </small>
              <Icon name="caret-right" size={16} />
            </span>
            <span class="pw-bar">
              {(
                [
                  'submitted',
                  'defense',
                  'ready',
                  'doing',
                  'revise',
                  'todo',
                ] as Stage[]
              ).map(
                (s) =>
                  g.count[s] > 0 && (
                    <i data-step={s} style={{ flex: g.count[s] }} />
                  ),
              )}
            </span>
            <span class="pw-caption">
              {g.due ? (
                <span class={g.due < d.today ? 'nt-late' : ''}>
                  {deadline(g.due, d.today)}
                </span>
              ) : (
                <span>Всё сдано</span>
              )}
              {g.count.defense > 0 && (
                <span data-step="defense">К защите · {g.count.defense}</span>
              )}
              {g.count.revise > 0 && (
                <span data-step="revise">Исправить · {g.count.revise}</span>
              )}
              {g.count.ready > 0 && (
                <span data-step="ready">Готово · {g.count.ready}</span>
              )}
            </span>
          </button>
        ))}
        {!tasks.length && (
          <p>
            Добавь задачу и выбери предмет. Здесь появятся сроки и прогресс.
          </p>
        )}
      </div>
    </Sheet>
  );
}
export function WorkMeter({ rows }: { rows: Entry[] }) {
  const m = workSummary(rows);
  if (!m.total) return null;
  return (
    <div class="wk-meter" role="group" aria-label="Прогресс по предмету">
      <div>
        <span>
          Сдано <b>{m.submitted}</b>
        </span>
        <span>
          Готово <b>{m.ready}</b>
        </span>
        <span>
          Осталось <b>{m.left}</b>
        </span>
      </div>
      <div class="wk-track" aria-hidden="true">
        <i style={{ width: (100 * m.submitted) / m.total + '%' }} />
        <i style={{ width: (100 * m.ready) / m.total + '%' }} />
      </div>
    </div>
  );
}
