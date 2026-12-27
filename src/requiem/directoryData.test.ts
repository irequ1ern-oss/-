import { expect, it } from 'vitest';
import { directoryData } from './directoryData';
import type { Desk, Entry } from './client';
const today = '2027-01-21';
function mark(id: string, teacher: string, date = today): Entry {
  return {
    id,
    kind: 'attendance',
    version: 1,
    updated: date,
    data: { subject: 'pe', teacher, date, start: id, status: 'present' },
  };
}
function sample(records: Entry[]) {
  return {
    today,
    semester: { first: '2027-01-12' },
    subjects: {
      pe: { short: 'Физра', teacher: 'Угра' },
      mss: { short: 'МСС', teacher: 'Иванова А. В.' },
    },
    stats: [{ subject: 'pe' }, { subject: 'mss' }],
    records,
  } as unknown as Desk;
}
it('keeps one course and attributes only the actual replacement to a substitute', () => {
  const changed = mark('10:50', ' Смирнов   А. ');
  const d = sample([mark('09:00', ''), changed, changed]);
  const roster = directoryData(d);
  expect(roster.names.get('pe')).toBe('Угра');
  expect(roster.names.size).toBe(2);
  expect(roster.records.map(roster.owner)).toEqual(['смирнов а.', 'угра']);
  expect([...roster.staff.values()]).toContain('Иванова А. В.');
});
it('keeps personal profiles without lessons and drops conflicts and out-of-term records', () => {
  const rows = [
    mark('09:00', 'A', '2026-12-11'),
    mark('12:00', 'B', '2027-02-01'),
    { ...mark('09:55', 'C'), schedule_conflict: true },
    { ...mark('1', 'Анна'), kind: 'teacher' },
  ];
  const roster = directoryData(sample(rows));
  expect(roster.records).toHaveLength(0);
  expect(roster.profiles.get('анна')?.id).toBe('1');
  expect(roster.staff.size).toBe(3);
});
