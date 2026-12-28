import { describe, it, expect } from 'vitest';
import { type Entry, type Fields } from './client';
import {
  moveTask,
  bySubject,
  stageOf,
  stages,
  progress,
  lessonTasks,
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
});
