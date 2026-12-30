import { useSwipe } from '../ui/swipe';
import type { ComponentChildren } from 'preact';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { api, hm, type Desk, type ShiftRide } from './client';
import { timeLabel, lightAt } from './daily';
import { duration } from './HomeJourney';
import { useClock } from './useClock';
import { countdown } from './lessonClock';
import { Weather, useOutlook } from './Weather';
import { outlook } from './weather';
import { precipitation } from './Nightscape';
import { Petersburg } from './Petersburg';
import { itinerary, remainingRides } from './practice';

export function Remaining({ target }: { target: number }) {
  const clock = useClock(true);
  return <>{countdown(Math.max(0, target * 60 - clock.seconds))}</>;
}

export function Panorama({
  day,
  leave,
  title,
  value,
  detail,
  target,
  origin = false,
}: {
  day: string;
  leave?: number | null;
  title: string;
  value: string;
  detail: string;
  target?: number;
  origin?: boolean;
}) {
  const now = useClock();
  const data = useOutlook(true, origin);
  const weather = data && outlook(data, now);
  const exit =
    leave != null && leave >= 0 && leave < 1440 ? hm(leave) : undefined;
  const until = target ?? leave;
  const timer = day === now.date && until != null && until > now.minutes;
  return (
    <header class="sp-panorama">
      <Petersburg
        light={lightAt(now.minutes)}
        sky={precipitation(weather?.now.code)}
      />
      <div class="sp-head">
        <div>
          <span>
            <i />
            {timer && !target ? 'До выхода' : title}
          </span>
          <strong>{timer ? <Remaining target={until!} /> : value}</strong>
          <small>{detail}</small>
        </div>
        <Weather clock={now} data={data} departure end={exit} day={day} />
      </div>
    </header>
  );
}

type Way = 'in' | 'out';
type Stage = { at: number; name: string; hint: string };
export function RouteSteps({
  steps,
  day,
  elapsed,
}: {
  steps: Stage[];
  day: string;
  elapsed: number;
}) {
  const [detail, show] = useState<number>();
  const next = steps.findIndex((s) => s.at >= elapsed);
  return (
    <ol class="sp-line" aria-label="Этапы пути">
      {steps.map((s, i) => {
        const later = steps[i + 1]?.at;
        const progress =
          s.at >= elapsed
            ? 0
            : later > elapsed
              ? (100 * (elapsed - s.at)) / (later - s.at)
              : 100;
        const [stamp, date] = timeLabel(day, s.at).split(' · ');
        return (
          <li
            key={i}
            style={{ '--done': progress + '%' }}
            data-moving={s.at <= elapsed && elapsed < later}
            data-past={s.at < elapsed}
            aria-current={i === next ? 'step' : undefined}
          >
            <button
              type="button"
              aria-expanded={detail === i}
              onClick={() => show(detail === i ? undefined : i)}
            >
              <time>
                {stamp}
                {date && <small>{date}</small>}
              </time>
              <i aria-hidden="true" />
              <span>
                {s.name}
                {detail === i && <small>{s.hint}</small>}
              </span>
              <Icon name="caret-down" size={14} />
            </button>
          </li>
        );
      })}
    </ol>
  );
}

