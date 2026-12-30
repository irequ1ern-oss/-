import type { Desk, Entry } from './client';
import { clean, directoryData } from './directoryData';
import { matchesEntry, recordTitle } from './entries';

export type Scope = 'all' | 'school' | 'records' | 'room';
export const scopes = {
  all: 'Всё',
  school: 'Учёба',
  records: 'Записи',
  room: 'Чат',
} as const;

export function excerpt(value: string, term: string, length = 98) {
  const text = value.trim().replace(/\s+/gu, ' ');
  if (text.length <= length) return text;
  const hit = clean(text).indexOf(clean(term));
  const start = Math.max(0, Math.min(hit - 22, text.length - length));
  return (
    (start ? '…' : '') +
    text.slice(start, start + length).trim() +
    (start + length < text.length ? '…' : '')
  );
}

export function schoolMatches(
  d: Desk,
  term: string,
  directory: ReturnType<typeof directoryData>,
) {
  const people: {
    kind: 'teacher' | 'subject';
    key: string;
    title: string;
    detail: string;
  }[] = [];
  for (const [key, name] of directory.staff) {
    if (clean(name).includes(term))
      people.push({
        kind: 'teacher',
        key,
        title: name,
        detail: 'Преподаватель',
      });
  }
  for (const { subject: key } of d.stats) {
    const row = d.subjects[key];
    if (row && clean(row.short + ' ' + row.full).includes(term))
      people.push({ kind: 'subject', key, title: row.full, detail: row.short });
  }
  const lessons = d.lessons.filter((l) =>
    clean(
      [
        l.title,
        d.subjects[l.subject]?.full,
        l.start,
        l.room && 'каб. ' + l.room,
        l.teacher,
      ]
        .filter(Boolean)
        .join(' '),
    ).includes(term),
  );
  return { lessons, people };
}

const findKinds = new Set([
  'task',
  'note',
  'grade',
  'rule',
  'trip',
  'observation',
  'critical',
  'term',
  'makeup',
  'shift_log',
]);
export function recordMatches(d: Desk, term: string) {
  const found: Entry[] = [];
  const titles = new Set<Entry>();
  for (const r of d.records) {
    if (!findKinds.has(r.kind)) continue;
    if (
      r.kind === 'shift_log'
        ? clean(
            ['практика смена дневник', r.id, r.data.work].join(' '),
          ).includes(term)
        : matchesEntry(d, r, term)
    ) {
      found.push(r);
      if (term && clean(recordTitle(r)).includes(term)) titles.add(r);
    }
  }
  // Prefer title matches to incidental mentions. Keep the underlying record
  // order untouched, as it is shared by the journal and the subject views.
  return found.sort(
    (a, b) =>
      Number(titles.has(b)) - Number(titles.has(a)) ||
      b.updated.localeCompare(a.updated),
  );
}
