import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { api, type Desk, type Entry } from './client';
import { Sheet } from './Sheet';
import { useClock } from './useClock';
import { toMinutes } from '../core/time';
import { duration } from './HomeJourney';

export const shiftLabel = {
  present: 'Был',
  absent: 'Пропуск',
  excused: 'По уважительной причине',
};
type Visit = keyof typeof shiftLabel;
export const visitType = (record: Entry) => record.data.status as Visit;
const shortDate = (day: string) =>
  new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

export function ShiftLog({
  d,
  reload,
}: {
  d: Desk;
  reload: () => Promise<void>;
}) {
  const record = d.records.find(
    (r) => r.kind === 'shift_log' && r.id === d.date,
  );
  return (
    <VisitForm
      key={d.username + d.date + '-' + (record?.version ?? 0)}
      d={d}
      reload={reload}
      record={record}
    />
  );
}
function VisitForm({
  d,
  reload,
  record,
}: {
  d: Desk;
  reload: () => Promise<void>;
  record?: Entry;
}) {
  const clock = useClock();
  const [opened, open] = useState(false);
  const [status, choose] = useState<Visit | null>(
    record ? visitType(record) : null,
  );
  const [time, write] = useState(String(record?.data.commute_minutes ?? ''));
  const [busy, work] = useState(false),
    [saved, commit] = useState(false),
    [error, fail] = useState('');
  const term = d.semester;
  const start = term?.plan.start;
  const canWrite =
    !!record ||
    d.date < clock.date ||
    (d.date === clock.date && (!start || clock.minutes >= toMinutes(start)));
  const plan = term?.plan;
  const expected =
    plan?.to_site != null && plan.from_site != null
      ? plan.to_site + plan.from_site
      : null;
  if (!record && term?.status !== 'practice') return null;
  if (!canWrite)
    return (
      <p class="sv-wait">
        Отметка откроется {start ? 'к началу смены в ' + start : 'в день смены'}
        .
      </p>
    );
  function dismiss() {
    open(false);
    fail('');
    choose(record ? visitType(record) : null);
    write(String(record?.data.commute_minutes ?? ''));
  }
  async function save(clear = false) {
    if (busy || (!clear && !status && !saved)) return;
    work(true);
    fail('');
    let stored = saved;
    try {
      if (!stored) {
        await api('changes', {
          username: d.username,
          calendar_revision: d.calendar_revision,
          changes: [
            {
              kind: 'shift_log',
              id: d.date,
              version: record?.version ?? 0,
              data: clear
                ? null
                : {
                    date: d.date,
                    status,
                    commute_minutes:
                      status === 'present' && time !== '' ? Number(time) : null,
                  },
            },
          ],
        });
        stored = true;
        commit(true);
        haptic('medium');
      }
      await reload();
      open(false);
      commit(false);
    } catch (e) {
      fail(
        stored ? 'Изменения сохранены. Обнови журнал.' : (e as Error).message,
      );
    } finally {
      work(false);
    }
  }
  return (
    <>
      <button
        class="sv-mark"
        data-visit={record ? visitType(record) : 'none'}
        onClick={() => open(true)}
        aria-haspopup="dialog"
      >
        <Icon name={record ? 'check-circle' : 'calendar-plus'} size={21} />
        <span>
          {record
            ? 'Смена · ' + shiftLabel[visitType(record)]
            : 'Отметить смену'}
          {record?.data.commute_minutes != null && (
            <small>
              В дороге · {duration(Number(record.data.commute_minutes))}
            </small>
          )}
        </span>
        <Icon name={record ? 'pencil-simple' : 'caret-right'} size={17} />
      </button>
      {opened && (
        <Sheet title={'Смена · ' + shortDate(d.date)} close={dismiss}>
          <form
            class="sv-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p>
              Личная отметка за практику. На посещаемость предметов она не
              влияет.
            </p>
            <div role="group" aria-label="Посещение практики">
              {(Object.keys(shiftLabel) as Visit[]).map((id) => (
                <button
                  type="button"
                  key={id}
                  disabled={busy || saved}
                  aria-pressed={status === id}
                  data-visit={id}
                  onClick={() => choose(id)}
                >
                  <Icon
                    name={status === id ? 'check-circle' : 'circle'}
                    size={22}
                  />
                  {shiftLabel[id]}
                </button>
              ))}
            </div>
            {status === 'present' && (
              <label>
                Время в пути за весь день, мин
                <input
                  disabled={busy || saved}
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={1440}
                  step={1}
                  placeholder="Необязательно"
                  value={time}
                  onInput={(e) => write(e.currentTarget.value)}
                />
              </label>
            )}
            {status === 'present' && expected != null && (
              <button
                class="sv-use"
                type="button"
                disabled={busy || saved}
                onClick={() => write(String(expected))}
              >
                Взять из графика · {duration(expected)}
              </button>
            )}
            {error && <p role="alert">{error}</p>}
            <button class="primary" disabled={busy || (!saved && !status)}>
              {busy
                ? 'Сохраняю…'
                : saved
                  ? 'Обновить журнал'
                  : 'Сохранить отметку'}
            </button>
            {record && !saved && (
              <button
                type="button"
                class="sv-clear"
                disabled={busy}
                onClick={() => save(true)}
              >
                Снять отметку
              </button>
            )}
          </form>
        </Sheet>
      )}
    </>
  );
}

