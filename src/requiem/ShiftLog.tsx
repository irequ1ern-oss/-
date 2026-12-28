import { diaryStats, itinerary } from './practice';
import { uploadFor } from './GroupExtras';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { api, apiResponse, download, type Desk, type Entry } from './client';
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
  done,
}: {
  d: Desk;
  reload: () => Promise<void>;
  record?: Entry;
  done?: () => void;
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
  const logged = Number(record?.data.worked_minutes ?? 0);
  const [hours, setHours] = useState(
    logged ? String(Math.floor(logged / 60)) : '',
  );
  const [minutes, setMinutes] = useState(logged ? String(logged % 60) : '');
  const [note, writeNote] = useState(String(record?.data.work ?? ''));
  const [image, change] = useState<string>();
  const [reading, read] = useState(false);
  const [confirm, ask] = useState(false);
  const source =
    image === undefined
      ? photoUrl(d, d.date, record?.version)
      : image && 'data:image/jpeg;base64,' + image;
  const term = d.semester;
  const start = term?.plan.start;
  const canWrite =
    !!record ||
    d.date < clock.date ||
    (d.date === clock.date && (!start || clock.minutes >= toMinutes(start)));
  const plan = term?.plan;
  const expected =
    plan && !done ? itinerary(plan, term?.routes?.[d.date]).road : null;
  if (!record && term?.status !== 'practice') return null;
  if (!canWrite)
    return (
      <p class="sv-wait">
        Отметка откроется {start ? 'к началу смены в ' + start : 'в день смены'}
        .
      </p>
    );
  function dismiss() {
    if (done) return done();
    open(false);
    change(undefined);
    ask(false);
    setHours(logged ? String(Math.floor(logged / 60)) : '');
    setMinutes(logged ? String(logged % 60) : '');
    writeNote(String(record?.data.work ?? ''));
    fail('');
    choose(record ? visitType(record) : null);
    write(String(record?.data.commute_minutes ?? ''));
  }
  async function save(clear = false) {
    if (busy || reading || (!clear && !status && !saved)) return;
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
              photo: clear ? undefined : image,
              data: clear
                ? null
                : {
                    date: d.date,
                    status,
                    work: note,
                    worked_minutes:
                      status === 'present'
                        ? Number(hours) * 60 + Number(minutes) || null
                        : null,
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
      done?.();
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
      {!done && (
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
              : 'Записать смену'}
            {logged > 0 && <small>Отработано · {duration(logged)}</small>}
            {record?.data.commute_minutes != null && (
              <small>
                В дороге · {duration(Number(record.data.commute_minutes))}
              </small>
            )}
          </span>
          <Icon name={record ? 'pencil-simple' : 'caret-right'} size={17} />
        </button>
      )}
      {(opened || done) && (
        <Sheet title={'Смена · ' + shortDate(d.date)} close={dismiss}>
          <form
            class="sv-form"
            onSubmit={(e) => {
              e.preventDefault();
              void save();
            }}
          >
            <p>Личный дневник · доступен только тебе</p>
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
              <>
                <div class="sp-time">
                  <label>
                    Отработано, ч
                    <input
                      type="number"
                      step={1}
                      min={0}
                      max={24}
                      inputMode="numeric"
                      placeholder="Часы"
                      disabled={busy || saved}
                      value={hours}
                      onInput={(e) => setHours(e.currentTarget.value)}
                    />
                  </label>
                  <label>
                    Минуты
                    <input
                      type="number"
                      step={1}
                      min={0}
                      max={Number(hours) === 24 ? 0 : 59}
                      inputMode="numeric"
                      placeholder="Минуты"
                      disabled={busy || saved}
                      value={minutes}
                      onInput={(e) => setMinutes(e.currentTarget.value)}
                    />
                  </label>
                </div>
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
              </>
            )}
            {status === 'present' && expected != null && expected <= 1440 && (
              <button
                class="sv-use"
                type="button"
                disabled={busy || saved}
                onClick={() => write(String(expected))}
              >
                Взять из графика · {duration(expected)}
              </button>
            )}
            <label>
              {status === 'present' ? 'Что сделал за смену' : 'Заметка'}
              <textarea
                rows={3}
                maxLength={2000}
                placeholder="Работы, материалы, инструменты…"
                value={note}
                disabled={busy || saved}
                onInput={(e) => writeNote(e.currentTarget.value)}
              />
            </label>
            {source && (
              <img class="sp-image" src={source} alt="Фото из дневника" />
            )}
            <div class="sp-media">
              <label class="sp-attach">
                <Icon name="plus" size={18} />
                {reading
                  ? 'Обрабатываю…'
                  : source
                    ? 'Заменить фото'
                    : 'Добавить фото'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || saved || reading}
                  onChange={async (e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (!file) return;
                    read(true);
                    fail('');
                    try {
                      change((await uploadFor(file, true)).content);
                    } catch (e) {
                      fail((e as Error).message);
                    } finally {
                      read(false);
                    }
                  }}
                />
              </label>
              {source && (
                <button
                  type="button"
                  disabled={busy || reading || saved}
                  onClick={() => change('')}
                >
                  Убрать фото
                </button>
              )}
            </div>
            {error && <p role="alert">{error}</p>}
            <button
              class="primary"
              disabled={busy || reading || (!saved && !status)}
            >
              {busy
                ? 'Сохраняю…'
                : saved
                  ? 'Обновить журнал'
                  : 'Сохранить в дневник'}
            </button>
            {record && !saved && (
              <button
                type="button"
                class="sv-clear"
                disabled={busy || reading}
                onClick={() => (confirm ? save(true) : ask(true))}
              >
                {confirm ? 'Удалить запись вместе с фото?' : 'Удалить запись'}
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
function photoUrl(d: Desk, day: string, version?: number) {
  return d.photo_days?.includes(day)
    ? '/api/diary/photo/' +
        day +
        '?username=' +
        encodeURIComponent(d.username) +
        '&v=' +
        version
    : undefined;
}

export function ShiftDiary({
  d,
  reload,
}: {
  d: Desk;
  reload: () => Promise<void>;
}) {
  const [shown, open] = useState(false),
    [selected, select] = useState<string>();
  const [busy, work] = useState(false),
    [error, fail] = useState('');
  const { logs, minutes, completed, total, known } = diaryStats(
    d.records,
    d.semester?.planned,
  );
  const entry = logs.find((r) => r.id === selected);
  const percent = total ? Math.round((completed / total) * 100) : null;
  const worked = known ? duration(minutes) : 'Часы не указаны';
  async function save() {
    work(true);
    fail('');
    try {
      const file = await apiResponse('diary/export', { username: d.username });
      download(
        'NYX-Practice.html',
        await file.text(),
        'text/html;charset=utf-8',
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <>
      <button
        class="sp-diary"
        aria-haspopup="dialog"
        onClick={() => open(true)}
      >
        <span class="sp-wheel">
          <svg viewBox="0 0 56 56" aria-hidden="true">
            <circle cx="28" cy="28" r="24" />
            {percent !== null && (
              <circle
                pathLength="100"
                cx="28"
                cy="28"
                r="24"
                stroke-dasharray={percent + ' 100'}
              />
            )}
          </svg>
          {percent !== null ? (
            <b>{percent}%</b>
          ) : (
            <Icon name="notepad" size={23} />
          )}
        </span>
        <span>
          <strong>Дневник практики</strong>
          <small>
            Смены · {completed}
            {total ? ' из ' + total : ''}
            {known ? '　' + worked : ''}
          </small>
        </span>
        <Icon name="caret-right" size={17} />
      </button>
      {shown &&
        (entry ? (
          <VisitForm
            key={entry.id}
            d={{ ...d, date: entry.id }}
            record={entry}
            done={() => select(undefined)}
            reload={reload}
          />
        ) : (
          <Sheet title="Дневник практики" close={() => open(false)}>
            <div class="sp-book">
              <div class="sp-totals">
                <span>
                  По графику
                  <b>{total ? completed + ' из ' + total : completed}</b>
                </span>
                <span>
                  Отработано<b>{known ? worked : '—'}</b>
                </span>
              </div>
              <p>
                Учтено смен с часами · {known}.{' '}
                {total
                  ? 'Прогресс рассчитан по текущему графику.'
                  : 'Для расчёта процента задай дни и дату окончания практики.'}
              </p>
              {d.semester?.status === 'practice' &&
                d.date >= d.today &&
                !logs.some((r) => r.id === d.date) && (
                  <small>
                    Запись за {shortDate(d.date)} доступна с{' '}
                    {d.semester.plan.start ?? 'начала дня'}.
                  </small>
                )}
              {logs.length ? (
                <>
                  <button class="sp-export" disabled={busy} onClick={save}>
                    <Icon name="tray" size={19} />
                    {busy ? 'Готовлю файл…' : 'Скачать дневник с фото'}
                  </button>
                  <small>
                    Все записи в одном HTML-файле. Открывается без интернета,
                    можно распечатать или сохранить в PDF.
                  </small>
                </>
              ) : (
                <p>
                  Здесь появятся твои записи. Чтобы добавить первую, открой день
                  практики после начала смены.
                </p>
              )}
              {error && <p role="alert">{error}</p>}
              {logs.map((r) => {
                const img = photoUrl(d, r.id, r.version);
                return (
                  <button
                    key={r.id}
                    class="sp-entry"
                    onClick={() => select(r.id)}
                    data-visit={visitType(r)}
                  >
                    <span>
                      <strong>
                        {shortDate(r.id)} ·{' '}
                        {r.data.worked_minutes
                          ? duration(Number(r.data.worked_minutes))
                          : shiftLabel[visitType(r)]}
                      </strong>
                      <small>{String(r.data.work || 'Открыть запись')}</small>
                    </span>
                    {img && <img loading="lazy" src={img} alt="Фото смены" />}
                    <Icon name="caret-right" size={15} />
                  </button>
                );
              })}
            </div>
          </Sheet>
        ))}
    </>
  );
}
