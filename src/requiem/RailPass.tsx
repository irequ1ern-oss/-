import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { toMinutes } from '../core/time';
import { api, type Desk } from './client';
import { timeLabel } from './daily';
import { travelSetup } from './HomeJourney';
import { Compare, RailStatus } from './RideHelp';
import type { Advice } from './rideAdvice';
import { RailBoard } from './RailBoard';
import { Sheet } from './Sheet';
import { TimeField } from './TimeField';
import {
  readServices,
  additionalServices,
  railTiming,
  type Way,
} from './railPlan';
import type { Edit } from './Desk';
import './railPass.css';

const stamp = (day: string) =>
  new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

export function RailPass({
  d,
  way,
  edit,
  reload,
  configure,
  advice,
  choose,
  reminders,
}: {
  d: Desk;
  way: Way;
  edit: Edit;
  reload: () => Promise<void>;
  configure?: () => void;
  reminders: () => void;
  advice?: Advice;
  choose: (value: string) => void;
}) {
  const [dialog, open] = useState(false);
  const [departure, setTime] = useState('');
  const [note, announce] = useState('');
  const profile = d.personal_rail;
  if (!profile) return null;
  const inbound = way === 'in';
  const site = d.semester?.status === 'practice' ? d.semester.plan : null;
  const { p, access, cushion, boarding, metro, walk } = travelSetup(d);
  const routeTime = site
    ? site.rail
      ? inbound
        ? site.home_minutes
        : site.site_minutes
      : null
    : inbound
      ? p.last_mile
      : access;
  const margin = (site?.rail ? site.margin : null) ?? cushion;
  const board = (site?.rail ? site.boarding : null) ?? boarding;
  const plan =
    departure && (!site || site.rail)
      ? railTiming(
          toMinutes(departure),
          typeof routeTime === 'number' ? routeTime : null,
          margin,
          board,
        )
      : null;
  const from = String(profile.defaults.station);
  const to = String(profile.defaults.destination);
  const when = stamp(d.date);
  const hasSaved =
    !!profile.timetable ||
    d.records.some(
      (r) =>
        r.kind === 'trip' && r.data.direction === way && r.data.date === d.date,
    );
  const pretty = (at: number) => timeLabel(d.date, at);
  const location = inbound ? 'Из дома' : site ? 'С завода' : 'Из колледжа';
  const custom = !!d.records.find(
    (r) =>
      r.kind === 'travel' &&
      (r.data.station !== from || r.data.destination !== to),
  );
  const setup = () =>
    site && configure
      ? configure()
      : edit('travel', 'default', profile.defaults);
  return (
    <section class="nr-pass" aria-label="Личное расписание электричек">
      <RailStatus d={d} way={way} when={when} />
      <div class="nr-stations">
        <b>{inbound ? to : from}</b>
        <span aria-hidden="true">
          <i />
          <Icon name="arrow-right" size={17} />
        </span>
        <b>{inbound ? from : to}</b>
      </div>
      {advice && <Compare advice={advice} choose={choose} />}
      {hasSaved && (
        <RailBoard
          d={d}
          way={way}
          edit={edit}
          configure={configure}
          dayLabel={when}
          advice={advice}
          reload={reload}
          reminders={reminders}
        />
      )}
      {!hasSaved && (
        <small>
          На эту дату нет базового расписания. Сверь рейсы у перевозчика.
        </small>
      )}
      <div class="nr-actions">
        <a
          href={profile[way]}
          target="_blank"
          rel="noopener noreferrer"
          referrerPolicy="no-referrer"
        >
          Проверить изменения <Icon name="arrow-square-out" size={16} />
        </a>
        <button type="button" onClick={() => open(true)}>
          <Icon name="plus" size={17} /> Добавить
        </button>
      </div>
      {custom && (
        <small>Для расчёта NYX использует твои сохранённые пересадки.</small>
      )}
      {(!site || site.rail) && (
        <details class="nr-calc" open={!hasSaved && !site}>
          <summary>
            {hasSaved ? 'Свой расчёт выхода' : 'Рассчитать выход'}
          </summary>
          <label>
            Отправление
            <TimeField
              aria-label="Отправление электрички"
              value={departure}
              onInput={(e) => setTime(e.currentTarget.value)}
            />
          </label>
          {plan ? (
            <div class="nr-estimate" role="status">
              {plan.leave != null && (
                <span>
                  {location}
                  <b>{pretty(plan.leave)}</b>
                </span>
              )}
              <span>
                На станции<b>{pretty(plan.station)}</b>
              </span>
              <span>
                Посадка<b>{pretty(plan.board)}</b>
              </span>
            </div>
          ) : (
            typeof routeTime === 'number' && (
              <small>
                {!site && !inbound && metro > 0 && walk > 0
                  ? metro + ' мин на метро · ' + walk + ' мин пешком'
                  : 'До станции ' + routeTime + ' мин'}{' '}
                · запас {margin} мин
              </small>
            )
          )}
          {routeTime == null && (
            <button class="nr-inline" type="button" onClick={setup}>
              Указать время до станции <Icon name="caret-right" size={14} />
            </button>
          )}
          {plan && !hasSaved && (
            <button class="nr-inline" type="button" onClick={() => open(true)}>
              Сохранить этот рейс <Icon name="caret-right" size={14} />
            </button>
          )}
        </details>
      )}
      {note && <small role="status">{note}</small>}
      {dialog && (
        <AddServices
          d={d}
          way={way}
          initial={departure}
          title={(inbound ? to : from) + ' → ' + (inbound ? from : to)}
          reload={reload}
          close={(message) => {
            open(false);
            if (message) announce(message);
          }}
        />
      )}
    </section>
  );
}

