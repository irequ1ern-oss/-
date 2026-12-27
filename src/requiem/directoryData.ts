import { groupTeachers } from './studyInsights';
import type { Desk, Entry } from './client';
export const clean = (value: unknown) =>
  String(value ?? '')
    .trim()
    .replace(/\s+/gu, ' ')
    .toLocaleLowerCase('ru')
    .replaceAll('ё', 'е');
const keyOf = (r: Entry) => String(r.data.date) + 'T' + r.data.start;
export function directoryData(d: Desk) {
  const current =
    d.semester && d.today >= d.semester.first ? d.semester.first : '';
  const unique = new Map<string, Entry>();
  for (const r of d.records)
    if (
      r.kind === 'attendance' &&
      !r.schedule_conflict &&
      String(r.data.date) <= d.today &&
      String(r.data.date) >= current
    )
      unique.set(r.id, r);
  const records = [...unique.values()];
  const groups = groupTeachers(
    records,
    d,
    d.stats.map((s) => s.subject),
  );
  const names = new Map<string, string>();
  const staff = new Map<string, string>();
  const profiles = new Map<string, Entry>();
  for (const g of groups) {
    if (g.name) staff.set(clean(g.name), g.name);
    for (const id of g.subjects.keys()) names.set(id, g.name);
  }
  for (const row of d.records)
    if (row.kind === 'teacher' && clean(row.data.teacher)) {
      const key = clean(row.data.teacher);
      profiles.set(key, row);
      if (!staff.has(key)) staff.set(key, String(row.data.teacher));
    }
  for (const row of d.records)
    if (
      row.kind === 'observation' &&
      clean(row.data.teacher) &&
      !staff.has(clean(row.data.teacher))
    )
      staff.set(clean(row.data.teacher), String(row.data.teacher).trim());
  // An actual substitute owns this lesson, without moving the course to a new teacher.
  const owner = (r: Entry) =>
    clean(r.data.teacher) || clean(names.get(String(r.data.subject)));
  for (const r of records)
    if (owner(r) && !staff.has(owner(r)))
      staff.set(owner(r), String(r.data.teacher).trim());
  records.sort((a, b) => keyOf(b).localeCompare(keyOf(a)));
  return { names, staff, profiles, records, owner };
}
