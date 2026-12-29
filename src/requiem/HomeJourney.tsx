import { itinerary } from './practice';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { toMinutes } from '../core/time';
import { hm, type Desk } from './client';
import { commute, firstExam, type CommuteDesk } from './Commute';
import { useClock } from './useClock';

type Schedule = CommuteDesk & Pick<Desk, 'date'>;
export function travelSetup(d: CommuteDesk) {
  const legacy = !d.semester && !commute(d).entry;
  const p =
    d.records.find((r) => r.kind === 'travel')?.data ??
    d.personal_rail?.defaults ??
    {};
  const metro = Number(p.metro ?? (legacy ? 28 : 0)),
    walk = Number(p.walk ?? (legacy ? 12 : 0));
  return {
    metro,
    walk,
    access: metro + walk,
    cushion: Number(p.cushion ?? (legacy ? 20 : 0)),
    boarding: Number(p.boarding ?? (legacy ? 15 : 0)),
    p,
  };
}

export function inboundConnection(d: Schedule, first: number) {
  const { p, access, cushion } = travelSetup(d);
  if (!commute(d).scheduled) return null;
  let latest: {
    number: string;
    dep: number;
    arr: number;
    college: number;
    leave: number | null;
  } | null = null;
  for (const entry of d.records) {
    const t = entry.data;
    if (
      entry.kind !== 'trip' ||
      t.direction !== 'in' ||
      t.date !== d.date ||
      t.cancelled
    )
      continue;
    const delay = Number(t.delay ?? 0);
    const dep = toMinutes(String(t.departure)) + delay;
    const arr = toMinutes(String(t.arrival)) + delay + (t.overnight ? 1440 : 0);
    if (
      arr + access > first ||
      (latest &&
        (latest.dep > dep || (latest.dep === dep && latest.arr <= arr)))
    )
      continue;
    latest = {
      number: String(t.number),
      dep,
      arr,
      college: arr + access,
      leave: p.last_mile == null ? null : dep - cushion - Number(p.last_mile),
    };
  }
  return latest;
}

export function inboundLeave(d: Schedule, first: number) {
  return inboundConnection(d, first)?.leave ?? null;
}
export function nextConnection(d: Schedule, release: number) {
  const { p, access, cushion, boarding } = travelSetup(d);
  return d.records
    .filter(
      (r) =>
        r.kind === 'trip' &&
        r.data.date === d.date &&
        r.data.direction === 'out' &&
        !r.data.cancelled,
    )
    .map(({ data: t }) => {
      const delay = Number(t.delay ?? 0);
      const dep = toMinutes(String(t.departure)) + delay;
      const arr =
        toMinutes(String(t.arrival)) + delay + (t.overnight ? 1440 : 0);
      return {
        dep,
        arr,
        delay,
        number: String(t.number),
        tight: dep - release - access < cushion,
        wait: dep - release - access,
        latest: dep - access - boarding,
        leave: Math.max(release, dep - access - cushion),
        destination: String(p.destination || 'Высадка'),
        home: p.last_mile == null ? null : arr + Number(p.last_mile),
      };
    })
    .filter((t) => t.latest >= release)
    .sort((a, b) => a.dep - b.dep || a.arr - b.arr)[0];
}
function journeyTime(minutes: number) {
  const offset = Math.floor(minutes / 1440);
  return (
    <>
      {hm(minutes % 1440)}
      {offset > 0 && <sup>+{offset}</sup>}
    </>
  );
}
export function departures(d: Desk, clock: { date: string; minutes: number }) {
  const route = commute(d);
  const last = d.lessons.at(-1),
    first = d.lessons[0];
  const practice = d.semester?.status === 'practice' ? d.semester.plan : null;
  const exam = firstExam(d);
  const start = exam?.start ?? first?.start;
  const outbound = last ? toMinutes(last.end) : null;
  const train =
    route.scheduled && outbound != null
      ? nextConnection(
          d,
          Math.max(outbound, d.date === clock.date ? clock.minutes : 0),
        )
      : null;
  const incoming =
    start && route.scheduled ? inboundConnection(d, toMinutes(start)) : null;
  const toCollege = !start
    ? null
    : route.scheduled
      ? (incoming?.leave ?? null)
      : typeof route.inbound === 'number'
        ? toMinutes(start) - route.inbound
        : null;
  const ride = practice
    ? itinerary(practice, d.semester?.routes?.[d.date])
    : null;
  const toSite = ride?.leave ?? null;
  const home = ride
    ? ride.back
    : route.scheduled
      ? train?.leave
      : typeof route.outbound === 'number'
        ? outbound
        : null;
  return { practice, exam, toSite, toCollege, home, train, incoming };
}
export function duration(n: number) {
  const h = Math.floor(n / 60),
    m = n % 60;
  return h ? h + ' ч' + (m ? ' ' + m + ' мин' : '') : m + ' мин';
}

