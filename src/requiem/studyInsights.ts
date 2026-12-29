import { dayTrips } from './railPlan';
import bells from '../../data/bells.json';
import { addDays, isValidTime, toMinutes, weekdayIndex } from '../core/time';
import type { Desk, Entry, Lesson } from './client';

const counts = () => ({
  present: 0,
  absent: 0,
  late: 0,
  excused: 0,
  partial: 0,
});
export type Counts = ReturnType<typeof counts>;
export function counted(c: Counts) {
  return c.present + c.late + c.partial + c.absent;
}
export function percentage(c: Counts) {
  const total = counted(c);
  return total
    ? Math.round((1000 * (c.present + c.late + c.partial)) / total) / 10
    : null;
}
export const defaultTarget = 80;
export function attendanceTone(rate: number | null, target = defaultTarget) {
  if (rate === null) return 'unrated';
  if (rate < 50) return 'ruby';
  const gap = target - rate;
  if (gap > 20) return 'coral';
  if (gap > 10) return 'apricot';
  if (gap > 5) return 'honey';
  if (gap > 0) return 'pistachio';
  return rate >= 95 ? 'lagoon' : 'jade';
}

type TeacherSubject = { counts: Counts; rows: Entry[] };
export function groupTeachers(
  rows: Entry[],
  desk: Pick<Desk, 'records' | 'subjects'>,
  catalog: string[] = [],
) {
  const personal = new Map(
    desk.records
      .filter((r) => r.kind === 'subject')
      .map((r) => [r.id, String(r.data.teacher ?? '').trim()]),
  );
  // Lesson staff can change. One subject always has a single attendance history.
  const subjects = new Map<string, TeacherSubject>();
  for (const id of catalog) subjects.set(id, { counts: counts(), rows: [] });
  for (const row of rows) {
    if (row.kind !== 'attendance' || row.schedule_conflict) continue;
    const id = String(row.data.subject);
    const status = String(row.data.status) as keyof Counts;
    const subject: TeacherSubject = subjects.get(id) ?? {
      counts: counts(),
      rows: [],
    };
    if (!Object.hasOwn(subject.counts, status)) continue;
    subject.counts[status]++;
    subject.rows.push(row);
    subjects.set(id, subject);
  }
  const teachers = new Map<
    string,
    { name: string; subjects: Map<string, TeacherSubject> }
  >();
  const clean = (value: unknown) =>
    String(value ?? '')
      .trim()
      .replace(/\s+/gu, ' ');
  for (const [id, subject] of subjects) {
    let name = clean(desk.subjects[id]?.teacher) || clean(personal.get(id));
    if (!name && subject.rows.length) {
      // Only infer a missing default if all the lesson records agree.
      const first = clean(subject.rows[0].data.teacher);
      const normalized = first.toLocaleLowerCase('ru');
      if (
        first &&
        subject.rows.every(
          (r) => clean(r.data.teacher).toLocaleLowerCase('ru') === normalized,
        )
      ) {
        name = first;
      }
    }
    const key = name.toLocaleLowerCase('ru');
    const group = teachers.get(key) ?? {
      name,
      subjects: new Map<string, TeacherSubject>(),
    };
    group.subjects.set(id, subject);
    teachers.set(key, group);
  }
  return [...teachers.values()].sort(
    (a, b) =>
      Number(!a.name) - Number(!b.name) || a.name.localeCompare(b.name, 'ru'),
  );
}

function aggregate(records: Entry[], start: string, end: string) {
  const total = counts(),
    days = new Set<string>(),
    subjects = new Map<string, Counts>();
  const weekdays = Array.from({ length: 7 }, counts);
  const loggedDates = Array.from({ length: 7 }, () => new Set<string>());
  const missedDates = Array.from({ length: 7 }, () => new Set<string>());
  let missedMinutes = 0,
    knownMinutes = 0,
    makeupCount = 0,
    makeupMinutes = 0;
  for (const row of records) {
    if (
      row.kind !== 'makeup' ||
      String(row.data.date) < start ||
      String(row.data.date) > end
    )
      continue;
    makeupCount++;
    makeupMinutes += Number(row.data.minutes ?? 0);
  }
  for (const { kind, data, schedule_conflict } of records) {
    if (kind !== 'attendance' || schedule_conflict) continue;
    const day = String(data.date),
      status = String(data.status);
    if (day < start || day > end || !Object.hasOwn(total, status)) continue;
    const key = status as keyof Counts;
    const subject = String(data.subject);
    days.add(day);
    total[key]++;
    const group = subjects.get(subject) ?? counts();
    group[key]++;
    subjects.set(subject, group);
    const wd = weekdayIndex(day);
    weekdays[wd][key]++;
    if (key !== 'excused') loggedDates[wd].add(day);
    if (key === 'absent') missedDates[wd].add(day);
    if (isValidTime(data.start) && isValidTime(data.end)) {
      const duration = Math.max(0, toMinutes(data.end) - toMinutes(data.start));
      if (key === 'present') knownMinutes += duration;
      if (key === 'absent') missedMinutes += duration;
      if (key === 'partial') {
        const present = Number(data.minutes_present);
        knownMinutes += present;
        missedMinutes += duration - present;
      }
    }
  }
  return {
    total,
    days: days.size,
    subjects,
    weekdays,
    missedMinutes,
    knownMinutes,
    makeupCount,
    makeupMinutes,
    weeklyDates: loggedDates.map((dates, i) => ({
      dates: [...dates]
        .sort()
        .map((date) => ({ date, missed: missedDates[i].has(date) })),
      logged: dates.size,
      missed: missedDates[i].size,
    })),
  };
}
export function attendanceWindow(
  d: Pick<Desk, 'records' | 'semester'>,
  end: string,
  days: number,
) {
  const first = d.semester?.first;
  if (!first || end < first) return { records: d.records, days };
  return {
    records: d.records.filter(
      (r) =>
        !['attendance', 'makeup'].includes(r.kind) ||
        String(r.data.date) >= first,
    ),
    days: Math.min(
      days,
      1 + Math.round((Date.parse(end) - Date.parse(first)) / 86400000),
    ),
  };
}