function AddServices({
  d,
  way,
  initial,
  title,
  reload,
  close,
}: {
  d: Desk;
  way: Way;
  initial: string;
  title: string;
  reload: () => Promise<void>;
  close: (message?: string) => void;
}) {
  const [bulk, paste] = useState(false);
  const [number, setNumber] = useState('');
  const [departure, start] = useState(initial);
  const [arrival, end] = useState('');
  const [text, update] = useState('');
  const [busy, wait] = useState(false);
  const [message, fail] = useState('');
  const [committed, mark] = useState(false);
  const ready = bulk ? !!text.trim() : !!(number && departure && arrival);
  const { rows, error } = readServices(
    !ready ? '' : bulk ? text : [number, departure, arrival].join(' '),
  );
  const changes = additionalServices(d, way, rows);
  const duplicates = rows.length - changes.length;
  async function save() {
    if (busy || (!committed && (!changes.length || error))) return;
    wait(true);
    fail('');
    try {
      if (!committed) {
        await api('changes', { username: d.username, changes });
        mark(true);
      }
      await reload();
      close('Добавлено рейсов · ' + changes.length);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      title="Добавить рейсы"
      close={() => {
        if (!busy) close();
      }}
    >
      <form
        class="nr-add"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div>
          <b>{title}</b>
          <small>{stamp(d.date)} · только на эту дату</small>
        </div>
        <div class="sp-switch" role="group" aria-label="Как добавить">
          {[false, true].map((v) => (
            <button
              type="button"
              disabled={busy || committed}
              key={String(v)}
              aria-pressed={bulk === v}
              onClick={() => {
                paste(v);
                fail('');
              }}
            >
              {v ? 'Вставить список' : 'Один рейс'}
            </button>
          ))}
        </div>
        {bulk ? (
          <label>
            Номер, отправление и прибытие
            <textarea
              aria-label="Список рейсов"
              maxLength={5000}
              disabled={busy || committed}
              rows={4}
              spellcheck={false}
              value={text}
              placeholder="№ 1234  16:00  17:20"
              onInput={(e) => update(e.currentTarget.value)}
            />
            <small>Каждый рейс с новой строки. Время московское.</small>
          </label>
        ) : (
          <>
            <label>
              Номер электрички
              <input
                required
                type="text"
                inputMode="text"
                disabled={busy || committed}
                maxLength={18}
                value={number}
                placeholder="Номер из расписания"
                onInput={(e) => setNumber(e.currentTarget.value)}
              />
            </label>
            <div class="nr-times">
              <label>
                Отправление
                <TimeField
                  required
                  disabled={busy || committed}
                  value={departure}
                  onInput={(e) => start(e.currentTarget.value)}
                />
              </label>
              <label>
                Прибытие
                <TimeField
                  required
                  disabled={busy || committed}
                  value={arrival}
                  onInput={(e) => end(e.currentTarget.value)}
                />
              </label>
            </div>
          </>
        )}
        {duplicates > 0 && (
          <small>
            Уже есть в расписании · {duplicates}. Сохранённые рейсы останутся
            без изменений.
          </small>
        )}
        {rows.length > 0 && (bulk || rows[0].overnight) && (
          <ol>
            {changes.map((c) => (
              <li key={c.id}>
                № {String(c.data!.number)}{' '}
                <span>
                  {String(c.data!.departure)} → {String(c.data!.arrival)}
                  {c.data!.overnight ? ' · +1 день' : ''}
                </span>
              </li>
            ))}
          </ol>
        )}
        {(message || error) && <small role="alert">{message || error}</small>}
        <button
          class="primary"
          type="submit"
          disabled={busy || (!committed && !changes.length)}
        >
          {committed
            ? 'Обновить расписание'
            : busy
              ? 'Сохраняю…'
              : bulk
                ? 'Добавить · ' + changes.length
                : 'Добавить рейс'}
        </button>
      </form>
    </Sheet>
  );
}