export function ShiftMonth({
  visits,
  planned,
  today,
  select,
}: {
  visits: Entry[];
  planned: string[];
  today: string;
  select: (day: string) => void;
}) {
  const [open, show] = useState(false);
  const form = new Intl.PluralRules('ru').select(planned.length);
  const unit = form === 'one' ? 'смена' : form === 'few' ? 'смены' : 'смен';
  if (!visits.length && !planned.length) return null;
  const byDay = new Map(visits.map((r) => [r.id, r]));
  const dates = [...new Set([...planned, ...byDay.keys()])].sort();
  const times = visits.filter(
    (r) => visitType(r) === 'present' && r.data.commute_minutes != null,
  );
  const minutes = times.reduce(
    (sum, r) => sum + Number(r.data.commute_minutes),
    0,
  );
  return (
    <>
      <button
        class="sv-month"
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <Icon name="factory" size={20} />
        <span>
          Практика{planned.length > 0 && ' · ' + planned.length + ' ' + unit}
          <small>
            Отмечено · {visits.length}
            {times.length ? ' · В пути ' + duration(minutes) : ''}
          </small>
        </span>
        <Icon name="caret-right" size={16} />
      </button>
      {open && (
        <Sheet title="Практика за месяц" close={() => show(false)}>
          <div class="sv-report">
            <div class="sv-totals">
              {(['present', 'absent', 'excused'] as const).map((id) => (
                <div key={id} data-visit={id}>
                  <b>{visits.filter((r) => visitType(r) === id).length}</b>
                  {id === 'excused' ? 'Уважит.' : shiftLabel[id]}
                </div>
              ))}
            </div>
            {times.length > 0 && (
              <p>
                В пути · <strong>{duration(minutes)}</strong>
                <small>Смен с указанным временем · {times.length}</small>
              </p>
            )}
            {dates.map((day) => {
              const r = byDay.get(day);
              const status = r ? visitType(r) : null;
              return (
                <button
                  key={day}
                  data-visit={status ?? 'planned'}
                  onClick={() => {
                    show(false);
                    select(day);
                  }}
                >
                  <time>{shortDate(day)}</time>
                  <span>
                    {status
                      ? shiftLabel[status]
                      : day > today
                        ? 'По графику'
                        : 'Без отметки'}
                    {r?.data.commute_minutes != null && (
                      <small>
                        {duration(Number(r.data.commute_minutes))} в пути
                      </small>
                    )}
                  </span>
                  <Icon name="caret-right" size={15} />
                </button>
              );
            })}
          </div>
        </Sheet>
      )}
    </>
  );
}
