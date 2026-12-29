import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, hm, type Desk, type Entry } from './client';
import { useClock } from './useClock';
import { timeLabel } from './daily';
import { alarmTime, type Advice } from './rideAdvice';
import type { Way } from './railPlan';
import { Sheet } from './Sheet';
import './rideHelp.css';

const stamp = (s: string) =>
  s.slice(8, 10) + '.' + s.slice(5, 7) + ' в ' + s.slice(11, 16);
const noticeLabels = {
  schedule: 'Объявлено изменение графика',
  restored: 'Движение восстановлено',
  delay: 'Сообщение о задержках',
  possible: 'Возможны отмены рейсов',
  cancelled: 'Рейс отменён',
};

export function RailStatus({
  d,
  way,
  when,
}: {
  d: Desk;
  way: Way;
  when: string;
}) {
  const [open, show] = useState(false);
  const clock = useClock();
  const status = d.personal_rail?.watch;
  const source = status?.calendars[way];
  const checked = status?.checked;
  const old = !checked || Date.now() - Date.parse(checked) > 30 * 60000;
  const report = clock.date === d.date ? status?.reports[0] : null;
  const provider = status?.source === 'press' ? 'Пресс-центр' : 'Сводки';
  return (
    <>
      <header>
        <button
          type="button"
          class="nr-watch"
          aria-haspopup="dialog"
          onClick={() => show(true)}
        >
          <Icon name="info" size={16} />{' '}
          {old ? 'Обновления' : provider + ' · ' + checked!.slice(11, 16)}
          <Icon name="caret-right" size={13} />
        </button>
        <time dateTime={d.date}>{when}</time>
      </header>
      {report && (
        <button class="nr-warning" type="button" onClick={() => show(true)}>
          <Icon name="bell" size={18} />
          {noticeLabels[report.kind]} · СЗППК
          <Icon name="caret-right" size={14} />
        </button>
      )}
      {open && (
        <Sheet title="Обновления рейсов" close={() => show(false)}>
          <div class="nr-sources">
            <h3>Сообщения СЗППК</h3>
            <p>
              {!checked
                ? status?.revision
                  ? 'Сводки сейчас недоступны.'
                  : 'Сводки пока не получены.'
                : (status?.source === 'press'
                    ? 'Проверен пресс-центр'
                    : 'Проверен канал перевозчика') +
                  ' · ' +
                  stamp(checked) +
                  '.'}{' '}
              {checked && old && 'Сводка устарела. '}Здесь публикуются сообщения
              о сбоях на линии. Точное время задержки известно не всегда.
            </p>
            {status?.reports.map((r) => (
              <a
                href={r.url}
                key={r.url}
                target="_blank"
                rel="noopener noreferrer"
              >
                {noticeLabels[r.kind]}
                {r.numbers.length ? ' · № ' + r.numbers.join(', ') : ''}
                <Icon name="arrow-square-out" size={16} />
              </a>
            ))}
            <h3>Плановые изменения</h3>
            <p>
              {source
                ? 'Календарь на ' +
                  when +
                  ' проверен ' +
                  stamp(status!.fetched!) +
                  '. Данные от ' +
                  stamp(source.published) +
                  '. ' +
                  (!source.trips
                    ? 'Эта дата вне календаря источника.'
                    : !source.usable
                      ? 'Источник устарел. Используется базовое расписание с твоими правками.'
                      : 'Учитываются опубликованные изменения времени. Твои правки важнее.')
                : 'Свежий календарь пока недоступен. Используется сохранённое расписание.'}
            </p>
            {source && (
              <a href={source.url} target="_blank" rel="noopener noreferrer">
                Календарь БилетыПлюс <Icon name="arrow-square-out" size={16} />
              </a>
            )}
            <a
              href={d.personal_rail?.[way]}
              target="_blank"
              rel="noopener noreferrer"
            >
              Сверить рейсы на {when} <Icon name="arrow-square-out" size={16} />
            </a>
          </div>
        </Sheet>
      )}
    </>
  );
}

