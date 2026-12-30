import { it, expect, vi, afterEach } from 'vitest';
import {
  SessionRead,
  StudyMemory,
  RecentDays,
  studyKey,
  matchStudy,
  ScheduleChanged,
} from './studyMemory';
import type { Desk } from './client';

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});
const desk = {
  username: 'me',
  date: '2026-12-30',
  today: '2026-12-30',
  calendar_revision: 'dec',
  records_revision: 'a',
  records: [],
} as unknown as Desk;

it('joins duplicate reads, expires without extending a hit, and retries failed requests', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const slot = new SessionRead<number>(1000);
  const read = vi.fn(async () => 9);
  const a = slot.read('a', read),
    b = slot.read('a', read);
  expect(a).toBe(b);
  await a;
  vi.setSystemTime(1999);
  expect(await slot.read('a', read)).toBe(9);
  expect(read).toHaveBeenCalledTimes(1);
  vi.setSystemTime(2000);
  expect(slot.peek('a')).toBeUndefined();
  await expect(
    slot.read('a', async () => {
      throw new Error('offline');
    }),
  ).rejects.toThrow();
  expect(await slot.read('a', read)).toBe(9);
  expect(read).toHaveBeenCalledTimes(2);
  vi.setSystemTime(1800);
  expect(slot.peek('a')).toBeUndefined();
});
it('does not publish a late response from a previous key or a closed session', async () => {
  const m = new StudyMemory();
  let finish!: (v: { text: string }) => void;
  let controller!: AbortSignal;
  const loser = m.brief.read('a', (signal) => {
    controller = signal;
    return new Promise((done) => {
      finish = done;
    });
  });
  await m.brief.read('b', async () => ({ text: 'new' }));
  expect(controller.aborted).toBe(true);
  finish({ text: 'old' });
  await loser;
  expect(m.brief.peek('b')).toEqual({ text: 'new' });
  const next = m.brief.read('c', async () => ({ text: 'c' }));
  m.clear();
  await next;
  expect(m.brief.peek('c')).toBeUndefined();
});
it('reuses a month across dates but discards a changed record, account, calendar or Moscow day', () => {
  const key = studyKey(desk, '2026-12');
  expect(studyKey({ ...desk, date: '2026-12-31' }, '2026-12')).toBe(key);
  for (const d of [
    { username: 'other' },
    { today: '2026-12-31' },
    { calendar_revision: 'jan' },
    { records_revision: 'b' },
  ])
    expect(studyKey({ ...desk, ...d }, '2026-12')).not.toBe(key);
  expect(studyKey(desk, '2027-01')).not.toBe(key);
  const data = { username: 'me', today: desk.today, revision: 'dec' };
  expect(matchStudy(desk, data)).toBe(data);
  expect(() => matchStudy(desk, { ...data, revision: 'jan' })).toThrow(
    ScheduleChanged,
  );
  expect(() => matchStudy(desk, { ...data, today: '2026-12-31' })).toThrow(
    ScheduleChanged,
  );
  const dispatchEvent = vi.fn();
  vi.stubGlobal('window', { dispatchEvent });
  expect(() => matchStudy(desk, { ...data, username: 'other' })).toThrow();
  expect(dispatchEvent).toHaveBeenCalledOnce();
});
it('keeps at most five recent days and never crosses a minute, day, user or edit', () => {
  const memory = new RecentDays();
  vi.useFakeTimers();
  vi.setSystemTime(10000);
  const get = (day = desk.date) => memory.find(day, 'me', desk.today);
  memory.remember(desk);
  expect(get()).toBe(desk);
  expect(memory.find(desk.date, 'other', desk.today)).toBeUndefined();
  expect(memory.find(desk.date, 'me', '2026-12-31')).toBeUndefined();
  vi.setSystemTime(40000);
  expect(get()).toBeUndefined();
  memory.remember(desk);
  vi.setSystemTime(60000);
  expect(get()).toBeUndefined();
  for (let i = 1; i <= 6; i++)
    memory.remember({ ...desk, date: '2026-12-0' + i });
  expect(get('2026-12-01')).toBeUndefined();
  expect(get('2026-12-02')).toBeDefined();
  memory.remember({ ...desk, records_revision: 'fresh' });
  expect(get('2026-12-02')).toBeUndefined();
  memory.clear();
  expect(get()).toBeUndefined();
});
