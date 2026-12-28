import { useState, useEffect, useRef } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { LastPair } from './LastPair';
import { AttendanceForecast } from './AttendanceForecast';
import { Choice, strategies } from './Choice';
import { layout } from './Desk';
import { api, hm, type Plan, type Desk } from './client';
import { dayPresets, trainPresets } from './studyInsights';

function Impact({ plan, d }: { plan: Plan; d: Desk }) {
  const pct = (n: number) => n.toLocaleString('ru-RU') + '%';
  return (
    <div class="nt-outcome">
      {plan.impacts.map((row) => (
        <div
          key={row.subject}
          class="nt-impact"
          data-below={row.meets === false}
        >
          <strong>{d.subjects[row.subject]?.short || row.subject}</strong>
          <small>
            {row.before == null
              ? 'До этой даты отметок нет'
              : 'До дня · ' + pct(row.before)}
            {row.target != null && ' · Цель ' + pct(row.target)}
          </small>
          {row.full != null && (
            <div>
              <span>Без пропусков</span>
              <b>{pct(row.full)}</b>
            </div>
          )}
          <div>
            <span>С пропусками</span>
            <b>{pct(row.after)}</b>
          </div>
          <div class="nt-meter" aria-hidden="true">
            <i
              style={{
                transform: 'scaleX(' + (row.full ?? row.after) / 100 + ')',
              }}
            />
            <i style={{ transform: 'scaleX(' + row.after / 100 + ')' }} />
            {row.target != null && <em style={{ left: row.target + '%' }} />}
          </div>
          {row.meets !== undefined && (
            <small>{row.meets ? 'Цель сохраняется' : 'Ниже цели'}</small>
          )}
        </div>
      ))}
      <p>
        {plan.end == null
          ? 'Нет поездки на учёбу'
          : 'Конец занятий · ' + hm(plan.end)}
        {plan.home_at != null && ' · Дома ' + hm(plan.home_at)}
        {plan.train &&
          ' · Рейс ' + plan.train.number + ' в ' + hm(plan.train.dep)}
      </p>
      {plan.skip.length > 0 && (
        <>
          {plan.net != null && (
            <p>
              {plan.net >= 0
                ? 'Свободного времени больше на '
                : 'Свободного времени меньше на '}
              {Math.abs(plan.net)} мин с учётом восполнения.
            </p>
          )}
          {[...plan.blocked, ...plan.reasons, ...plan.unknown].map((s, i) => {
            const [id, ...other] = s.split(' · ');
            return (
              <small key={i}>
                {[d.subjects[id]?.short || id, ...other].join(' · ')}
              </small>
            );
          })}
        </>
      )}
    </div>
  );
}

