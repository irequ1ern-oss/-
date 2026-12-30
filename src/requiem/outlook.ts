import { toMinutes } from '../core/time';
import { currentMargin, belowGoal } from './attendanceProjection';
import type { Desk, Stat, StudyEvent, Entry } from './client';

type Slot = { subject: string; start: string; end: string };
export type CalendarDay = {
  date: string;
  state: 'scheduled' | 'pending' | 'off' | 'practice' | 'break';
  events: StudyEvent[];
  slots: Slot[];
};
export type Horizon = {
  today: string;
  username: string;
  revision: string;
  days: CalendarDay[];
};
export type PlannedSlot = Slot & {
  date: string;
  id: string;
  amount: number;
  required: boolean;
  reason: string;
};
export const asPercent = (n: number | null) =>
  n == null
    ? '—'
    : n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
const shortDate = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'short',
  timeZone: 'UTC',
});
export const shortDay = (day: string) =>
  shortDate.format(new Date(day + 'T12:00Z')).replace(/\.$/, '');
const rate = (earned: number, total: number) =>
  total ? Math.round((1000 * earned) / total) / 10 : null;
const signature = (day: string, s: Slot) =>
  [day, s.start, s.end, s.subject].join('|');
export type StudyData = Pick<
  Desk,
  'records' | 'stats' | 'today' | 'semester' | 'subjects'
>;

export function planLessons(d: StudyData, days: CalendarDay[], minute: number) {
  const stats = new Map(d.stats.map((s) => [s.subject, s]));
  const marked = new Set<string>(),
    mandatory = new Map<string, string>(),
    debts = new Set<string>(),
    required = new Set<string>();
  for (const r of d.records) {
    const v = r.data,
      s = String(v.subject);
    if (r.kind === 'attendance' && !r.schedule_conflict)
      marked.add(
        signature(String(v.date), {
          subject: s,
          start: String(v.start),
          end: String(v.end),
        }),
      );
    if (r.kind === 'critical')
      mandatory.set(v.date + '|' + v.start, String(v.title));
    if (r.kind === 'subject' && v.required) required.add(s);
    if (r.kind === 'task' && v.category === 'debt' && !v.done) debts.add(s);
  }
  return days
    .flatMap(({ date, slots }) =>
      slots.flatMap((slot) => {
        const id = signature(date, slot),
          stat = stats.get(slot.subject);
        if (
          !stat ||
          marked.has(id) ||
          date < d.today ||
          (date === d.today && toMinutes(slot.end) <= minute)
        )
          return [];
        const reason =
          mandatory.get(date + '|' + slot.start) ||
          (required.has(slot.subject) ? 'Обязательное занятие' : '') ||
          (debts.has(slot.subject) ? 'Есть долг' : '');
        return [
          {
            ...slot,
            id,
            date,
            amount:
              stat.unit === 'мин'
                ? toMinutes(slot.end) - toMinutes(slot.start)
                : 1,
            reason,
            required:
              required.has(slot.subject) ||
              mandatory.has(date + '|' + slot.start),
          },
        ];
      }),
    )
    .sort((a, b) => a.id.localeCompare(b.id));
}

function startingPoint(stat: Stat, fresh: boolean) {
  return fresh
    ? { ...stat, attended: 0, total: 0, remaining: null, percent: null }
    : stat;
}

// First point at which the target is reached and held after all chosen skips.
// Stop at the semester boundary and respect a manually declared remaining limit.
export function recoveryPath(
  stat: Stat,
  slots: PlannedSlot[],
  skip: Set<string>,
) {
  let { attended, total, remaining } = stat;
  const last = slots.reduce((max, s, i) => (skip.has(s.id) ? i : max), -1);
  // Unselected classes through the last proposed absence are part of the plan.
  for (const s of slots.slice(0, last + 1)) {
    total += s.amount;
    if (!skip.has(s.id)) attended += s.amount;
    if (remaining != null) remaining -= s.amount;
  }
  const margin = currentMargin(attended, total, stat.target, stat.safety ?? 0);
  const short =
    remaining != null &&
    (remaining < 0 ||
      (margin.kind === 'recovery' && remaining < margin.needed));
  let visit: PlannedSlot | undefined;
  if (!short && margin.kind === 'recovery') {
    let needed = margin.needed;
    for (const s of slots.slice(last + 1)) {
      if (remaining != null) {
        if (remaining < s.amount) break;
        remaining -= s.amount;
      }
      needed -= s.amount;
      if (needed <= 0) {
        visit = s;
        break;
      }
    }
  }
  return { visit, margin, short };
}
export function recoverySlot(
  stat: Stat,
  slots: PlannedSlot[],
  skip: Set<string>,
) {
  return recoveryPath(stat, slots, skip).visit;
}

