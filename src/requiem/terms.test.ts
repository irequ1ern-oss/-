import { describe, it, expect } from 'vitest';
import type { Entry, Fields } from './client';
import {
  gradesIn,
  studyInsights,
  studyPeriod,
  termBounds,
} from './studyInsights';
import {
  termReport,
  compareTerms,
  seasonAt,
  boundary,
  type Term,
} from './terms';

const last = '2026-12-24',
  first = '2027-01-12';
const t: Term = { first, last, status: 'break', plan: { shift: '', days: [] } };
const row = (kind: string, id: string, data: Fields): Entry => ({
  kind,
  id,
  data,
  updated: '',
  version: 1,
});
const grade = (date: string, n: number, id = date) =>
  row('grade', id, { date, subject: 'pfo', grade: n });
const mark = (date: string, status = 'present', id = date) =>
  row('attendance', id, { date, status, subject: 'pfo' });
const task = (due: string, done = false, category = 'practice') =>
  row('task', category + due, { due, category, done, subject: 'pfo' });
const reports = (records: Entry[], today = '2027-01-31') => ({
  a: termReport({ records, today }, t, 'autumn'),
  b: termReport({ records, today }, t, 'spring'),
});
describe('NYX semester calendar', () => {
  it('switches on the first morning, never on 1 January or on a selected future date', () => {
    expect(boundary(t, last)).toBe('Конец семестра');
    expect(boundary(t, '2027-01-01')).toBe('');
    expect(seasonAt(t, '2027-01-11')).toBe('autumn');
    expect(seasonAt(t, first)).toBe('spring');
    expect(termBounds({ semester: t, today: first })).toEqual({
      start: first,
      end: first,
    });
    const items = [mark(last), grade(last, 4), mark(first), grade(first, 5)];
    const { a, b } = reports(items, '2027-01-11');
    expect(a.closed).toBe(true);
    expect(b.started).toBe(false);
    expect([b.score.rate, b.mean]).toEqual([null, null]);
    const selected = studyPeriod(
      { records: items, today: '2027-01-11', date: first, semester: t },
      'term',
    );
    expect(selected.end).toBe(last);
    expect(
      studyInsights(selected.records, selected.end, selected.days).current.score
        .rate,
    ).toBe(100);
  });
  it('counts exact end points, excluding holiday records, conflicts and unelapsed entries', () => {
    const { a, b } = reports([
      grade(last, 2),
      grade('2026-12-25', 5),
      grade(first, 4),
      grade('2027-02-02', 5),
      mark(last, 'absent'),
      mark('2027-01-01'),
      mark(first),
      { ...mark(first, 'absent', 'bad'), schedule_conflict: true },
      mark('2027-02-01', 'absent'),
    ]);
    expect([a.mean, b.mean]).toEqual([2, 4]);
    expect([a.score.rate, b.score.rate]).toEqual([0, 100]);
    expect(a.days).toEqual([last]);
    expect(b.days).toEqual([first]);
  });
  it('does not turn a missing mark or an excused day into zero attendance', () => {
    const { a, b } = reports([mark(last, 'excused'), mark(first, 'absent')]);
    expect(a.days).toHaveLength(0);
    expect(a.score.rate).toBeNull();
    expect(b.score.rate).toBe(0);
    expect(compareTerms(a, b, true).nDays).toBe(0);
  });
  it('weights minute and lesson rules exactly like the main attendance report', () => {
    const { a } = reports([
      { ...mark(last, 'partial'), credit: [15, 45] },
      row('attendance', 'other', {
        date: last,
        status: 'present',
        subject: 'ig',
      }),
    ]);
    expect(a.score.rate).toBe(66.7);
    expect(a.days.length).toBe(1);
  });
  it('does not duplicate a corrected mark across terms or modify the editor date', () => {
    const fixed = { ...grade(first, 4), semester_date: last };
    const records = [fixed, grade(first, 5, 'new')];
    const { a, b } = reports(records);
    expect([a.mean, b.mean]).toEqual([4, 5]);
    expect(a.grades[0].data.date).toBe(last);
    expect(fixed.data.date).toBe(first);
    expect(gradesIn(records, '', last, last)).toEqual([]);
    expect(
      studyPeriod({ records, semester: t, date: last, today: first }, 'term')
        .days,
    ).toBe(1);
  });
  it('keeps unresolved work visible without reassigning it or counting personal errands', () => {
    const records = [
      task(last),
      task(last, true),
      task(last, false, 'personal'),
      task(first, false, 'reminder'),
      task(first, true),
      task('2027-01-09'),
    ];
    const { a, b } = reports(records);
    expect(a.progress).toMatchObject({ total: 2, submitted: 1, percent: 50 });
    expect(b.progress).toMatchObject({ total: 1, submitted: 1, percent: 100 });
    expect(b.carry).toEqual([records[0], records[5]]);
    expect(records[0].data.due).toBe(last);
    expect(b.works).not.toContain(records[0]);
  });
  it('reports shifts separately, without treating them as lessons or claiming unreported hours', () => {
    const { a, b } = reports([
      row('shift_log', first, { status: 'present', worked_minutes: 405 }),
      row('shift_log', '2027-01-13', { status: 'present' }),
      row('shift_log', '2027-02-01', {
        status: 'present',
        worked_minutes: 210,
      }),
    ]);
    expect(a.practice.completed).toBe(0);
    expect(b.practice).toMatchObject({ completed: 2, known: 1, minutes: 405 });
    expect(b.score.rate).toBeNull();
  });
  it('compares first N distinct lessons days and first N grades in matching order without truncating full summaries', () => {
    const records = [
      mark(last, 'absent'),
      mark('2026-11-10'),
      mark('2026-11-10', 'present', 'two'),
      mark('2026-11-09', 'excused'),
      mark(first),
      grade(last, 2),
      grade('2026-11-10', 5),
      grade(first, 3),
    ];
    const { a, b } = reports(records);
    const fair = compareTerms(a, b, true);
    expect([fair.nDays, fair.nGrades]).toEqual([1, 1]);
    expect(fair.old.score.lessons).toBe(2);
    expect(fair.old.rows.get('pfo')).toEqual({ mean: 5, rate: 100 });
    expect(fair.current.mean).toBe(3);
    expect(compareTerms(a, b, false).old.rows.get('pfo')).toEqual({
      mean: 3.5,
      rate: 66.7,
    });
    expect(a.grades.length).toBe(2);
    expect(records[0].data.date).toBe(last);
  });
  it('keeps the existing report for accounts without the calendar', () => {
    const records = [mark(last), mark(first)];
    const period = studyPeriod({ records, date: first, today: first }, 'term');
    expect(
      studyInsights(period.records, period.end, period.days).current.score
        .lessons,
    ).toBe(2);
  });
});
