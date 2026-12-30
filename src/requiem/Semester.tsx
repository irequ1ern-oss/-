import { practiceRoute } from './Commute';
import { DatePicker } from '../ui/DatePicker';
import { TimeField } from './TimeField';
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { useStudyMemory, studyKey } from './studyMemory';
import { api, type Desk, type Placement } from './client';
import { Sheet } from './Sheet';
import './semester.css';

export function Practice({
  d,
  reload,
}: {
  d: Desk;
  reload: () => Promise<void>;
}) {
  const [open, show] = useState(false);
  const term = d.semester;
  if (!term) return null;
  return (
    <>
      <button class="ny-placement" onClick={() => show(true)}>
        <Icon name="factory" size={22} />
        <span>
          Практика на заводе
          <small>
            {term.plan.shift ? 'Смена ' + term.plan.shift : 'Выбрать смену'}
            {' · '}
            {term.plan.days.join(', ') || 'Дни уточняются'}
          </small>
        </span>
        <Icon name="caret-right" size={16} />
      </button>
      {open && (
        <Sheet title="Практика на заводе" close={() => show(false)}>
          <Plan
            d={d}
            initial={term.plan}
            saved={async () => {
              await reload();
              show(false);
            }}
          />
        </Sheet>
      )}
    </>
  );
}

