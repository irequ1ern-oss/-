import { it, expect, vi, afterEach } from 'vitest';
import {
  createVault,
  hasVault,
  opened,
  unlock,
  lock,
  writeDraft,
  snapshotDesk,
  clearDrafts,
} from './vault';
import type { Desk, Identity, Change } from './client';

afterEach(() => {
  lock();
  vi.unstubAllGlobals();
});
it('keeps a dated snapshot and pending offline task encrypted across restarts', async () => {
  const storage = new Map<string, string>();
  vi.stubGlobal('localStorage', {
    getItem: (k: string) => storage.get(k) ?? null,
    setItem: (k: string, v: string) => storage.set(k, v),
  });
  const owner: Identity = {
    username: 'study-owner',
    role: 'Member',
    must_change: false,
    permissions: { accounts: false, schedule: false, catalog: false, ai: true },
  };
  const desk = {
    username: owner.username,
    date: '2026-11-25',
    lessons: [],
    tasks: [],
    records: [],
  } as unknown as Desk;
  const entry: Change = {
    kind: 'task',
    id: 'd1',
    version: 0,
    data: { title: 'Черновик курсовой' },
  };
  const week = [
    {
      date: desk.date,
      events: [],
      slots: [
        {
          date: desk.date,
          title: 'Черчение',
          start: '10:00',
          end: '10:45',
          subject: 'ig',
          room: '9',
          status: 'partial' as const,
          minutes_present: 15,
          automatic: false,
        },
      ],
    },
  ];
  await createVault('Тестовая фраза для устройства', owner, desk, week);
  await writeDraft(entry);
  expect([...storage.values()].join('')).not.toContain('Черновик');
  expect([...storage.values()].join('')).not.toContain('Черчение');
  lock();
  expect(hasVault()).toBe(true);
  expect(opened()).toBeNull();
  await expect(unlock('неверная фраза')).rejects.toThrow();
  await unlock('Тестовая фраза для устройства');
  await snapshotDesk(
    { ...owner, username: 'other' },
    { ...desk, date: '2026-11-26' },
  );
  expect(opened()?.week).toEqual(week);
  expect(opened()?.day).toBe(desk.date);
  expect(opened()?.drafts).toEqual([entry]);
  await clearDrafts(['d1']);
  expect(opened()?.drafts).toEqual([]);
});
