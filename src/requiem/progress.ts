import type { Entry, Fields, Attempt, Desk } from './client';

export const steps = {
  todo: 'Не начата',
  doing: 'В процессе',
  ready: 'Готова',
  defense: 'К защите',
  revise: 'На исправлении',
  submitted: 'Сдана',
};
export type Stage = keyof typeof steps;
export const stages = Object.keys(steps) as Stage[];
export function stageOf(data: Fields): Stage {
  if (data.done) return 'submitted';
  const step = data.stage as Stage;
  return step !== 'submitted' && stages.includes(step) ? step : 'todo';
}
export function moveTask(
  data: Fields,
  stage: Stage,
): Fields & { stage: Stage; done: boolean } {
  return { ...data, stage, done: stage === 'submitted' };
}
export function deadline(day: string, today: string) {
  if (day === today) return 'Сегодня';
  const date = new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    year: day.slice(0, 4) !== today.slice(0, 4) ? 'numeric' : undefined,
    timeZone: 'UTC',
  });
  return (day < today ? 'Просрочено · ' : 'До ') + date;
}
export function progress(rows: Entry[]) {
  const count = {
    todo: 0,
    doing: 0,
    ready: 0,
    defense: 0,
    revise: 0,
    submitted: 0,
  };
  let due = '';
  for (const { data } of rows) {
    count[stageOf(data)]++;
    if (!data.done && (!due || String(data.due) < due)) due = String(data.due);
  }
  return {
    count,
    due,
    total: rows.length,
    percent: rows.length
      ? Math.round((count.submitted * 100) / rows.length)
      : 0,
  };
}
export function bySubject(tasks: Entry[]) {
  const groups = new Map<string, Entry[]>();
  for (const t of tasks) {
    const key = String(t.data.subject || '');
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(t);
  }
  return Array.from(groups, ([id, rows]) => ({ id, ...progress(rows) })).sort(
    (a, b) =>
      (a.due || 'z').localeCompare(b.due || 'z') ||
      b.count.revise - a.count.revise,
  );
}
export function lessonTasks(
  records: Entry[],
  subject: string,
  lesson: string,
  includeSubmitted = false,
) {
  return records
    .filter(
      (t) =>
        t.kind === 'task' &&
        t.data.subject === subject &&
        (includeSubmitted || !t.data.done),
    )
    .sort(
      (a, b) =>
        Number(!!a.data.done) - Number(!!b.data.done) ||
        (lesson
          ? Number(b.data.lesson === lesson) - Number(a.data.lesson === lesson)
          : 0) ||
        (a.data.done ? b.updated.localeCompare(a.updated) : 0) ||
        String(a.data.due).localeCompare(String(b.data.due)),
    );
}

// A deadline alone on a personal errand is not an academic debt.
export function isDebt(t: Fields, today: string) {
  if (t.done) return false;
  if (t.category === 'debt') return true;
  if (
    !t.subject &&
    !['practice', 'exam', 'homework', 'course'].includes(String(t.category))
  )
    return false;
  if (['personal', 'reminder'].includes(String(t.category))) return false;
  return stageOf(t) === 'revise' || String(t.due) < today;
}
export function workSummary(rows: Entry[]) {
  const { count, total, percent } = progress(rows);
  const ready = count.ready + count.defense;
  return {
    total,
    percent,
    submitted: count.submitted,
    ready,
    left: total - ready - count.submitted,
  };
}
export function gradesByWork(rows: Entry[]) {
  const map = new Map<string, Entry>();
  for (const r of rows)
    if (r.kind === 'grade' && r.data.work) map.set(String(r.data.work), r);
  return map;
}
export function attempts(data: Fields): Attempt[] {
  const items: (string | Attempt)[] = Array.isArray(data.previous)
    ? data.previous
    : [];
  return items.filter(
    (x): x is Attempt =>
      typeof x === 'object' && !!x && 'grade' in x && 'date' in x,
  );
}
export function workTeacher(d: Desk, row: Entry) {
  const { subject, lesson } = row.data;
  const source = d.lessons.find(
    (t) => t.subject === subject && lesson === d.date + '.' + t.start,
  );
  const recorded = d.records.find(
    (r) =>
      r.kind === 'attendance' &&
      r.id === lesson &&
      r.data.subject === subject &&
      !r.schedule_conflict,
  );
  return (
    source?.teacher ||
    recorded?.data.teacher ||
    d.subjects[String(subject)]?.teacher ||
    ''
  );
}
export function workGradeData(r: Entry, today: string) {
  return {
    work: r.id,
    subject: r.data.subject,
    title: r.data.title,
    date: today,
  };
}
