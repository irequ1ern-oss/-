import { describe, expect, it } from 'vitest';
import { clockAt } from '../core/time';
import type { Desk, Entry, Fields } from './client';
import { priorities } from './priorities';

const date = '2026-12-21';
const now = (time: string) => clockAt(date, time);
const lesson = {
  date,
  title: 'МСС',
  start: '09:00',
  end: '09:45',
  subject: 'mss',
  room: '27',
};
const task = {
  _id: 'a',
  title: 'Закрыть работу',
  due: '2026-12-20',
  blocked: false,
};
const entry = (kind: string, data: Fields): Entry => ({
  kind,
  id: 'a',
  version: 1,
  data,
  updated: '',
});
const info = (changes: Partial<Desk> = {}) =>
  ({
    date,
    today: date,
    lessons: [lesson],
    records: [],
    tasks: [task],
    subjects: { mss: { id: 'mss', short: 'МСС', full: 'Метрология' } },
    ...changes,
  }) as Desk;
const exam = {
  kind: 'exam',
  title: 'Материаловедение',
  date: '2026-12-22',
  start: '10:00',
} as const;

describe('Главная · что важно сейчас', () => {
  it('в ближайшие 90 минут выводит замену перед экзаменом и долгом, убирает прошедшую', () => {
    const d = info({
      next_exam: exam,
      substitutions: {
        changes: [{ ...lesson, number: 1, previous: 'history' }],
        url: null,
        updated: '',
      },
    });
    expect(priorities(d, now('07:29'), true)[0].kind).toBe('exam');
    const active = priorities(d, now('07:30'), true);
    expect(active.map((x) => x.kind)).toEqual(['changes', 'exam', 'task']);
    expect(active[0].title).toContain('27');
    expect(priorities(d, now('09:45'), true).map((x) => x.kind)).toEqual([
      'exam',
      'task',
    ]);
  });
  it('не показывает кабинет отменённого занятия', () => {
    const d = info({
      lessons: [],
      substitutions: {
        changes: [{ ...lesson, number: 1, previous: 'mss', subject: null }],
        url: null,
        updated: '',
      },
    });
    expect(priorities(d, now('08:59'), false)[0]).toMatchObject({
      title: 'МСС',
      label: 'Отмена · 09:00',
    });
  });
  it('показывает ближайший экзамен только в пределах трёх дней', () => {
    const check = (day: string) =>
      priorities(
        info({ tasks: [], next_exam: { ...exam, date: day } }),
        now('13:00'),
        true,
      );
    expect(check('2026-12-24')[0].key).toBe('2026-12-24');
    expect(check('2026-12-25')).toEqual([]);
    expect(check(date)).toEqual([]);
  });
  it('после посадки следует расписанию первого доступного рейса с учётом задержки', () => {
    const trip = (
      number: string,
      departure: string,
      arrival: string,
      cancelled = false,
    ) =>
      entry('trip', {
        direction: 'out',
        number,
        date,
        departure,
        arrival,
        cancelled,
        delay: 5,
      });
    const d = info({
      records: [
        trip('2', '10:00', '11:15'),
        trip('4', '10:45', '11:30', true),
        trip('6', '11:00', '12:15'),
        trip('8', '11:20', '13:20'),
      ],
    });
    const read = (time: string) => priorities(d, now(time), true);
    expect(read('11:04').map((x) => x.kind)).toEqual(['task']);
    expect(read('12:00')[0]).toMatchObject({
      kind: 'train',
      title: 'Прибытие в 12:20 · через 20 мин',
    });
    expect(read('12:20')[0].label).toContain('№ 6');
    expect(read('12:26')).toHaveLength(1);
    expect(priorities(d, now('12:10'), false)[0].kind).toBe('task');
  });
  it('предлагает доступную задачу или её обязательное условие', () => {
    const blocked = { ...task, blocked: true, depends: 'b' };
    const dependency = { ...task, _id: 'b', due: '2026-12-25' };
    const d = info({ tasks: [blocked, dependency] });
    expect(priorities(d, now('07:00'), true)[0]).toMatchObject({
      key: 'b',
      label: 'Сначала выполнить',
    });
    d.tasks.push({ ...task, _id: 'c', due: date });
    expect(priorities(d, now('07:00'), true)[0]).toMatchObject({
      key: 'c',
      label: 'Сдать сегодня',
    });
  });
  it('не переносит события в другой день или на устаревший экран', () => {
    expect(
      priorities(info({ today: '2026-12-22' }), now('10:05'), true),
    ).toEqual([]);
    expect(
      priorities(info({ date: '2026-12-20' }), now('10:05'), true),
    ).toEqual([]);
    expect(
      priorities(
        info({ tasks: [{ ...task, done: true }] }),
        now('09:00'),
        true,
      ),
    ).toEqual([]);
  });
});
it('выводит работу к текущей паре выше долгов и остальных дел на сегодня', () => {
  const first = { ...task, _id: 'b', due: date };
  const current = {
    ...first,
    _id: 'c',
    subject: 'mss',
    lesson: date + '.09:00',
  };
  const d = info({ tasks: [task, first, current] });
  expect(priorities(d, now('09:05'), false)[0]).toMatchObject({
    key: 'c',
    label: 'Сегодня · МСС · 09:00',
  });
  expect(priorities(d, now('09:45'), false)[0].key).toBe('b');
  d.tasks[2].blocked = true;
  expect(priorities(d, now('09:05'), false)[0].key).toBe('b');
});
it('после последней пары предлагает завтрашнюю сдачу, в свободный день ждёт вечера', () => {
  const d = info({ tasks: [{ ...task, _id: 'next', due: '2026-12-22' }] });
  expect(priorities(d, now('09:44'), false)).toEqual([]);
  expect(priorities(d, now('09:45'), false)[0].label).toBe('Сдать завтра');
  d.lessons = [];
  expect(priorities(d, now('16:59'), false)).toEqual([]);
  expect(priorities(d, now('17:00'), false)[0].key).toBe('next');
});