function DayForecast({ d }: { d: Desk }) {
  const [skip, set] = useState<string[]>(() =>
    d.lessons.slice(-1).map((l) => l.start),
  );
  const [strategy, choose] = useState(layout(d).strategy);
  const [plan, show] = useState<Plan>();
  const [error, fail] = useState(''),
    [attempt, retry] = useState(0);
  const [details, expand] = useState(false);
  const top = useRef<HTMLDivElement>(null);
  useEffect(() => {
    show(undefined);
    fail('');
    const selected = skip.filter((t) => d.lessons.some((l) => l.start === t));
    if (selected.length !== skip.length) {
      set(selected);
      return;
    }
    const c = new AbortController();
    const timer = setTimeout(() => {
      api<Plan>('simulate', { day: d.date, skip, strategy }, c.signal)
        .then((p) => {
          if (!c.signal.aborted) show(p);
        })
        .catch((e) => {
          if (!c.signal.aborted) fail(e.message);
        });
    }, 100);
    return () => {
      clearTimeout(timer);
      c.abort();
    };
  }, [skip, d, strategy, attempt]);
  const trains = trainPresets(d);
  return (
    <>
      <div ref={top} class="nt-select-head">
        <span>Пропустить · {skip.length}</span>
        <button
          onClick={() => set(skip.length ? [] : d.lessons.map((l) => l.start))}
        >
          {skip.length ? 'Сбросить' : 'Весь день'}
        </button>
      </div>
      <div class="nt-slots">
        {d.lessons.map((l) => (
          <label key={l.start}>
            <input
              type="checkbox"
              checked={skip.includes(l.start)}
              onChange={(e) =>
                set(
                  e.currentTarget.checked
                    ? [...skip, l.start].sort()
                    : skip.filter((t) => t !== l.start),
                )
              }
            />
            <time>{l.start}</time>
            <span>{l.title}</span>
          </label>
        ))}
      </div>
      <div class="nt-projection" aria-live="polite">
        {plan ? (
          <Impact d={d} plan={plan} />
        ) : error ? (
          <p role="alert">
            {error}{' '}
            <button onClick={() => retry(attempt + 1)}>Повторить</button>
          </p>
        ) : (
          <small>Считаю прогноз…</small>
        )}
      </div>
      <p class="nt-hint">
        Учитываются отметки до выбранной даты. Остальные уроки этого дня
        считаются посещёнными. Журнал останется без изменений.
      </p>
      <details
        class="nt-disclosure"
        onToggle={(e) => expand(e.currentTarget.open)}
      >
        <summary>Сравнить время ухода</summary>
        {details && (
          <>
            <div class="nt-select-head">
              Стратегия{' '}
              <Choice
                title="Стратегия расчёта"
                value={strategy}
                options={strategies(d)}
                change={choose}
              />
            </div>
            <div class="rq-presets">
              {dayPresets(d.lessons).map((p) => (
                <button key={p.title} onClick={() => set(p.starts)}>
                  {p.title}
                </button>
              ))}
            </div>
            {trains.map((t) => (
              <button class="line" key={t.id} onClick={() => set(t.starts)}>
                Рейс № {t.number} · {hm(t.departure)}
                <small>Выход до {hm(t.leave)}</small>
              </button>
            ))}
            <LastPair
              d={d}
              strategy={strategy}
              select={(starts) => {
                set(starts);
                top.current?.scrollIntoView({ block: 'start' });
              }}
            />
          </>
        )}
      </details>
    </>
  );
}

export function Forecast({
  d,
  edit,
  standalone,
}: {
  d: Desk;
  edit: (id: string) => void;
  standalone?: () => void;
}) {
  const [open, toggle] = useState(false);
  const [semester, set] = useState(false);
  const [picked, pick] = useState('');
  const stat =
    d.stats.find((s) => s.subject === picked) ??
    d.stats.find((s) => s.total) ??
    d.stats[0];
  const below = d.stats.filter(
    (s) => s.total && 100 * s.attended < s.target * s.total,
  ).length;
  const day = d.date.split('-').reverse().join('.');
  const bySubject = semester || !d.lessons.length;
  if (!stat && !d.lessons.length) return null;
  return (
    <>
      {!standalone && (
        <button
          class="nt-action nt-forecast"
          aria-label="Прогноз посещаемости"
          onClick={() => toggle(true)}
          aria-haspopup="dialog"
        >
          <Icon name="trend-up" size={18} />
          <span>
            Прогноз посещаемости
            {below > 0 && <small>Ниже личной цели · {below}</small>}
          </span>
          <Icon name="caret-right" size={14} />
        </button>
      )}
      {(standalone || open) && (
        <Sheet
          title="Прогноз посещаемости"
          close={standalone ?? (() => toggle(false))}
          back
        >
          <div class="nt-model">
            <div class="nt-tabs" role="group" aria-label="Горизонт прогноза">
              <button
                aria-pressed={!bySubject}
                disabled={!d.lessons.length}
                onClick={() => set(false)}
              >
                {day}
              </button>
              {stat && (
                <button aria-pressed={bySubject} onClick={() => set(true)}>
                  Семестр
                </button>
              )}
            </div>
            {!d.lessons.length && (
              <p class="nt-hint">
                На выбранную дату уроков нет. Доступен прогноз по предметам.
              </p>
            )}
            {bySubject && stat ? (
              <>
                <label>
                  Дисциплина
                  <select
                    value={stat.subject}
                    onChange={(e) => pick(e.currentTarget.value)}
                  >
                    {d.stats.map((s) => (
                      <option key={s.subject} value={s.subject}>
                        {d.subjects[s.subject]?.short ?? s.subject}
                      </option>
                    ))}
                  </select>
                </label>
                <AttendanceForecast
                  key={stat.subject}
                  stat={stat}
                  edit={() => {
                    toggle(false);
                    standalone?.();
                    edit(stat.subject);
                  }}
                />
              </>
            ) : (
              <DayForecast key={d.date} d={d} />
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
