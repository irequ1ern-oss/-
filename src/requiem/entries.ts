import { type Desk, type Entry, type Fields, titles, words } from './client';
import { clean } from './directoryData';
import { isValidDate, TIME_ZONE } from '../core/time';

export const studyKinds = [
  'observation',
  'teacher',
  'critical',
  'makeup',
  'term',
];
export const tabs = { note: 'Заметки', grade: 'Оценки', study: 'Учёба' };
export type BookTab = keyof typeof tabs;
export const bookKinds = (tab: BookTab) =>
  tab === 'study' ? studyKinds : [tab];

export function lessonLink(value: unknown) {
  if (
    typeof value !== 'string' ||
    !/^\d{4}-\d\d-\d\d\.(?:[01]\d|2[0-3]):[0-5]\d$/.test(value) ||
    !isValidDate(value.slice(0, 10))
  )
    return null;
  return { day: value.slice(0, 10), start: value.slice(11) };
}

const msk = new Intl.DateTimeFormat('sv-SE', {
  timeZone: TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
const short = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
});
export function recordDay(row: Entry) {
  const value =
    row.data.date ?? (row.kind === 'term' ? row.data.start : undefined);
  if (typeof value === 'string' && isValidDate(value)) return value;
  return Number.isFinite(Date.parse(row.updated))
    ? msk.format(new Date(row.updated))
    : '';
}
export function displayDay(day: string, today: string) {
  if (!day) return '';
  const label = short.format(new Date(day + 'T12:00Z')).replace(/\.$/, '');
  return day.slice(0, 4) === today.slice(0, 4)
    ? label
    : label + ' ' + day.slice(0, 4);
}

export function recordTitle(r: Entry) {
  const v = r.data;
  if (r.kind === 'trip') return 'Рейс № ' + v.number;
  return String(
    v.title ||
      v.teacher ||
      words[String(v.category)] ||
      titles[r.kind] ||
      'Запись',
  );
}
export function recordText(r: Entry) {
  const v = r.data;
  if (r.kind === 'trip')
    return [
      v.departure + ' → ' + v.arrival,
      v.cancelled ? 'Отменён' : v.delay ? '+' + v.delay + ' мин' : '',
    ]
      .filter(Boolean)
      .join(' · ');
  if (r.kind === 'rule')
    return [
      v.enabled ? 'Включено' : 'Выключено',
      words[String(v.when)],
      ['morning', 'evening'].includes(String(v.when))
        ? v.at
        : 'за ' + v.lead + ' мин',
    ]
      .filter(Boolean)
      .join(' · ');
  if (r.kind === 'makeup')
    return (
      'За урок ' +
      String(v.lesson_date).split('-').reverse().join('.') +
      ' в ' +
      v.start
    );
  if (r.kind === 'term')
    return 'До ' + String(v.end).split('-').reverse().join('.');
  return [
    r.kind === 'critical' ? v.start : '',
    v.text,
    v.note,
    v.tests,
    v.outcome && words[String(v.outcome)],
    r.kind === 'note' && !v.text ? v.link : '',
  ]
    .filter(Boolean)
    .join(' · ');
}
export function matchesEntry(
  d: Pick<Desk, 'subjects'>,
  r: Entry,
  query: string,
) {
  const subject = d.subjects[String(r.data.subject)];
  return (
    !query ||
    clean(
      [
        subject?.short,
        subject?.full,
        recordTitle(r),
        recordText(r),
        titles[r.kind],
        ...Object.values(r.data),
      ].join(' '),
    ).includes(clean(query))
  );
}
export function rowsFor(
  d: Pick<Desk, 'subjects' | 'records'>,
  kinds: string[],
  query = '',
  subject = '',
) {
  const items = d.records.filter(
    (r) =>
      kinds.includes(r.kind) &&
      (!subject ||
        (subject === '-' ? !r.data.subject : r.data.subject === subject)) &&
      matchesEntry(d, r, query),
  );
  if (kinds.length === 1 && kinds[0] === 'grade')
    items.sort((a, b) =>
      String(b.data.date).localeCompare(String(a.data.date)),
    );
  return items;
}

export function noteTask(note: Fields, today: string) {
  // A task only needs the reference, not the contents of a private note.
  return {
    title: note.title,
    subject: note.subject || '',
    due: today,
    lesson: note.subject && lessonLink(note.lesson) ? note.lesson : '',
    link: /^https?:\/\//i.test(String(note.link)) ? note.link : '',
  };
}

export function notesFor(records: Entry[], subject: string, lesson?: string) {
  if (!subject) return [];
  const notes = records.filter(
    (r) => r.kind === 'note' && r.data.subject === subject,
  );
  if (lesson)
    notes.sort(
      (a, b) =>
        Number(b.data.lesson === lesson) - Number(a.data.lesson === lesson),
    );
  return notes;
}