// A calendar report covers that month, while a rolling window ends on the selected day.
// In either case future lessons must not affect attendance.
export function studyPeriod(
  d: Pick<Desk, 'records' | 'semester' | 'date' | 'today'>,
  period: number | 'month',
) {
  let end = d.date < d.today ? d.date : d.today;
  if (period === 'month' && end.slice(0, 7) < d.today.slice(0, 7)) {
    const next = addDays(end.slice(0, 7) + '-01', 32);
    end = addDays(next.slice(0, 7) + '-01', -1);
  } else if (period === 'month') {
    end = d.today;
  }
  const days = period === 'month' ? Number(end.slice(-2)) : period;
  return { end, ...attendanceWindow(d, end, days) };
}

export function studyInsights(records: Entry[], end: string, length: number) {
  const start = addDays(end, 1 - length);
  const current = aggregate(records, start, end);
  const previous = aggregate(
    records,
    addDays(start, -length),
    addDays(start, -1),
  );
  return { start, end, current, previous };
}

export interface Preset {
  title: string;
  starts: string[];
}
export function dayPresets(lessons: Lesson[]): Preset[] {
  if (!lessons.length) return [];
  const sorted = [...lessons].sort((a, b) => a.start.localeCompare(b.start));
  const groups: Lesson[][] = [];
  for (const lesson of sorted) {
    const pair = bells.find(
      (b) => lesson.start >= b.start && lesson.start < b.end,
    );
    const last = groups.at(-1);
    if (pair && last && last[0].start >= pair.start && last[0].start < pair.end)
      last.push(lesson);
    else groups.push([lesson]);
  }
  const starts = (items: Lesson[]) => items.map((l) => l.start);
  const choices = [{ title: 'Полный день', starts: [] as string[] }];
  if (groups.length > 1) {
    choices.push({
      title: 'Прийти к ' + groups[1][0].start,
      starts: starts(groups[0]),
    });
    for (const group of groups.slice(0, -1)) {
      const last = group[group.length - 1];
      choices.push({
        title: 'Уйти в ' + last.end,
        starts: starts(sorted.filter((l) => l.start > last.start)),
      });
    }
  }
  choices.push({ title: 'Остаться дома', starts: starts(sorted) });
  return choices;
}

export function trainPresets(
  d: Pick<Desk, 'date' | 'records' | 'lessons' | 'personal_rail'>,
) {
  if (d.records.some((r) => r.kind === 'commute' && r.data.mode === 'duration'))
    return [];
  const legacy = !d.records.some((r) => r.kind === 'commute');
  const route =
    d.records.find((r) => r.kind === 'travel')?.data ??
    d.personal_rail?.defaults;
  const access =
    Number(route?.metro ?? (legacy ? 28 : 0)) +
    Number(route?.walk ?? (legacy ? 12 : 0)) +
    Number(route?.cushion ?? (legacy ? 20 : 0));
  return dayTrips(d)
    .filter((r) => r.data.direction === 'out' && !r.data.cancelled)
    .flatMap((r) => {
      if (!isValidTime(r.data.departure)) return [];
      const departure = toMinutes(r.data.departure) + Number(r.data.delay ?? 0);
      const leave = departure - access;
      if (leave < 0 || !d.lessons.some((l) => toMinutes(l.end) <= leave))
        return [];
      return [
        {
          id: r.id,
          number: String(r.data.number),
          departure,
          leave,
          starts: d.lessons
            .filter((l) => toMinutes(l.end) > leave)
            .map((l) => l.start),
        },
      ];
    })
    .sort((a, b) => a.departure - b.departure);
}

// Buckets are consecutive calendar intervals. An unmarked interval is a gap, never a zero.
export function attendanceTrend(records: Entry[], end: string, length: number) {
  const start = addDays(end, 1 - length);
  const step = Math.ceil(length / (length === 90 ? 9 : 7));
  return Array.from({ length: Math.ceil(length / step) }, (_, i) => {
    const from = addDays(start, i * step),
      to = addDays(start, Math.min(length, (i + 1) * step) - 1);
    const { total } = aggregate(records, from, to);
    return {
      from,
      to,
      rate: percentage(total),
      attended: counted(total) - total.absent,
      total: counted(total),
    };
  });
}
