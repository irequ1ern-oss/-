import { describe, expect, it } from 'vitest';
import { monthStats, type Day } from './journal';

function day(n: number, patch: Partial<Day> = {}): Day {
  return {
    date: '2026-12-' + String(n).padStart(2, '0'),
    present: 0,
    absent: 0,
    excused: 0,
    pending: 0,
    automatic: 0,
    tracked: true,
    changed: false,
    lessons: 0,
    ...patch,
  };
}

describe('Attendance journal', () => {
  it('counts lessons rather than averaging weekly percentages, without counting auto absences twice', () => {
    const result = monthStats([
      day(1, { lessons: 4, present: 1, excused: 2, pending: 1 }),
      day(7, { lessons: 6, absent: 6, automatic: 6 }),
    ]);
    expect(result).toMatchObject({
      rate: 14.3,
      automatic: 6,
      absent: 6,
      present: 1,
      excused: 2,
      pending: 1,
    });
    expect(result.weeks.map((week) => week.rate)).toEqual([100, 0]);
  });
  it('leaves a week without counted lessons unrated and keeps the month boundaries', () => {
    const days = Array.from({ length: 31 }, (_, i) => day(i + 1));
    days[3] = day(4, { lessons: 2, excused: 2 });
    const result = monthStats(days);
    expect(result.rate).toBeNull();
    expect(result.weeks).toHaveLength(5);
    expect(result.weeks[0]).toMatchObject({
      first: days[0].date,
      last: days[5].date,
      target: days[3].date,
      rate: null,
    });
    expect(result.weeks[4]).toMatchObject({
      first: days[27].date,
      last: days[30].date,
      target: undefined,
    });
  });
  it('takes the user to pending marks first, then absences and then the first school day', () => {
    const first = day(1, { lessons: 1, present: 1 });
    const missed = day(2, { lessons: 1, absent: 1 });
    const pending = day(3, { lessons: 1, pending: 1 });
    expect(monthStats([first, missed, pending]).weeks[0].target).toBe(
      pending.date,
    );
    expect(monthStats([first, missed]).weeks[0].target).toBe(missed.date);
    expect(monthStats([first]).weeks[0].target).toBe(first.date);
  });
});
