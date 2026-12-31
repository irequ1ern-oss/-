import { describe, it, expect } from 'vitest';
import { type Entry, type Fields } from './client';
import {
  moveTask,
  bySubject,
  stageOf,
  stages,
  progress,
  lessonTasks,
  attempts,
  gradesByWork,
  isDebt,
  workSummary,
  workGradeData,
  workTeacher,
} from './progress';
const make = (id: string, data: Fields): Entry => ({
  kind: 'task',
  version: 1,
  id,
  data: { title: id, subject: 'pfo', due: '2026-12-17', ...data },
  updated: '',
});
describe('Study work', () => {
  it('reads legacy completion and keeps written work open until handed in', () => {
    expect(stageOf({ done: true })).toBe('submitted');
    expect(stageOf({ done: false })).toBe('todo');
    for (const s of stages) {
      const t = moveTask({ title: 'Чертёж', done: true }, s);
      expect(t.done).toBe(s === 'submitted');
      expect(stageOf(t)).toBe(s);
      expect(t.title).toBe('Чертёж');
    }
  });
  it('sorts by nearest open deadline, leaves unassigned tasks separate and archived subjects last', () => {
    const groups = bySubject([
      make('r', { stage: 'ready' }),
      make('s', { done: true, subject: 'mss', due: '2026-12-10' }),
      make('t', { subject: '' }),
      make('u', { stage: 'revise', due: '2026-12-15' }),
      make('v', { done: true }),
    ]);
    expect(groups.map((g) => g.id)).toEqual(['pfo', '', 'mss']);
    expect(groups[0]).toMatchObject({
      total: 3,
      percent: 33,
      due: '2026-12-15',
      count: { ready: 1, submitted: 1, revise: 1 },
    });
    expect(progress([]).percent).toBe(0);
  });
  it('keeps exact lesson links before older subject work and does not cross substitutions', () => {
    const lesson = '2026-12-17.09:00';
    const list = lessonTasks(
      [
        make('old', {}),
        make('other', { subject: 'mss', lesson }),
        make('same', { lesson, due: '2027-01-19' }),
        make('closed', { lesson, done: true }),
      ],
      'pfo',
      lesson,
    );
    expect(list.map((t) => t.id)).toEqual(['same', 'old']);
  });
  it('keeps accepted work accessible, without counting it as still due', () => {
    const lesson = '2026-12-17.09:00';
    const rows = [
      make('old', { done: true, lesson }),
      make('ready', { stage: 'ready' }),
      make('todo', {}),
      make('viva', { stage: 'defense', lesson }),
    ];
    expect(lessonTasks(rows, 'pfo', lesson, true).map((x) => x.id)).toEqual([
      'viva',
      'ready',
      'todo',
      'old',
    ]);
    expect(workSummary(rows)).toMatchObject({
      submitted: 1,
      ready: 2,
      left: 1,
      total: 4,
      percent: 25,
    });
  });
  it('separates academic debt from errands and an upcoming defense', () => {
    const today = '2026-12-17';
    const debt = (data: Fields) => isDebt(make('t', data).data, today);
    expect(debt({ stage: 'defense' })).toBe(false);
    expect(debt({ stage: 'defense', due: '2026-12-16' })).toBe(true);
    expect(debt({ category: 'debt', subject: '', due: '2026-12-18' })).toBe(
      true,
    );
    expect(debt({ category: 'personal', due: '2026-12-02' })).toBe(false);
    expect(debt({ category: 'reminder', subject: '', due: '2026-12-02' })).toBe(
      false,
    );
    expect(debt({ stage: 'revise', due: '2026-12-18' })).toBe(true);
    expect(debt({ done: true, category: 'debt', due: '2026-12-02' })).toBe(
      false,
    );
  });
  it('never pairs a grade to a work item by its title', () => {
    const r = make('a', { title: 'ПР 5' }),
      date = '2026-12-17';
    const data = workGradeData(r, date);
    const mark = {
      ...make('g', { ...data, grade: 4, previous: [{ date, grade: 2 }] }),
      kind: 'grade',
    };
    const other = {
      ...make('other', { title: 'ПР 5', date, grade: 2 }),
      kind: 'grade',
    };
    const scores = gradesByWork([r, mark, other]);
    expect(scores.size).toBe(1);
    expect(scores.get('a')).toBe(mark);
    expect(attempts(mark.data)).toEqual([{ date, grade: 2 }]);
    expect(attempts(other.data)).toEqual([]);
  });
  it('respects the teacher of the attached lesson, including substitutions', () => {
    const r = make('a', { lesson: '2026-12-17.09:00' });
    const d = {
      date: '2026-12-17',
      lessons: [{ start: '09:00', teacher: 'Замена', subject: 'pfo' }],
      records: [],
      subjects: { pfo: { teacher: 'Основной' } },
    };
    expect(workTeacher(d as unknown as import('./client').Desk, r)).toBe(
      'Замена',
    );
    d.date = '2026-12-18';
    expect(workTeacher(d as unknown as import('./client').Desk, r)).toBe(
      'Основной',
    );
  });
});
