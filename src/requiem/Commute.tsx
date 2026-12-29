import { TimeField } from './TimeField';
import { timeLabel } from './daily';
import { useClock } from './useClock';
import { RouteLine } from './RouteLine';
import { useState } from 'preact/hooks';
import { toMinutes } from '../core/time';
import { api, hm, type Desk } from './client';

// Only the first commitment sets the outbound deadline.
export function firstExam(d: Pick<Desk, 'events' | 'lessons'>) {
  const earliest = d.events
    ?.filter((e) => e.kind === 'exam' && e.start)
    .sort((a, b) => a.start!.localeCompare(b.start!))[0];
  return earliest?.start &&
    (!d.lessons[0] || earliest.start <= d.lessons[0].start)
    ? earliest
    : undefined;
}

export type CommuteDesk = Pick<Desk, 'records' | 'personal_rail' | 'semester'>;

export function practiceRoute(d: CommuteDesk) {
  const p = d.semester?.plan;
  return !!(
    d.personal_rail ||
    p?.rail ||
    p?.to_site != null ||
    p?.from_site != null ||
    p?.route_note?.trim() ||
    p?.ready_minutes
  );
}

export function showJourney(d: CommuteDesk) {
  return (
    !d.semester ||
    practiceRoute(d) ||
    d.records.some(
      (r) => r.kind === 'commute' || r.kind === 'travel' || r.kind === 'trip',
    )
  );
}

export function commute(d: CommuteDesk) {
  const entry = d.records.find((r) => r.kind === 'commute');
  const scheduled = entry
    ? entry.data.mode === 'scheduled'
    : !!d.personal_rail ||
      d.records.some((r) => r.kind === 'trip' || r.kind === 'travel');
  return {
    entry,
    ready: Number(entry?.data.ready_minutes ?? 0),
    scheduled,
    inbound: entry?.data.inbound_minutes,
    outbound: entry?.data.outbound_minutes,
  };
}

export function CommuteSettings({
  d,
  reload,
}: {
  d: Desk;
  reload: () => Promise<void>;
}) {
  const route = commute(d);
  const [version, advance] = useState(route.entry?.version ?? 0);
  const [mode, setMode] = useState(route.scheduled ? 'scheduled' : 'duration');
  const [ready, setReady] = useState(String(route.ready || ''));
  const [incoming, setIncoming] = useState(String(route.inbound ?? ''));
  const [outgoing, setOutgoing] = useState(String(route.outbound ?? ''));
  const [busy, setBusy] = useState(false),
    [message, say] = useState('');
  return (
    <form
      class="rq-card"
      onSubmit={async (e) => {
        e.preventDefault();
        setBusy(true);
        say('');
        try {
          await api('changes', {
            username: d.username,
            changes: [
              {
                kind: 'commute',
                id: 'default',
                version,
                data: {
                  mode,
                  ready_minutes: Number(ready),
                  inbound_minutes: incoming === '' ? null : Number(incoming),
                  outbound_minutes: outgoing === '' ? null : Number(outgoing),
                },
              },
            ],
          });
          advance(version + 1);
          await reload();
          say('Маршрут сохранён');
        } catch (err) {
          say((err as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <h2>Моя дорога</h2>
      <label>
        Способ расчёта
        <select
          value={mode}
          onChange={(e) => {
            setMode(e.currentTarget.value);
            say('');
          }}
        >
          <option value="duration">По времени в пути</option>
          <option value="scheduled">По расписанию транспорта</option>
        </select>
      </label>
      {mode === 'duration' ? (
        <>
          <p>Укажи обычное время от двери до двери для каждого направления.</p>
          <label>
            До учёбы, мин
            <input
              type="number"
              required
              min="0"
              max="1440"
              value={incoming}
              onInput={(e) => setIncoming(e.currentTarget.value)}
            />
          </label>
          <label>
            Домой, мин
            <input
              type="number"
              required
              min="0"
              max="1440"
              value={outgoing}
              onInput={(e) => setOutgoing(e.currentTarget.value)}
            />
          </label>
        </>
      ) : (
        <p>
          {d.personal_rail
            ? 'В «Дороге» можно сверить расписание и сохранить нужные электрички.'
            : 'После сохранения можно добавить отправления и время до остановки.'}
        </p>
      )}
      <label>
        На сборы перед учёбой, мин
        <input
          type="number"
          step={1}
          min={0}
          max={240}
          inputMode="numeric"
          placeholder="Например, 40"
          value={ready}
          onInput={(e) => setReady(e.currentTarget.value)}
        />
      </label>
      <button class="primary" disabled={busy}>
        Сохранить маршрут
      </button>
      <span role="status">{message}</span>
    </form>
  );
}
export function DirectJourney({ d }: { d: Desk }) {
  const { inbound, outbound, ready } = commute(d);
  const now = useClock();
  const [picked, setRelease] = useState<string>();
  const last = d.lessons.at(-1)?.end;
  const release =
    picked ??
    (d.date === now.date
      ? hm(Math.max(last ? toMinutes(last) : 0, now.minutes))
      : (last ?? ''));
  const exam = firstExam(d);
  const start = exam?.start ?? d.lessons[0]?.start;
  if (typeof inbound !== 'number' || typeof outbound !== 'number') return null;
  const home = release ? toMinutes(release) : null;
  return (
    <>
      <label class="nt-time">
        Время выхода домой
        <TimeField
          value={release}
          onInput={(e) => setRelease(e.currentTarget.value)}
        />
      </label>
      {home != null ? (
        <RouteLine
          day={d.date}
          stops={[
            {
              title: 'Выход с учёбы',
              at: home,
              detail: 'В пути · ' + outbound + ' мин',
            },
            { title: 'Дома', at: home + outbound },
          ]}
        />
      ) : (
        <p>
          В этот день нет занятий. Выбери время выхода, чтобы увидеть путь
          домой.
        </p>
      )}
      {start && (
        <p>
          {exam ? 'На экзамен' : 'На учёбу'} · выйти в{' '}
          {timeLabel(d.date, toMinutes(start) - inbound)} к началу в {start}.
          {ready > 0 &&
            ' Подъём в ' +
              timeLabel(d.date, toMinutes(start) - inbound - ready) +
              '.'}
        </p>
      )}
    </>
  );
}
