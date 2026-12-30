import { createContext } from 'preact';
import { useContext } from 'preact/hooks';
import { api, type Desk } from './client';
import type { Horizon } from './outlook';
import type { Day } from './journal';
import type { Forecast } from './weather';

// Each slot owns just the latest response and an in-flight read. Nothing survives
// unmounting the account. A late response cannot overwrite a newer revision.
export class SessionRead<T> {
  private last?: { key: string; value: T; at: number };
  private flight?: {
    key: string;
    controller: AbortController;
    work: Promise<T>;
  };
  constructor(private lifetime: number) {}
  peek(key: string) {
    const saved = this.last;
    if (!saved || saved.key !== key) return;
    const age = Date.now() - saved.at;
    if (age >= 0 && age < this.lifetime) return saved.value;
  }
  read(key: string, fetcher: (signal: AbortSignal) => Promise<T>) {
    const hit = this.peek(key);
    if (hit !== undefined) return Promise.resolve(hit);
    if (this.flight?.key === key) return this.flight.work;
    this.clear();
    const controller = new AbortController();
    const work = fetcher(controller.signal)
      .then((value) => {
        if (!controller.signal.aborted)
          this.last = { key, value, at: Date.now() };
        return value;
      })
      .finally(() => {
        if (this.flight?.controller === controller) this.flight = undefined;
      });
    this.flight = { key, controller, work };
    return work;
  }
  clear() {
    this.flight?.controller.abort();
    this.flight = undefined;
    this.last = undefined;
  }
}

export type Month = Pick<Horizon, 'today' | 'username' | 'revision'> & {
  days: Day[];
  since: string | null;
};
export class StudyMemory {
  month = new SessionRead<Month>(60_000);
  week = new SessionRead<Horizon>(60_000);
  outlook(d: Desk) {
    return this.week.read(studyKey(d), async (signal) =>
      matchStudy(d, await api<Horizon>('study/outlook', undefined, signal)),
    );
  }
  weather = new SessionRead<Forecast | null>(300_000);
  brief = new SessionRead<{ text: string }>(300_000);
  clear() {
    this.month.clear();
    this.week.clear();
    this.weather.clear();
    this.brief.clear();
  }
}
export const MemoryContext = createContext<StudyMemory | null>(null);
export function useStudyMemory() {
  const session = useContext(MemoryContext);
  if (!session) throw new Error('Нет открытого аккаунта');
  return session;
}

export function studyKey(d: Desk, period = '') {
  return JSON.stringify([
    d.username,
    d.today,
    d.calendar_revision,
    period,
    d.records_revision ??
      d.records.map((r) => [r.kind, r.id, r.version, r.updated]),
  ]);
}
export class ScheduleChanged extends Error {}
export function matchStudy<
  T extends Pick<Horizon, 'today' | 'username' | 'revision'>,
>(d: Desk, result: T): T {
  if (result.username !== d.username) {
    window.dispatchEvent(new Event('session-ended'));
    throw new Error('Аккаунт изменился');
  }
  if (
    result.today !== d.today ||
    (d.calendar_revision && result.revision !== d.calendar_revision)
  )
    throw new ScheduleChanged(
      'Расписание изменилось. Обнови данные перед расчётом.',
    );
  return result;
}
// Short, account-local backtracking window. Never reuse data across a changed
// schedule, a new minute, a mutation, or a trip/settings revision.
export class RecentDays {
  private days = new Map<string, { data: Desk; at: number }>();
  private version = '';
  remember(d: Desk) {
    if (!d.records_revision) {
      this.clear();
      return;
    }
    const ver = JSON.stringify([
      studyKey(d),
      d.personal_rail?.watch?.revision,
      d.personal_rail?.reminders?.version,
    ]);
    if (this.version !== ver) this.clear();
    this.version = ver;
    this.days.delete(d.date);
    this.days.set(d.date, { data: d, at: Date.now() });
    if (this.days.size > 5) this.days.delete(this.days.keys().next().value!);
  }
  find(day: string, user: string, today: string) {
    const hit = this.days.get(day),
      now = Date.now();
    return hit &&
      hit.data.username === user &&
      hit.data.today === today &&
      now >= hit.at &&
      now - hit.at < 30000 &&
      Math.floor(hit.at / 60000) === Math.floor(now / 60000)
      ? hit.data
      : undefined;
  }
  clear() {
    this.days.clear();
  }
}
