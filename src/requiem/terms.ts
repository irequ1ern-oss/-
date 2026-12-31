import type { Desk, Entry } from './client';
import { diaryStats } from './practice';
import { workSummary } from './progress';
import { creditOf, creditScore, gradesIn, termBounds } from './studyInsights';

export type Term = NonNullable<Desk['semester']>;
export type Season = 'autumn' | 'spring';
export type Lens = Season | 'compare';
export const seasonAt = (t: Term, day: string): Season =>
  day >= t.first ? 'spring' : 'autumn';
export const seasonName = (t: Term, season: Season) =>
  season === 'autumn'
    ? 'Осень ' + t.last.slice(0, 4)
    : 'Весна ' + t.first.slice(0, 4);

export function boundary(t: Term, day: string) {
  return day === t.last
    ? 'Конец семестра'
    : day === t.first
      ? 'Начало семестра'
      : '';
}

type Source = Pick<Desk, 'today' | 'records'>;
function dated(a: Entry, b: Entry) {
  return (
    String(a.data.date).localeCompare(String(b.data.date)) ||
    a.id.localeCompare(b.id)
  );
}
export function average(grades: Entry[]) {
  return grades.length
    ? Math.round(
        (grades.reduce((n, r) => n + Number(r.data.grade), 0) * 100) /
          grades.length,
      ) / 100
    : null;
}

export function termReport(d: Source, t: Term, season: Season) {
  const spring = season === 'spring';
  const { start, end } = termBounds(
    { ...d, semester: t },
    spring ? t.first : t.last,
  );
  const started = !spring || d.today >= t.first;
  const closed = !spring && d.today > t.last;
  const during = (day: string) => day >= start && day <= end;
  const attendance: Entry[] = [],
    works: Entry[] = [],
    carry: Entry[] = [],
    shifts: Entry[] = [];
  for (const r of d.records) {
    if (r.schedule_conflict) continue;
    if (
      r.kind === 'attendance' &&
      during(String(r.data.date)) &&
      creditOf(r)[1]
    )
      attendance.push(r);
    if (r.kind === 'shift_log' && during(r.id)) shifts.push(r);
    if (
      r.kind !== 'task' ||
      r.data.category === 'personal' ||
      r.data.category === 'reminder'
    )
      continue;
    // A work belongs to its deadline, even when completed later. No duplicate is created.
    const due = String(r.data.due);
    if (spring && due < t.first && !r.data.done) carry.push(r);
    if (spring ? due >= t.first : due <= t.last) works.push(r);
  }
  const grades = gradesIn(d.records, start, end, d.today).sort(dated);
  attendance.sort(dated);
  const days = [...new Set(attendance.map((r) => String(r.data.date)))];
  return {
    season,
    started,
    closed,
    start,
    end,
    grades,
    attendance,
    days,
    score: creditScore(attendance),
    mean: average(grades),
    fives: grades.filter((r) => r.data.grade === 5).length,
    works,
    carry,
    progress: workSummary(works),
    practice: diaryStats(shifts),
  };
}
export type Report = ReturnType<typeof termReport>;

export function compareTerms(a: Report, b: Report, equalStart: boolean) {
  const nDays = Math.min(a.days.length, b.days.length);
  const nGrades = Math.min(a.grades.length, b.grades.length);
  const sample = (report: Report) => {
    const attendance =
      equalStart && nDays
        ? report.attendance.filter(
            (r) => String(r.data.date) <= report.days[nDays - 1],
          )
        : report.attendance;
    const grades =
      equalStart && nGrades ? report.grades.slice(0, nGrades) : report.grades;
    const subjects = new Map<
      string,
      { grades: Entry[]; attendance: Entry[] }
    >();
    for (const r of [...attendance, ...grades]) {
      const key = String(r.data.subject);
      const group = subjects.get(key) ?? { grades: [], attendance: [] };
      if (r.kind === 'grade') group.grades.push(r);
      else group.attendance.push(r);
      subjects.set(key, group);
    }
    const rows = new Map(
      Array.from(subjects, ([id, x]) => [
        id,
        { mean: average(x.grades), rate: creditScore(x.attendance).rate },
      ]),
    );
    return {
      score: creditScore(attendance),
      mean: average(grades),
      rows,
      count: grades.length,
    };
  };
  const old = sample(a),
    current = sample(b);
  return {
    old,
    current,
    nDays,
    nGrades,
    subjects: [...new Set([...old.rows.keys(), ...current.rows.keys()])],
  };
}
