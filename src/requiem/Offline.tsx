import { useState } from 'preact/hooks';
import { useSyncExternalStore } from 'preact/compat';
import { api, type Desk, type Identity } from './client';
import {
  syncDrafts,
  savedWeek,
  type OfflineDay,
  subscribeVault,
  clearVault,
  createVault,
  hasVault,
  lock,
  opened,
  snapshotDesk,
  unlock,
  writeDraft,
} from './vault';
import { moscowClock } from '../core/time';
import './offline.css';

export function Offline({
  u,
  d,
  reload,
}: {
  u?: Identity;
  d?: Desk;
  reload?: () => Promise<void>;
}) {
  const [pw, phrase] = useState(''),
    [msg, say] = useState(''),
    [title, task] = useState(''),
    [remove, ask] = useState(false),
    [busy, set] = useState(false);
  const snap = useSyncExternalStore(subscribeVault, opened);
  async function act(fn: () => Promise<void>) {
    set(true);
    say('');
    try {
      await fn();
      phrase('');
    } catch (e) {
      say((e as Error).message);
    } finally {
      set(false);
    }
  }
  if (!u && !hasVault()) return null;
  const own = snap && (!u || snap.user === u.username);
  return (
    <section class="rq-card offline-copy">
      <h2>{own && snap.week?.length ? 'Неделя офлайн' : 'Офлайн-доступ'}</h2>
      {!snap && (
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void act(async () => {
              if (hasVault()) {
                const s = await unlock(pw);
                if (u && s.user !== u.username) {
                  lock();
                  throw Error('Копия другого аккаунта');
                }
                if (u && navigator.onLine && s.drafts.length) await reload?.();
              } else if (u && d) {
                await navigator.serviceWorker.register('/account/worker.js', {
                  scope: '/account/',
                });
                await navigator.serviceWorker.ready;
                await createVault(pw, u, d, await savedWeek(u, d));
              }
            });
          }}
        >
          <p>
            Сохрани расписание и отметки на 7 дней с выбранной даты, а также
            задачи и поездки выбранного дня. Копия защищена отдельной фразой.
          </p>
          <label>
            Фраза офлайн-доступа
            <input
              type="password"
              autoComplete="off"
              minLength={12}
              required
              value={pw}
              onInput={(e) => phrase(e.currentTarget.value)}
            />
          </label>
          <button disabled={busy}>
            {hasVault()
              ? 'Открыть сохранённую копию'
              : 'Сохранить на устройстве'}
          </button>
        </form>
      )}
      {own && (
        <>
          <p class="off-stamp">
            Сохранено{' '}
            {new Date(snap.at).toLocaleString('ru-RU', {
              day: 'numeric',
              month: 'short',
              hour: '2-digit',
              minute: '2-digit',
            })}{' '}
            · Только чтение
          </p>
          {snap.week?.length ? (
            <OfflineWeek key={snap.at} days={snap.week} />
          ) : null}
          <details open={!u && !snap.week?.length}>
            <summary>
              {snap.week?.length ? 'Поездки и задачи' : 'Сохранённые данные'} ·{' '}
              {labelDate(snap.day)}
            </summary>
            {!snap.week?.length &&
              snap.lessons.map((l) => (
                <p key={l.start}>
                  {l.start} – {l.end} · {l.title}
                </p>
              ))}
            {!snap.trips.length && !snap.tasks.length && (
              <p>Поездок и задач нет.</p>
            )}
            {snap.trips.map((t) => (
              <p key={t.id}>
                {t.data.direction === 'out' ? 'Домой' : 'Туда'} · №{' '}
                {String(t.data.number)} · {String(t.data.departure)} –{' '}
                {String(t.data.arrival)}
                {t.data.overnight ? ' +1' : ''}
                {t.data.delay && !t.data.cancelled
                  ? ' · задержка ' + t.data.delay + ' мин'
                  : ''}
                {t.data.cancelled ? ' · отменён' : ''}
              </p>
            ))}
            {snap.tasks.map((t) => (
              <p>
                {t.title} · {t.due}
              </p>
            ))}
          </details>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void act(async () => {
                await writeDraft({
                  kind: 'task',
                  id: crypto.randomUUID(),
                  version: 0,
                  data: { title, due: snap.day, category: 'personal' },
                });
                task('');
              });
            }}
          >
            <label>
              Задача в офлайн-черновики
              <input
                maxLength={180}
                required
                value={title}
                onInput={(e) => task(e.currentTarget.value)}
              />
            </label>
            <button disabled={busy}>Записать</button>
          </form>
          <p>Черновиков на устройстве · {snap.drafts.length}</p>
          <p class="off-stamp">
            Новые задачи на {labelDate(snap.day)} отправятся при подключении.
          </p>
          {u && d && (
            <button
              disabled={busy}
              onClick={() =>
                act(async () => {
                  await syncDrafts(u.username);
                  const fresh = await api<Desk>('workspace?day=' + d.date);
                  await snapshotDesk(u, fresh, await savedWeek(u, fresh));
                  await reload?.();
                  say('Копия и черновики синхронизированы');
                })
              }
            >
              Синхронизировать
            </button>
          )}
          <button
            onClick={() => {
              lock();
            }}
          >
            Закрыть копию
          </button>
        </>
      )}
      {hasVault() && own && (
        <button
          onClick={() => {
            if (!remove) {
              ask(true);
              return;
            }
            clearVault();
            ask(false);
          }}
        >
          {' '}
          {remove
            ? 'Подтвердить удаление копии с черновиками'
            : 'Удалить копию с устройства'}
        </button>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
const dateText = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
const weekday = new Intl.DateTimeFormat('ru-RU', {
  weekday: 'short',
  timeZone: 'UTC',
});
function labelDate(iso: string) {
  return dateText.format(new Date(iso + 'T12:00Z'));
}
const mark = {
  present: 'Был',
  absent: 'Пропуск',
  late: 'Опоздание',
  excused: 'Уважительная причина',
  partial: 'Часть урока',
};
function OfflineWeek({ days }: { days: OfflineDay[] }) {
  const today = moscowClock().date;
  const [picked, pick] = useState(() =>
    Math.max(
      0,
      days.findIndex((d) => d.date === today),
    ),
  );
  const day = days[picked];
  return (
    <section class="off-week" aria-label="Сохранённая неделя">
      <div class="off-days" role="group" aria-label="Выбери день">
        {days.map((item, i) => (
          <button
            type="button"
            key={item.date}
            aria-label={labelDate(item.date)}
            aria-current={item.date === today ? 'date' : undefined}
            aria-pressed={i === picked}
            onClick={() => pick(i)}
          >
            <span>{weekday.format(new Date(item.date + 'T12:00Z'))}</span>
            <b>{Number(item.date.slice(-2))}</b>
          </button>
        ))}
      </div>
      <div
        aria-live="polite"
        aria-atomic="true"
        key={day.date}
        class="off-sheet"
      >
        <h3>
          {labelDate(day.date)} {day.date === today && <small>Сегодня</small>}
        </h3>
        {day.events.map((event, i) => (
          <p key={i}>
            {[event.title, event.when || event.start, event.room]
              .filter(Boolean)
              .join(' · ')}
          </p>
        ))}
        {!day.slots.length && !day.events.length && (
          <p>
            {day.state === 'pending'
              ? 'Расписание пока не опубликовано'
              : day.state === 'break'
                ? 'Каникулы'
                : 'Занятий нет'}
          </p>
        )}
        {day.slots.map((l) => (
          <div key={l.start} class="off-lesson">
            <time>
              {l.start}
              <small>{l.end}</small>
            </time>
            <div>
              <strong>{l.title}</strong>
              {(l.room || l.teacher) && (
                <small>
                  {[
                    l.room && (/^\d/.test(l.room) ? 'Каб. ' + l.room : l.room),
                    l.teacher,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </small>
              )}
              <span data-mark={l.status || 'open'}>
                {l.status ? mark[l.status] : 'Без отметки'}
                {l.status === 'partial' && l.minutes_present != null
                  ? ' · ' + l.minutes_present + ' мин'
                  : ''}
                {l.automatic ? ' · авто' : ''}
              </span>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
