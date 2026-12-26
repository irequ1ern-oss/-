import type { StudyEvent } from './client';
import { weekdayIndex } from '../core/time';
import { percentage } from './studyInsights';

export const metrics = [
  ['present', 'Был'],
  ['absent', 'Пропуски'],
  ['excused', 'Уважит.'],
  ['pending', 'Без отметки'],
] as const;
export type Metric = (typeof metrics)[number][0] | 'automatic';
export type Day = Record<Metric, number> & {
  date: string;
  lessons: number;
  state?:string;
  events?: StudyEvent[];
  tracked: boolean;
  changed: boolean;
};

function totals(days: Day[]) {
  const sums = { present: 0, absent: 0, excused: 0, pending: 0, automatic: 0 };
  for (const day of days) {
    for (const [key] of metrics) sums[key] += day[key];
    sums.automatic += day.automatic;
  }
  // The calendar API includes late and partial lessons in present.
  return { ...sums, rate: percentage({ ...sums, late: 0, partial: 0 }) };
}

export function monthStats(days: Day[]) {
  const weeks: Day[][] = [];
  for (const day of days) {
    if (!weeks.length || weekdayIndex(day.date) === 0) weeks.push([]);
    weeks[weeks.length - 1].push(day);
  }
  return {
    ...totals(days),
    weeks: weeks.map((week) => ({
      ...totals(week),
      first: week[0].date,
      last: week[week.length - 1].date,
      target:
        week.find((d) => d.pending)?.date ??
        week.find((d) => d.absent)?.date ??
        week.find((d) => d.lessons)?.date,
    })),
  };
}
