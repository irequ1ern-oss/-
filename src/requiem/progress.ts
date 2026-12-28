import type { Entry, Fields } from './client';

export const steps = {
  todo: 'Не начата',
  doing: 'В процессе',
  ready: 'Готова',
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
  const count = { todo: 0, doing: 0, ready: 0, revise: 0, submitted: 0 };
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
export function lessonTasks(records: Entry[], subject: string, lesson: string) {
  return records
    .filter(
      (t) => t.kind === 'task' && t.data.subject === subject && !t.data.done,
    )
    .sort(
      (a, b) =>
        Number(b.data.lesson === lesson) - Number(a.data.lesson === lesson) ||
        String(a.data.due).localeCompare(String(b.data.due)),
    );
}