export function Compare({
  advice: a,
  choose,
}: {
  advice: Advice;
  choose: (pref: string) => void;
}) {
  if (!a.choices.length && !a.note) return null;
  return (
    <div class="nr-compare">
      {a.choices.length > 0 && (
        <>
          <div class="nr-choices" role="group" aria-label="Когда уйти с учёбы">
            {a.choices.map(({ key, label, train }) => (
              <button
                type="button"
                key={key}
                aria-pressed={a.selected === key}
                onClick={() => choose(key)}
              >
                <span>
                  {label}
                  {key === 'pair' && a.choices.length === 2 && a.pair != null
                    ? ' · ' + hm(a.pair)
                    : ''}
                </span>
                <b>{train ? hm(train.dep) : '—'}</b>
                <small>{train ? '→ ' + hm(train.arr) : 'нет рейса'}</small>
              </button>
            ))}
          </div>
          {a.reason && <p>{a.reason}</p>}
        </>
      )}
      {a.note && <p role="status">{a.note}</p>}
    </div>
  );
}

export function RideAlarm({
  d,
  way,
  entry,
  leave,
  reload,
  settings,
}: {
  d: Desk;
  way: Way;
  entry: Entry;
  leave: number | null;
  reload: () => Promise<void>;
  settings: () => void;
}) {
  const prefs = d.personal_rail?.reminders;
  const clock = useClock();
  const [busy, work] = useState(false);
  const [error, fail] = useState('');
  const [confirm, ask] = useState(false);
  const id = d.date + '.' + way;
  const old = d.records.find((r) => r.kind === 'ride_alarm' && r.id === id);
  const chosen = old?.data.number === entry.data.number;
  const free = !d.records.some(
    (r) => r.kind === 'commute' && r.data.mode === 'duration',
  );
  if (
    !prefs ||
    (!chosen &&
      (!free ||
        leave == null ||
        entry.data.cancelled ||
        d.date < clock.date ||
        (d.date === clock.date && leave <= clock.minutes)))
  )
    return null;
  const remind = leave != null ? alarmTime(leave, prefs) : null;
  const label = remind && timeLabel(d.date, remind.at);
  const locked = !prefs.departures || remind?.quiet;
  const immediate =
    d.date === clock.date && remind && remind.at <= clock.minutes;
  async function save() {
    if (busy) return;
    if (!chosen && old && !confirm) {
      ask(true);
      return;
    }
    work(true);
    fail('');
    try {
      await api('changes', {
        username: d.username,
        changes: [
          {
            kind: 'ride_alarm',
            id,
            version: old?.version ?? 0,
            data: chosen
              ? null
              : { number: entry.data.number, date: d.date, direction: way },
          },
        ],
      });
      await reload();
      ask(false);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <div class="nr-alarm">
      {locked && (
        <button type="button" class="nr-inline" onClick={settings}>
          <Icon name="bell" size={17} />
          {!prefs.departures
            ? 'Включить напоминания о выходе'
            : 'Выход в тихие часы · Настроить'}
        </button>
      )}
      {(chosen || !locked) && (
        <button type="button" class="nr-inline" disabled={busy} onClick={save}>
          <Icon name={chosen ? 'check-circle' : 'bell'} size={17} />
          {busy
            ? 'Сохраняю…'
            : chosen
              ? 'Снять напоминание'
              : confirm
                ? 'Заменить напоминание № ' + old?.data.number + '?'
                : immediate
                  ? 'Напомнить о выходе сейчас'
                  : 'Напомнить о выходе в ' + label}
        </button>
      )}
      {!locked && !chosen && (
        <small>Заменит автоподбор для этого направления на один день.</small>
      )}
      {chosen && (
        <small role="status">
          {entry.data.cancelled
            ? 'Рейс отменён. Выбери другой.'
            : locked
              ? 'Напоминание приостановлено.'
              : 'Выбран рейс № ' +
                entry.data.number +
                ' · выход в ' +
                (leave == null ? '—' : timeLabel(d.date, leave))}
        </small>
      )}
      {error && <small role="alert">{error}</small>}
    </div>
  );
}
