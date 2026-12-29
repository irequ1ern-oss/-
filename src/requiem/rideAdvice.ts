import bells from '../../data/bells.json';
import { toMinutes, type Clock } from '../core/time';
import { type Desk, hm } from './client';
import { firstExam } from './Commute';
import { duration, travelSetup } from './HomeJourney';
import { railBoard, railTiming, type Way } from './railPlan';

type Time = Pick<Clock, 'minutes' | 'date'>;

export function currentPairEnd(d: Pick<Desk, 'lessons'>, at: number) {
  const block = bells.find(
    (b) => toMinutes(b.start) <= at && toMinutes(b.end) > at,
  );
  const lessons = d.lessons.filter((l) =>
    block
      ? l.start >= block.start && l.end <= block.end
      : toMinutes(l.start) <= at && at < toMinutes(l.end),
  );
  if (!lessons.some((l) => toMinutes(l.start) <= at)) return null;
  const end = Math.max(...lessons.map((l) => toMinutes(l.end)));
  return end > at ? end : null;
}

export function rideAdvice(d: Desk, way: Way, clock: Time, preference = 'end') {
  const { p, access, cushion, boarding } = travelSetup(d);
  const inbound = way === 'in';
  const today = clock.date === d.date;
  const now = today ? clock.minutes : 0;
  const last = d.lessons.at(-1)?.end;
  const end = Math.max(now, last ? toMinutes(last) : now);
  const pair = today && !inbound ? currentPairEnd(d, now) : null;
  const release = preference.includes(':')
    ? Math.max(now, toMinutes(preference))
    : preference === 'now'
      ? now
      : preference === 'pair' && pair != null
        ? pair
        : end;
  const board = railBoard(d, way, clock);
  const lastMile = typeof p.last_mile === 'number' ? p.last_mile : null;
  const walk = inbound ? lastMile : access;
  const first = firstExam(d)?.start ?? d.lessons[0]?.start;
  const deadline =
    inbound && first && (!today || now < toMinutes(first))
      ? toMinutes(first)
      : null;
  const trains = board.active
    .filter((t) => !t.past)
    .map((t) => ({
      ...t,
      ...railTiming(t.dep, walk, cushion, boarding),
      number: String(t.entry.data.number),
      finish: inbound
        ? t.arr + access
        : lastMile == null
          ? t.arr
          : t.arr + lastMile,
    }));
  const reachable = trains.filter((t) => t.latest == null || t.latest >= now);
  const find = (at: number) =>
    reachable.find((t) => t.latest == null || t.latest >= at);
  const before = find(now);
  const after = pair == null ? undefined : find(pair);
  const choices =
    pair == null
      ? []
      : [
          { key: 'now', label: 'Сейчас', train: before },
          { key: 'pair', label: 'После пары', train: after },
          ...(end > pair
            ? [{ key: 'end', label: 'После всех', train: find(end) }]
            : []),
        ];
  const by =
    deadline == null
      ? undefined
      : reachable.filter((t) => t.finish <= deadline).at(-1);
  const pick = inbound ? (by ?? before) : find(release);
  const leave =
    pick?.leave == null ? null : Math.max(inbound ? now : release, pick.leave);
  const late =
    deadline != null && pick ? Math.max(0, pick.finish - deadline) : 0;
  const gap = before && after ? after.finish - before.finish : null;
  const noTime = walk != null && trains[0] && trains[0].latest! < now;
  const reason =
    gap != null
      ? gap === 0
        ? 'Можно досидеть пару и успеть на ту же электричку.'
        : gap > 0
          ? 'После пары приедешь на ' + duration(gap) + ' позже.'
          : 'Поздний рейс приедет раньше на ' + duration(-gap) + '.'
      : pair && before && !after
        ? 'После пары до последней электрички уже не успеть.'
        : '';
  const note = late
    ? 'К началу не успеваешь. В колледже в ' +
      hm(pick?.finish) +
      ' · +' +
      duration(late)
    : noTime
      ? 'На рейс в ' +
        hm(trains[0].dep) +
        ' уже не успеть ' +
        (inbound ? 'из дома.' : 'из колледжа.')
      : pick?.latest != null && leave != null && leave > pick.leave!
        ? 'Остался только запас на посадку. Выйти до ' + hm(pick.latest) + '.'
        : '';
  return {
    inbound,
    board,
    choices,
    release,
    pair,
    end,
    now,
    reason,
    pick,
    leave,
    late,
    note,
    deadline,
    selected: preference === 'end' && pair === end ? 'pair' : preference,
  };
}

export type Advice = ReturnType<typeof rideAdvice>;

export function alarmTime(
  leave: number,
  reminders: NonNullable<NonNullable<Desk['personal_rail']>['reminders']>,
) {
  const at = leave - reminders.lead;
  const t = ((at % 1440) + 1440) % 1440;
  const start = toMinutes(reminders.start),
    end = toMinutes(reminders.end);
  const quiet =
    reminders.quiet &&
    (start < end ? t >= start && t < end : t >= start || t < end);
  return { at, quiet };
}
