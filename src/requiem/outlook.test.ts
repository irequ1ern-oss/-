import { describe, it, expect } from 'vitest';
import type { Desk, Entry, Stat } from './client';
import {
  creditScore,
  studyPeriod,
  studyInsights,
  attendanceTrend,
} from './studyInsights';
import {
  recoveryPath,
  gradesReport,
  honorsPlan,
  initialHonors,
  planLessons,
  recoverySlot,
  weekPlan,
  type CalendarDay,
} from './outlook';
const now = '2026-12-16';
const mark = (status: string, credit: [number, number], sub = 'pfo') =>
  ({
    kind: 'attendance',
    version: 1,
    updated: '',
    credit,
    id: status,
    data: { date: now, subject: sub, status, start: '09:00', end: '09:45' },
  }) as Entry;
const stat = {
  subject: 'pfo',
  attended: 7,
  total: 9,
  target: 80,
  remaining: null,
  safety: 0,
  unit: 'урок',
  percent: 77.8,
  grades: { target: 4 },
} as Stat;
const sample = (rows: Entry[] = []) =>
  ({
    today: now,
    date: now,
    stats: [stat],
    records: rows,
    subjects: { pfo: { short: 'ПФО' } },
  }) as unknown as Desk;
const days = [
  '2026-12-16',
  '2026-12-17',
  '2026-12-18',
  '2026-12-19',
  '2026-12-20',
  '2026-12-21',
  '2026-12-22',
  '2026-12-23',
  '2026-12-24',
].map(
  (date) =>
    ({
      date,
      state: 'scheduled',
      events: [],
      slots: [{ subject: 'pfo', start: '09:00', end: '09:45' }],
    }) as CalendarDay,
);
describe('Единый расчёт', () => {
  it('получает зачтённые минуты из журнала, сохраняя исходные отметки', () => {
    const rows = [
      mark('late', [0, 45]),
      mark('partial', [15, 45]),
      mark('excused', [0, 0]),
    ];
    expect(studyInsights(rows, now, 7).current.score.rate).toBe(16.7);
    expect(attendanceTrend(rows, now, 7).at(-1)?.rate).toBe(16.7);
    expect(creditScore(rows).misses).toBe(0);
  });
  it('взвешивает по числу занятий, а внутри поминутного предмета по длительности', () => {
    const rows = [
      mark('absent', [0, 15]),
      mark('present', [45, 45]),
      mark('present', [1, 1], 'bzh'),
    ];
    expect(creditScore(rows).rate).toBe(83.3);
    expect(creditScore(rows.slice(0, 2)).rate).toBe(75);
    expect(
      creditScore([{ ...rows[0], schedule_conflict: true }]).rate,
    ).toBeNull();
    expect(creditScore([mark('excused', [1, 1])]).rate).toBe(100);
  });
  it('начинает семестр без декабрьского хвоста и позволяет открыть архив', () => {
    const s = sample([mark('absent', [0, 1])]);
    s.today = '2027-01-13';
    s.semester = { first: '2027-01-12' } as Desk['semester'];
    expect(studyPeriod({ ...s, date: s.today }, 'term')).toMatchObject({
      days: 2,
      records: [],
    });
    expect(studyPeriod(s, 'term').records).toHaveLength(1);
  });
});
describe('Планирование', () => {
  it('пропускает закончившиеся и отмеченные уроки, сохраняет замену', () => {
    const row = mark('present', [1, 1]);
    expect(planLessons(sample([row]), days, 0)).toHaveLength(8);
    expect(
      planLessons(sample([{ ...row, schedule_conflict: true }]), days, 0),
    ).toHaveLength(9);
    expect(planLessons(sample(), days, 9 * 60 + 45)).toHaveLength(8);
  });
  it('даёт первую дату достижения цели и новую дату после пропуска', () => {
    const d = sample(),
      a = planLessons(d, days, 0);
    const base = weekPlan(d, a, days, 0, new Set()).groups[0];
    expect(base.full).toBe(87.5);
    expect(base.recovery?.date).toBe(now);
    const plan = weekPlan(d, a, days, 0, new Set([a[0].id, a[8].id]));
    expect(plan.active.size).toBe(1);
    expect(plan.groups[0].result).toBe(81.3);
    expect(plan.groups[0].recovery?.date).toBe('2026-12-21');
    expect(d.records).toHaveLength(0);
  });
  it('не даёт дату, если расписания или остатка не хватает', () => {
    const a = planLessons(sample(), days, 0);
    expect(
      recoverySlot({ ...stat, remaining: 0 }, a, new Set()),
    ).toBeUndefined();
    expect(
      recoverySlot({ ...stat, target: 100 }, a, new Set()),
    ).toBeUndefined();
    expect(recoverySlot(stat, [], new Set())).toBeUndefined();
  });
  it('считает минуты, учитывает защиту и сохраняет резерв', () => {
    const d = sample([
      {
        kind: 'critical',
        id: 'crit',
        version: 1,
        updated: '',
        data: { title: 'Защита', date: now, start: '09:00' },
      } as Entry,
    ]);
    d.stats = [{ ...stat, unit: 'мин', attended: 30, total: 60, safety: 10 }];
    const a = planLessons(d, days, 0);
    expect(a[0]).toMatchObject({
      reason: 'Защита',
      amount: 45,
      required: true,
    });
    expect(weekPlan(d, a, days, 0, new Set()).groups[0]).toMatchObject({
      reserve: 46,
      recovery: a[1],
    });
  });
  it('отделяет новый семестр и не даёт старым отметкам влиять на него', () => {
    const d = sample();
    d.semester = { first: '2026-12-23' } as Desk['semester'];
    const a = planLessons(d, days, 0);
    const g = weekPlan(d, a, days, 7, new Set([a[7].id])).groups[0];
    expect(g.full).toBe(100);
    expect(g.result).toBe(50);
    expect(g.stat.total).toBe(0);
  });
});
describe('Оценки', () => {
  const grade = (date: string, grade: number) =>
    ({
      kind: 'grade',
      version: 1,
      updated: '',
      id: 'g' + grade,
      data: { subject: 'pfo', date, grade },
    }) as Entry;
  it('агрегирует дневные точки по реальному числу оценок', () => {
    const r = gradesReport(
      [grade(now, 4), grade('2026-12-14', 2), grade(now, 3)],
      [stat],
    );
    expect(r.series.map((t) => t.mean)).toEqual([2, 3]);
    expect(r.subjects[0].need).toBe(3);
    expect(
      gradesReport(
        [grade(now, 4)],
        [{ ...stat, grades: { ...stat.grades, target: 5 } }],
      ).subjects[0].need,
    ).toBeNull();
  });
  it('отделяет ГИА, проверяет долю без округления и не обещает диплом', () => {
    expect(honorsPlan(initialHonors).current).toBeNull();
    expect(
      honorsPlan({ ...initialHonors, fives: 6, fours: 3, gia: 1, left: 2 }),
    ).toMatchObject({
      total: 12,
      threshold: 9,
      need: 2,
      blocked: false,
      completed: false,
    });
    expect(
      honorsPlan({ ...initialHonors, fives: 6, fours: 3, gia: 1 }),
    ).toMatchObject({ fix: 1, blocked: true });
    const excellent = {
      ...initialHonors,
      fives: 8,
      fours: 3,
      gia: 1,
      gia_status: 'excellent' as const,
    };
    expect(honorsPlan(excellent)).toMatchObject({
      completed: true,
      blocked: false,
    });
    expect(honorsPlan({ ...excellent, lower: 1 }).blocked).toBe(true);
    expect(honorsPlan({ ...excellent, gia_status: 'other' }).blocked).toBe(
      true,
    );
  });
});

it('пересчитывает остаток для восстановления после последнего выбранного пропуска', () => {
  const d = sample(),
    a = planLessons(d, days, 0);
  const r = recoveryPath(
    { ...stat, attended: 8, total: 10 },
    a.slice(0, 2),
    new Set([a[0].id]),
  );
  expect(r.visit).toBeUndefined();
  expect(r.margin).toEqual({ kind: 'recovery', needed: 4 });
});
