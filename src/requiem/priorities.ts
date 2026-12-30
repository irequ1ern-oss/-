import { addDays, toMinutes, type Clock } from '../core/time';
import type { Desk } from './client';
import { commute } from './Commute';
import { nextConnection, duration } from './HomeJourney';
import { timeLabel } from './daily';

const short = (day: string) =>
  new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
  });
export type Priority = {
  kind: 'changes' | 'exam' | 'train' | 'task';
  rank: number;
  title: string;
  label: string;
  key?: string;
};

/** One current action per source. Only use the selected day's live snapshot. */
export function priorities(
  d: Desk,
  now: Pick<Clock, 'date' | 'minutes'>,
  travel: boolean,
) {
  const { date, minutes } = now;
  const items: Priority[] = [];
  if (date !== d.today || date !== d.date) return items;
  const change = d.substitutions?.changes
    .filter((c) => toMinutes(c.end) > minutes)
    .sort((a, b) => a.start.localeCompare(b.start))[0];
  if (change) {
    const lesson = d.lessons.find((l) => l.start === change.start);
    const previous = change.previous && d.subjects[change.previous]?.short;
    const name = change.subject
      ? lesson?.title || d.subjects[change.subject]?.short
      : previous;
    const label = !change.subject
      ? 'Отмена'
      : !change.previous
        ? 'Дополнительный урок'
        : 'Замена';
    items.push({
      kind: 'changes',
      rank: toMinutes(change.start) - minutes <= 90 ? 0 : 4,
      label: label + ' · ' + change.start,
      title: [
        name || change.number + '-й урок',
        change.subject && lesson?.room && 'каб. ' + lesson.room,
      ]
        .filter(Boolean)
        .join(' · '),
    });
  }
  const last = d.lessons.at(-1);
  if (
    travel &&
    last &&
    commute(d).scheduled &&
    minutes >= toMinutes(last.end)
  ) {
    // Keep the first planned connection after class, even after its boarding cutoff.
    // The timetable is not proof of boarding or live vehicle location.
    const train = nextConnection(d, toMinutes(last.end));
    if (train && minutes >= train.dep && minutes <= train.arr + 5) {
      const remaining = train.arr - minutes;
      items.push({
        kind: 'train',
        rank: remaining <= 20 ? 0 : 3,
        label:
          'Рейс № ' +
          train.number +
          ' · по расписанию' +
          (train.delay ? ' (+' + train.delay + ' мин)' : ''),
        title:
          'Прибытие в ' +
          timeLabel(date, train.arr) +
          (remaining > 0 ? ' · через ' + duration(remaining) : ''),
      });
    }
  }
  const exam = d.next_exam;
  if (
    exam?.kind === 'exam' &&
    exam.date > date &&
    exam.date <= addDays(date, 3)
  ) {
    const tomorrow = exam.date === addDays(date, 1);
    items.push({
      kind: 'exam',
      rank: tomorrow ? 1 : 5,
      key: exam.date,
      label: ['Экзамен', tomorrow ? 'завтра' : short(exam.date), exam.start]
        .filter(Boolean)
        .join(' · '),
      title: exam.title,
    });
  }
  // The server already orders by priority and effort inside a deadline.
  // An old backlog should never hide the work for the class in front of us.
  const tomorrow = addDays(date, 1);
  const afterClass = last ? minutes >= toMinutes(last.end) : minutes >= 17 * 60;
  const active = d.tasks.filter(
    (t) =>
      !t.done && t.due && (t.due <= date || (afterClass && t.due === tomorrow)),
  );
  const free = active.filter((t) => !t.blocked);
  const today = free.filter((t) => t.due === date);
  const [current, next] = d.lessons.filter((l) => toMinutes(l.end) > minutes);
  const near =
    current && toMinutes(current.start) <= minutes
      ? [current, next]
      : [current];
  const related = near.flatMap((l) => {
    if (!l) return [];
    const exact = today.find(
      (t) => t.lesson === date + '.' + l.start && t.subject === l.subject,
    );
    const match =
      exact ?? today.find((t) => !t.lesson && t.subject === l.subject);
    return match ? [{ match, lesson: l }] : [];
  })[0];
  const task =
    related?.match ??
    today[0] ??
    free.find((t) => t.due === tomorrow) ??
    free[0] ??
    active[0];
  if (task) {
    const before =
      task.blocked &&
      d.tasks.find((t) => !t.done && !t.blocked && t._id === task.depends);
    const label = before
      ? 'Сначала выполнить'
      : task.blocked
        ? 'Задача заблокирована'
        : task.due < date
          ? 'Просрочено · ' + short(task.due)
          : task.due === tomorrow
            ? 'Сдать завтра'
            : related
              ? 'Сегодня · ' +
                related.lesson.title +
                ' · ' +
                related.lesson.start
              : 'Сдать сегодня';
    items.push({
      kind: 'task',
      rank: task.blocked
        ? 6
        : related
          ? 0
          : task.due === date
            ? 1
            : task.due < date
              ? 2
              : 3,
      label,
      title: before ? before.title : task.title,
      key: before ? before._id : task._id,
    });
  }
  return items.sort((a, b) => a.rank - b.rank);
}