export function weekPlan(
  d: StudyData,
  all: PlannedSlot[],
  days: CalendarDay[],
  offset: number,
  skip: Set<string>,
) {
  const week = days.slice(offset, offset + 7);
  const start = week[0].date,
    end = week[week.length - 1].date;
  const slots = all.filter((s) => s.date >= start && s.date <= end);
  const visible = new Set(slots.map((s) => s.id));
  const active = new Set([...skip].filter((id) => visible.has(id)));
  const boundary = d.semester?.first;
  const future = (date: string) =>
    !!boundary && d.today < boundary && date >= boundary;
  const impact = slots.map((s) => s.subject);
  const groups = d.stats
    .flatMap((base) => {
      const bySubject = all.filter((s) => s.subject === base.subject);
      const first = slots.find((s) => s.subject === base.subject);
      if (!first) return [];
      const reset = future(first.date);
      const stat = startingPoint(base, reset);
      const horizon = bySubject.filter((s) => future(s.date) === reset);
      const projected = horizon.filter((s) => s.date <= end);
      const selected = projected.filter((s) => active.has(s.id));
      const sum = (rows: PlannedSlot[]) =>
        rows.reduce((n, r) => n + r.amount, 0);
      const possible = sum(projected),
        lost = sum(selected);
      const total = stat.total + possible,
        earned = stat.attended + possible;
      const after = earned - lost;
      const crossed = after * 100 < total * stat.target;
      const margin = currentMargin(after, total, stat.target, stat.safety ?? 0);
      const reserve = margin.kind === 'reserve' ? margin.available : null;
      const recovery = recoverySlot(stat, horizon, active);
      const conflict = stat.remaining != null && possible > stat.remaining;
      const next =
        selected.find((s) => s.reason) ??
        selected[0] ??
        slots.find((s) => s.subject === base.subject && s.reason) ??
        first;
      const attention = !!next.reason || crossed || belowGoal(stat) || conflict;
      return [
        {
          stat,
          next,
          full: rate(earned, total),
          result: rate(after, total),
          crossed,
          attention,
          conflict,
          reserve,
          margin,
          recovery,
          selected: selected.length,
          reset,
          order: impact.indexOf(base.subject),
        },
      ];
    })
    .sort(
      (a, b) =>
        Number(!!b.selected) - Number(!!a.selected) ||
        Number(b.attention) - Number(a.attention) ||
        Number(!!b.next.reason) - Number(!!a.next.reason) ||
        Number(b.crossed) - Number(a.crossed) ||
        a.order - b.order,
    );
  return { week, slots, active, groups };
}

export type Honors = {
  fives: number;
  fours: number;
  lower: number;
  left: number;
  gia: number;
  gia_status: 'pending' | 'excellent' | 'other';
};
export const initialHonors: Honors = {
  fives: 0,
  fours: 0,
  lower: 0,
  left: 0,
  gia: 0,
  gia_status: 'pending',
};
// ГИА is counted exactly once. Unknowns stay unknown until a student enters them.
export function honorsPlan(h: Honors) {
  const done = h.fives + h.fours + h.lower;
  const total = done + h.left + h.gia;
  const threshold = Math.ceil((total * 3) / 4);
  const need = Math.max(0, threshold - h.fives - h.gia);
  const fix = Math.max(0, need - h.left);
  const completed =
    !!total && done > 0 && h.gia > 0 && !h.left && h.gia_status === 'excellent';
  const blocked = !!h.lower || h.gia_status === 'other' || !!fix;
  return {
    done,
    threshold,
    total,
    need,
    fix,
    completed,
    blocked,
    current: rate(h.fives, done),
    best:
      h.gia_status === 'other' ? null : rate(h.fives + h.gia + h.left, total),
    allowable: Math.max(0, h.left - need),
  };
}

export function gradesReport(entries: Entry[], stats: Stat[]) {
  const rows = entries
    .filter((a) => a.kind === 'grade')
    .sort(
      (a, b) =>
        String(a.data.date).localeCompare(String(b.data.date)) ||
        a.id.localeCompare(b.id),
    );
  const goals = new Map(stats.map((s) => [s.subject, s.grades.target]));
  const bySubject = new Map<string, Entry[]>();
  const series: { date: string; mean: number; count: number }[] = [];
  let sum = 0;
  for (const [i, r] of rows.entries()) {
    const key = String(r.data.subject);
    const list = bySubject.get(key) ?? [];
    list.push(r);
    bySubject.set(key, list);
    sum += Number(r.data.grade);
    if (rows[i + 1]?.data.date !== r.data.date)
      series.push({
        date: String(r.data.date),
        mean: sum / (i + 1),
        count: i + 1,
      });
  }
  const subjects = Array.from(bySubject, ([key, list]) => {
    const target = goals.get(key) ?? 4;
    const points = list.reduce((s, r) => s + Number(r.data.grade), 0),
      gap = target * list.length - points;
    return {
      key,
      rows: list.reverse(),
      average: points / list.length,
      target,
      need: gap <= 0 ? 0 : target === 5 ? null : Math.ceil(gap / (5 - target)),
    };
  }).sort(
    (a, b) =>
      a.average - a.target - (b.average - b.target) ||
      a.key.localeCompare(b.key),
  );
  return { subjects, series, mean: rows.length ? sum / rows.length : null };
}