export function Plan({
  d,
  initial,
  saved,
}: {
  d: Desk;
  initial: Placement;
  saved: () => Promise<void>;
}) {
  const [p, set] = useState(initial);
  const [showRoad, expand] = useState(practiceRoute(d));
  const privateRoute = !!d.personal_rail;
  const [version] = useState(
    d.records.find((r) => r.kind === 'placement')?.version ?? 0,
  );
  const [busy, work] = useState(false),
    [error, fail] = useState('');
  async function save() {
    if (busy) return;
    fail('');
    work(true);
    try {
      await api('changes', {
        username: d.username,
        changes: [{ kind: 'placement', id: 'default', version, data: p }],
      });
      await saved();
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <form
      class="ny-plan"
      onSubmit={(e) => {
        e.preventDefault();
        void save();
      }}
    >
      <p>
        Личный график с 12 января. Заполни только то, что уже знаешь. Смена сама
        по себе не создаёт пропусков.
      </p>
      <div role="group" aria-label="Смена">
        {['', '1', '2'].map((v) => (
          <button
            type="button"
            aria-pressed={p.shift === v}
            onClick={() => {
              if (v !== p.shift)
                set({ ...p, shift: v, start: null, end: null });
            }}
          >
            {v ? 'Смена ' + v : 'Не знаю'}
          </button>
        ))}
      </div>
      <label>
        Название
        <input
          value={p.title ?? ''}
          maxLength={100}
          placeholder="Практика на заводе"
          onInput={(e) => set({ ...p, title: e.currentTarget.value })}
        />
      </label>
      <div class="ny-times">
        {(['start', 'end'] as const).map((k) => (
          <label>
            {k === 'start' ? 'Начало' : 'Конец'}
            <TimeField
              disabled={!p.shift}
              value={p[k] ?? ''}
              onInput={(e) => set({ ...p, [k]: e.currentTarget.value || null })}
            />
          </label>
        ))}
      </div>
      <span>Дни на заводе</span>
      <div class="ny-weekdays" role="group" aria-label="Дни на заводе">
        {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((day) => (
          <button
            type="button"
            aria-pressed={p.days.includes(day)}
            onClick={() =>
              set({
                ...p,
                days: p.days.includes(day)
                  ? p.days.filter((v) => v !== day)
                  : [...p.days, day],
              })
            }
          >
            {day}
          </button>
        ))}
      </div>
      {p.days.length > 0 && (
        <div class="ny-times">
          {(['since', 'until'] as const).map((k) => (
            <div class="practice-date" key={k}>
              <span>{k === 'since' ? 'С даты' : 'По дату'}</span>
              <DatePicker
                label={
                  k === 'since'
                    ? 'Первый день практики'
                    : 'Последний день практики'
                }
                min={
                  k === 'until'
                    ? p.since || d.semester?.first
                    : d.semester?.first
                }
                max={k === 'since' ? p.until || undefined : undefined}
                clearable={k === 'until'}
                value={p[k] ?? (k === 'since' ? (d.semester?.first ?? '') : '')}
                onChange={(v) =>
                  set({
                    ...p,
                    [k]: v || (k === 'since' ? d.semester?.first : null),
                  })
                }
              />
            </div>
          ))}
        </div>
      )}
      {!showRoad && (
        <button
          type="button"
          class="ny-change-shift"
          onClick={() => expand(true)}
        >
          <Icon name="plus" size={16} /> Добавить время в пути
        </button>
      )}
      {showRoad && (
        <fieldset class="ns-form sp-config">
          <legend>Дорога на практику</legend>
          <div class="sp-switch" role="group" aria-label="Как считать дорогу">
            {[false, true].map((rail) => (
              <button
                key={String(rail)}
                type="button"
                aria-pressed={!!p.rail === rail}
                onClick={() => {
                  const settings = d.records.find(
                    (r) => r.kind === 'travel',
                  )?.data;
                  const last = settings?.last_mile;
                  set({
                    ...p,
                    rail,
                    home_minutes:
                      p.home_minutes ??
                      (typeof last === 'number' && last <= 300 ? last : null),
                    margin:
                      (initial.rail ? p.margin : undefined) ??
                      Number(d.personal_rail?.defaults.cushion ?? 0),
                    boarding:
                      (initial.rail ? p.boarding : undefined) ??
                      Number(d.personal_rail?.defaults.boarding ?? 0),
                  });
                }}
              >
                {rail
                  ? privateRoute
                    ? 'Электричка'
                    : 'По рейсам'
                  : 'По времени'}
              </button>
            ))}
          </div>
          <label>
            На сборы, мин
            <input
              type="number"
              step={1}
              min={0}
              max={240}
              inputMode="numeric"
              placeholder="Например, 40"
              value={p.ready_minutes || ''}
              onInput={(e) =>
                set({ ...p, ready_minutes: e.currentTarget.valueAsNumber || 0 })
              }
            />
          </label>
          {p.rail && (
            <>
              <small>
                Рейсы берём из твоего расписания в «Дороге». Укажи оба участка с
                учётом пересадок. Для обратного пути используем те же минуты.
              </small>
              <div class="ny-times">
                {(
                  [
                    'home_minutes',
                    'site_minutes',
                    'margin',
                    'boarding',
                  ] as const
                ).map((key, i) => (
                  <label key={key}>
                    {
                      [
                        'Дом – станция',
                        'Станция – завод',
                        'Запас до рейса',
                        'На посадку',
                      ][i]
                    }
                    , мин
                    <input
                      type="number"
                      required
                      step={1}
                      min={0}
                      max={i < 2 ? 300 : 180}
                      inputMode="numeric"
                      value={p[key] ?? ''}
                      onInput={(e) =>
                        set({
                          ...p,
                          [key]:
                            e.currentTarget.value === ''
                              ? null
                              : e.currentTarget.valueAsNumber,
                        })
                      }
                    />
                  </label>
                ))}
              </div>
              <small>
                Планируем выход с запасом. Если задержишься, оставим хотя бы
                время на посадку.
              </small>
              <strong>Если рейсов нет</strong>
              <small>
                Укажи общее время запасного маршрута или оставь поля пустыми.
              </small>
            </>
          )}
          <div class="ny-times">
            {(['to_site', 'from_site'] as const).map((key) => (
              <label key={key}>
                {key === 'to_site' ? 'Туда, мин' : 'Обратно, мин'}
                <input
                  type="number"
                  step={1}
                  min={0}
                  max={720}
                  inputMode="numeric"
                  placeholder="Минуты"
                  value={p[key] ?? ''}
                  onInput={(e) =>
                    set({
                      ...p,
                      [key]:
                        e.currentTarget.value === ''
                          ? null
                          : e.currentTarget.valueAsNumber,
                    })
                  }
                />
              </label>
            ))}
          </div>
          <label>
            Остановки и пересадки
            <textarea
              rows={2}
              maxLength={160}
              placeholder="Как добраться от станции"
              value={p.route_note ?? ''}
              onInput={(e) => set({ ...p, route_note: e.currentTarget.value })}
            />
          </label>
        </fieldset>
      )}
      {error && <p role="alert">{error}</p>}
      <button class="primary" type="submit" disabled={busy}>
        {busy ? 'Сохраняю…' : 'Сохранить график'}
      </button>
    </form>
  );
}

export function Advice({
  d,
  ask,
}: {
  d: Desk;
  ask: (question: string) => void;
}) {
  const { brief } = useStudyMemory();
  const revision = studyKey(d);
  const [text, set] = useState('');
  const key = 'nyx.brief.' + d.username;
  const [hidden, hide] = useState(() => {
    try {
      return localStorage.getItem(key) === d.today;
    } catch {
      return false;
    }
  });
  const name = String(
    d.records.find((r) => r.kind === 'assistant_profile')?.data.name ??
      'Ассистент',
  );
  useEffect(() => {
    if (hidden) return;
    let active = true;
    set(brief.peek(revision)?.text ?? '');
    void brief
      .read(revision, (signal) =>
        api<{ text: string }>(
          'ai/advice',
          { username: d.username, day: d.today },
          signal,
        ),
      )
      .then((result) => {
        if (active) set(result.text);
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [revision, brief, hidden]);
  if (!text || hidden) return null;
  function dismiss() {
    hide(true);
    try {
      localStorage.setItem(key, d.today);
    } catch {
      /* session only */
    }
  }
  return (
    <section class="ny-brief" aria-label="Подсказка на сегодня">
      <button
        aria-label="Скрыть до завтра"
        class="ny-dismiss"
        onClick={dismiss}
      >
        <Icon name="x" size={17} />
      </button>
      <strong>✦　{name} · Сегодня</strong>
      <p role="status">{text}</p>
      <button
        class="ny-discuss"
        onClick={() => {
          dismiss();
          ask(
            'Что сегодня важно и стоит ли ехать на занятия? Объясни по моему расписанию и журналу.',
          );
        }}
      >
        Обсудить в чате <Icon name="arrow-right" size={15} />
      </button>
    </section>
  );
}