export function ShiftJourney({
  d,
  reload,
  configure,
  add,
  personal,
}: {
  personal?: (way: Way) => ComponentChildren;
  d: Desk;
  reload: () => Promise<void>;
  configure: () => void;
  add: (way: Way) => void;
}) {
  const now = useClock();
  const term = d.semester!;
  const plan = term.plan;
  const day = d.date;
  const pretty = (n: number) => timeLabel(day, n);
  const routes = term.routes?.[day];
  const { start, end, leave, back, home, wake, site } = itinerary(plan, routes);
  const elapsed =
    Math.round((Date.parse(now.date) - Date.parse(day)) / 86400000) * 1440 +
    now.minutes;
  const swipe = useSwipe();
  const [direction, choose] = useState<Way>();
  const way =
    direction ??
    (start != null && elapsed >= start && end != null ? 'out' : 'in');
  const inbound = way === 'in';
  const options = routes?.[way] ?? [];
  const ride = options[0];
  const [more, expand] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const [message, notify] = useState('');
  const depart = inbound ? leave : back;
  const finish = inbound ? site : home;
  const latest = ride?.latest;
  const choice = d.records.find(
    (r) => r.kind === 'shift_ride' && r.id === day + '.' + way,
  );
  const possible = remainingRides(options.slice(1), elapsed);
  const backup = possible.find((t) => t.dep > ride.dep);
  const missed =
    ride && elapsed > latest && elapsed < (inbound ? start! : ride.finish);
  const late = inbound && ride && start != null ? ride.finish - start : 0;
  const stops: Stage[] = [];
  function point(at: number | null, name: string, hint: string) {
    if (at !== null) stops.push({ at, name, hint });
  }
  if (inbound)
    point(wake, 'Подъём', duration(plan.ready_minutes || 0) + ' на сборы');
  else point(end, 'Конец смены', 'По личному графику');
  if (depart != null && (inbound || back !== end || ride))
    point(
      depart,
      inbound ? 'Выйти из дома' : 'Выйти с завода',
      ride
        ? 'Крайний выход в ' + pretty(ride.latest) + ' с учётом посадки'
        : 'По времени в пути из графика',
    );
  if (ride) {
    const access = (inbound ? plan.home_minutes : plan.site_minutes) ?? 0;
    const dest = (inbound ? plan.site_minutes : plan.home_minutes) ?? 0;
    const station = ride.leave + access;
    const stations = d.personal_rail?.defaults;
    point(
      station,
      stations
        ? String(inbound ? stations.destination : stations.station)
        : 'На станции',
      duration(access) + ' в пути · до рейса ' + duration(ride.dep - station),
    );
    point(
      ride.dep,
      'Электричка № ' + ride.number,
      duration(ride.arr - ride.dep) +
        ' в поезде' +
        (ride.delay ? ' · задержка ' + ride.delay + ' мин' : ''),
    );
    point(
      ride.arr,
      stations
        ? String(inbound ? stations.station : stations.destination)
        : 'Прибытие на станцию',
      duration(dest) + (inbound ? ' до завода' : ' до дома'),
    );
  }
  if (inbound) {
    if (ride && site !== start)
      point(
        site,
        'На заводе',
        late > 0
          ? 'Опоздание на ' + duration(late)
          : 'До смены ' + duration(-late),
      );
    point(
      start,
      'Начало смены',
      end != null ? 'До ' + pretty(end) : 'Конец пока не указан',
    );
  } else point(finish, 'Дома', 'Расчётное время прибытия');
  stops.sort((a, b) => a.at - b.at);

  async function pick(t?: ShiftRide) {
    wait(true);
    fail('');
    notify('');
    try {
      await api('changes', {
        username: d.username,
        calendar_revision: d.calendar_revision,
        changes: [
          {
            kind: 'shift_ride',
            id: day + '.' + way,
            version: choice?.version ?? 0,
            data: t
              ? {
                  date: day,
                  direction: way,
                  trip: t.id,
                  after: elapsed > t.leave ? elapsed : null,
                }
              : null,
          },
        ],
      });
      await reload();
      expand(false);
      haptic('medium');
      notify(t ? 'Маршрут и напоминания обновлены' : 'Автоподбор включён');
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  const inMotion =
    depart != null && elapsed > depart && finish != null && elapsed < finish;
  const trainDue = ride && inMotion && elapsed < ride.dep;
  const target = inMotion ? (trainDue ? ride.dep : finish) : undefined;
  const detail = trainDue
    ? 'Рейс № ' + ride.number + ' · ' + pretty(ride.dep)
    : inMotion
      ? 'По плану в ' + pretty(finish)
      : depart != null
        ? 'Выход в ' +
          pretty(depart) +
          (finish != null ? ' · ' + duration(finish - depart) + ' в пути' : '')
        : start != null
          ? 'Начало в ' + pretty(start)
          : 'Настрой время смены';
  return (
    <>
      <Panorama
        day={day}
        origin={
          !!d.personal_rail && inbound && depart != null && elapsed <= depart
        }
        leave={depart}
        target={target}
        title={
          trainDue
            ? 'До электрички'
            : inMotion
              ? inbound
                ? 'До завода'
                : 'До дома'
              : inbound
                ? 'На практику'
                : 'Домой'
        }
        value={
          finish !== null
            ? pretty(finish)
            : depart !== null
              ? pretty(depart)
              : 'Смена ' + (plan.shift || '')
        }
        detail={detail}
      />
      <div class="sp-switch" {...swipe} role="group" aria-label="Направление">
        {(['in', 'out'] as const).map((v) => (
          <button
            type="button"
            key={v}
            disabled={busy}
            aria-pressed={way === v}
            onClick={() => {
              choose(v);
              expand(false);
              notify('');
              fail('');
              haptic('light');
            }}
          >
            <Icon name={v === 'in' ? 'factory' : 'door-open'} size={18} />
            {v === 'in' ? 'На практику' : 'Домой'}
          </button>
        ))}
      </div>
      {!ride && personal?.(way)}
      <section class="sp-ticket" key={way}>
        <div class="sp-info">
          <span>
            {ride
              ? 'По расписанию'
              : plan.rail && depart != null
                ? 'Запасной путь'
                : 'По графику'}
          </span>
          <b>
            {ride
              ? late > 0
                ? 'Опоздание ' + duration(late)
                : ride.delay
                  ? 'Задержка ' + duration(ride.delay)
                  : inbound
                    ? late === 0
                      ? 'К началу'
                      : 'Запас ' + duration(-late)
                    : 'Дома в ' + pretty(ride.finish)
              : plan.shift
                ? 'Смена ' + plan.shift
                : 'Практика'}
          </b>
        </div>
        {missed && (
          <div class="sp-late" role="status">
            {inbound ? 'Ещё дома?' : 'Ещё на заводе?'}{' '}
            {backup ? (
              <button disabled={busy} onClick={() => pick(backup)}>
                Перейти на рейс в {pretty(backup.dep)}
                {inbound && start != null && backup.finish > start
                  ? ' · опоздание ' + duration(backup.finish - start)
                  : ''}
              </button>
            ) : (
              'Более поздних рейсов в расписании нет.'
            )}
          </div>
        )}
        {stops.length > 0 && (
          <RouteSteps
            key={ride?.id ?? way}
            steps={stops}
            day={day}
            elapsed={elapsed}
          />
        )}
        {ride && (
          <div class="sp-alternatives">
            <button
              type="button"
              aria-expanded={more}
              onClick={() => expand(!more)}
            >
              <Icon name="swap" size={19} />
              <span>
                Другие рейсы
                <small>
                  {backup
                    ? 'Следующий в ' + pretty(backup.dep)
                    : possible.length
                      ? 'Можно выехать раньше'
                      : 'Нет доступных позже'}
                </small>
              </span>
              <Icon name="caret-down" size={15} />
            </button>
            {more && (
              <>
                <small>
                  Выбор действует на эту дату. Напоминания NYX изменятся вместе
                  с маршрутом.
                </small>
                {possible.map((t) => (
                  <button key={t.id} disabled={busy} onClick={() => pick(t)}>
                    <span>
                      {pretty(t.dep)} → {pretty(t.finish)}
                      <small>
                        № {t.number} · выход{' '}
                        {pretty(Math.max(t.leave, elapsed))}
                        {inbound && start != null && t.finish > start
                          ? ' · позже на ' + duration(t.finish - start)
                          : ''}
                      </small>
                    </span>
                    <Icon name="caret-right" size={16} />
                  </button>
                ))}
                {choice && (
                  <button disabled={busy} onClick={() => pick()}>
                    Вернуть автоподбор
                  </button>
                )}
                <button onClick={() => add(way)}>
                  Добавить рейс <Icon name="plus" size={16} />
                </button>
              </>
            )}
          </div>
        )}
        {plan.rail && !ride && (inbound ? start : end) != null ? (
          <div class="sp-empty">
            <p>
              Подходящих рейсов в сохранённом расписании нет.
              {depart != null ? ' Показано время из графика.' : ''}
            </p>
            {!personal && (
              <button onClick={() => add(way)}>Добавить рейс</button>
            )}
          </div>
        ) : (
          (!stops.length || depart == null || (!inbound && finish == null)) && (
            <div class="sp-empty">
              <p>Задай время смены и дорогу, чтобы рассчитать маршрут.</p>
              <button onClick={configure}>Заполнить график</button>
            </div>
          )
        )}
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </section>
      {ride && personal?.(way)}
      {plan.route_note && (
        <p class="sp-note">
          <Icon name="map-pin" size={18} />
          {plan.route_note}
        </p>
      )}
    </>
  );
}
