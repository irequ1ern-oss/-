import { describe, expect, it } from 'vitest';
import { clockAt } from '../core/time';
import { paired } from './AssistantCards';
import { hintFor } from './AssistantHint';
import type { Desk, Entry, Fields } from './client';

const date = '2026-12-16';
const first = { title: 'История', start: '09:00', end: '09:45', room: '27' };
const second = { ...first, start: '09:55', end: '10:40' };
function row(kind: string, data: Fields): Entry {
  return { kind, id: 'default', data, version: 1, updated: '' };
}
function desk(opts: Partial<Desk> = {}): Desk {
  return {
    today: date,
    date,
    records: [],
    tasks: [],
    stats: [],
    lessons: [{ ...first, date, subject: 'history' }],
    subjects: {},
    ...opts,
  } as Desk;
}
describe('Карточки личного чата', () => {
  it('joins only both halves of a single actual pair', () => {
    const slots = [first, second];
    expect(paired(slots)).toEqual([{ ...first, end: '10:40' }]);
    expect(first.end).toBe('09:45');
    expect(paired([first, { ...second, room: '6' }])).toHaveLength(2);
    expect(paired([first, { ...second, title: 'МСС' }])).toHaveLength(2);
    expect(
      paired([first, { ...second, start: '10:50', end: '11:35' }]),
    ).toHaveLength(2);
  });
  it('only shows the next relevant alert for the actual Moscow date', () => {
    const info = desk({
      records: [
        row('commute', {
          mode: 'duration',
          inbound_minutes: 45,
          outbound_minutes: 60,
        }),
      ],
    });
    expect(hintFor(info, clockAt(date, '07:44'))).toBeNull();
    expect(hintFor(info, clockAt(date, '07:45'))?.detail).toBe(
      'До выхода 30 мин',
    );
    expect(hintFor(info, clockAt(date, '08:15'))?.detail).toBe('Пора выходить');
    expect(hintFor(info, clockAt(date, '08:16'))).toBeNull();
    expect(hintFor(info, clockAt('2026-12-17', '08:15'))).toBeNull();
    info.records.push(row('workshop', { daily_hints: false }));
    expect(hintFor(info, clockAt(date, '08:15'))).toBeNull();
  });
  it('respects personal shifts without guessing a departure for unknown hours', () => {
    const d = desk({
      lessons: [],
      semester: {
        status: 'practice',
        first: date,
        last: date,
        plan: { shift: '2', days: [], start: '14:00', to_site: 60 },
      },
    });
    expect(hintFor(d, clockAt(date, '12:42'))).toMatchObject({
      title: 'На практику · 13:00',
      target: 'desk',
    });
    d.semester!.plan.rail = true;
    expect(hintFor(d, clockAt(date, '12:42'))?.target).toBe('transit');
    d.semester!.plan.start = null;
    expect(hintFor(d, clockAt(date, '12:42'))).toBeNull();
  });
  it('prioritizes cancellations, then unblocked tasks and subject risks', () => {
    const d = desk({
      substitutions: {
        changes: [{ ...first, number: 1, previous: 'history', subject: null }],
        url: null,
        updated: '',
      },
      tasks: [{ _id: 'a', title: 'Закрыть работу', due: date, blocked: false }],
      stats: [
        {
          subject: 'history',
          target: 80,
          percent: 61,
          total: 100,
          attended: 61,
        } as Desk['stats'][number],
      ],
    });
    const now = clockAt(date, '08:01');
    expect(hintFor(d, now)?.target).toBe('oracle');
    d.substitutions = null;
    expect(hintFor(d, now)?.target).toBe('tasks');
    d.tasks[0].blocked = true;
    expect(hintFor(d, now)?.target).toBe('stats');
    expect(hintFor(d, clockAt(date, '09:45'))).toBeNull();
  });
});
import type { Message, Call } from './stream';
import { recordDecision, suggestions, searchHistory } from './dialogue';

describe('Уточнения в чате', () => {
  const task: Call = {
    name: 'get_tasks',
    card: {
      kind: 'tasks',
      subject: 'pfo',
      title: 'ПФО',
      count: 1,
      rows: [{ title: 'Чертёж', due: date, blocked: false }],
    },
  };
  const review: Call = {
    name: 'study_batch',
    proposal: 'review',
    status: 'awaiting_confirmation',
    parts: [{ kind: 'grade', title: 'Доклад', subject: 'История', grade: 5 }],
  };
  const items: Message[] = [
    {
      id: 12,
      question: 'Что осталось?',
      answer: 'Проверь список',
      tools: [task],
    },
    { id: 16, question: 'Я сдал', answer: 'Проверь', tools: [review] },
  ];
  it('finds visible card titles, grades and subjects and ignores service IDs', () => {
    expect(searchHistory(items, 'чертеж', 'Все').map((i) => i.id)).toEqual([
      12,
    ]);
    expect(searchHistory(items, 'ПФО', 'Расчёты').length).toBe(1);
    expect(
      searchHistory(items, 'история', 'Действия').map((i) => i.id),
    ).toEqual([16]);
    expect(searchHistory(items, 'review', 'Все')).toEqual([]);
    expect(searchHistory(items, '', 'Все').map((i) => i.id)).toEqual([16, 12]);
    expect(items[0].id).toBe(12);
  });
  it('updates only the selected proposal without changing history order', () => {
    const changed = recordDecision(items, 'review', 'replaced');
    expect(changed[0]).toBe(items[0]);
    expect(changed[1].tools[0].status).toBe('replaced');
    expect(review.status).toBe('awaiting_confirmation');
  });
  it('keeps reminder suggestions private and never suggests a write on empty tasks', () => {
    const trip: Call = {
      name: 'simulate_decision',
      card: {
        kind: 'journey',
        day: date,
        pair: 3,
        end: 880,
        fullEnd: 990,
        rail: true,
        practice: false,
        now: false,
        trip: null,
        alarm: true,
        alerts: [],
        home: null,
        skipped: 2,
        impacts: [],
        saved: null,
      },
    };
    expect(suggestions([trip], true)).toContain('А после второй?');
    expect(suggestions([trip], true)).toContain('Напомни выйти');
    expect(suggestions([trip], false)).not.toContain('Напомни выйти');
    expect(suggestions([review], true)).toEqual([]);
    expect(
      suggestions(
        [{ ...task, card: { kind: 'tasks', count: 0, rows: [] } }],
        false,
      ),
    ).not.toContain('Перенеси первую на завтра');
  });
});