export function HomeJourney({
  d,
  open,
  add,
}: {
  d: Desk;
  open: () => void;
  add: () => void;
}) {
  const { scheduled, outbound } = commute(d);
  const now = useClock();
  const [immediate, setImmediate] = useState(false);
  const today = now.date === d.date;
  const last = d.lessons.at(-1);
  const finish = last ? toMinutes(last.end) : null;
  const canCompare = today && finish !== null && now.minutes < finish;
  const earliest = today ? now.minutes : 0;
  const release =
    canCompare && immediate ? earliest : Math.max(finish ?? 0, earliest);
  const train = scheduled ? nextConnection(d, release) : undefined;
  if (!scheduled && typeof outbound !== 'number') {
    return (
      <button class="home-setup" onClick={open}>
        <Icon name="map-pin" size={23} />
        <span>
          Настроить маршрут<small>По времени в пути или по рейсам</small>
        </span>
        <Icon name="caret-right" size={17} />
      </button>
    );
  }
  const leave = canCompare && immediate ? earliest : (train?.leave ?? release);
  const arrival = train
    ? (train.home ?? train.arr)
    : release + Number(outbound);
  const empty = !scheduled && !today && !last;
  return (
    <div class="home-plan">
      {canCompare && (
        <div class="home-when" role="group" aria-label="Когда выйти домой">
          <button aria-pressed={!immediate} onClick={() => setImmediate(false)}>
            После занятий
          </button>
          <button aria-pressed={immediate} onClick={() => setImmediate(true)}>
            Сейчас
          </button>
        </div>
      )}
      {scheduled && !train ? (
        <div class="home-none">
          <span>
            {release
              ? 'После ' + hm(release) + ' нет подходящих рейсов'
              : 'На эту дату нет рейсов'}
          </span>
          <button onClick={d.personal_rail ? open : add}>
            <Icon name={d.personal_rail ? 'calendar-dots' : 'plus'} size={16} />
            {d.personal_rail ? 'Проверить расписание' : 'Добавить рейс'}
          </button>
        </div>
      ) : empty ? (
        <p>Занятий нет · в пути {duration(Number(outbound))}</p>
      ) : (
        <>
          <button class="home-route" onClick={open} aria-live="polite">
            <span>
              <small>Выход</small>
              <b>{journeyTime(leave)}</b>
            </span>
            <span class="home-line">
              <small>{duration(arrival - leave)}</small>
              <svg
                viewBox="0 0 100 24"
                preserveAspectRatio="none"
                aria-hidden="true"
              >
                <path
                  d="M5 18 C42 18 58 5 95 5"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-dasharray="3 3"
                />
              </svg>
            </span>
            <span>
              <small>{train && train.home === null ? 'Высадка' : 'Дома'}</small>
              <b>{journeyTime(arrival)}</b>
            </span>
          </button>
          {train && (
            <div class="home-ticket">
              <span>
                № {train.number} · {journeyTime(train.dep)} →{' '}
                {train.destination} · {journeyTime(train.arr)}
                {train.delay > 0 ? ' (+' + train.delay + ' мин)' : ''}
              </span>
              <small>
                {today && train.leave === earliest ? 'Пора выходить · ' : ''}
                Выйти не позднее {journeyTime(train.latest)}
              </small>
            </div>
          )}
        </>
      )}
      {!(d.personal_rail && scheduled && !train) && (
        <button class="home-more" onClick={open}>
          {scheduled ? 'Рейсы и маршрут' : 'Изменить маршрут'}
          <Icon name="caret-right" size={15} />
        </button>
      )}
    </div>
  );
}
