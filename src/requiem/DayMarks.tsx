import { useState, useEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { api, words, localStamp, type Desk, type Entry, type Lesson } from './client';

type Row = {
  id: number;
  at: string;
  start: string;
  action: string;
  before: string | null;
  after: string | null;
  lessons: number | null;
};
function History({ d }: { d: Desk }) {
  const [rows, set] = useState<Row[]>();
  const [error, fail] = useState(''),
    [attempt, retry] = useState(0);
  useEffect(() => {
    const c = new AbortController();
    fail('');
    api<{ username: string; entries: Row[] }>(
      'attendance/history?day=' + d.date,
      undefined,
      c.signal,
    )
      .then((v) => {
        if (c.signal.aborted) return;
        if (v.username !== d.username) {
          window.dispatchEvent(new Event('session-ended'));
          return;
        }
        set(v.entries);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [d.username, d.date, attempt]);
  if (error)
    return (
      <p role="alert">
        {error} <button onClick={() => retry(attempt + 1)}>Повторить</button>
      </p>
    );
  if (!rows) return <p role="status">Загружаю историю…</p>;
  if (!rows.length) return <p>За этот день пока нет изменений в истории.</p>;
  return (
    <>
      <p class="nt-hint">
        Последние изменения за {d.date.split('-').reverse().join('.')} · МСК
      </p>
      <ol class="nt-history">
        {rows.map((v) => (
          <li key={v.id}>
            <time dateTime={v.at}>{localStamp(v.at)}</time>
            <span>
              {v.action === 'attendance.auto'
                ? 'Автопропуски · ' + v.lessons
                : v.start +
                  ' · ' +
                  (v.before ? words[v.before] + ' → ' : '') +
                  (v.action === 'delete'
                    ? 'Снято'
                    : v.after
                      ? words[v.after]
                      : 'Отметка сохранена')}
            </span>
          </li>
        ))}
      </ol>
    </>
  );
}

function PickMarks({
  available,
  marks,
  busy,
  mark,
  error,
}: {
  available: Lesson[];
  marks: Map<string, Entry>;
  busy: boolean;
  mark: (starts: string[], status: string) => void;
  error: string;
}) {
  const [picked, pick] = useState(() =>
    available
      .filter((l) => !marks.has(l.start) || marks.get(l.start)?.automatic)
      .map((l) => l.start),
  );
  const [status, set] = useState('present');
  const all = available.map((l) => l.start);
  const chosen = all.filter((start) => picked.includes(start));
  const updates = chosen.filter(
    (start) =>
      marks.get(start)?.data.status !== status || marks.get(start)?.automatic,
  );
  const replacing = updates.filter((start) => marks.has(start)).length;
  return (
    <div class="nt-picker">
      <div class="nt-select-head">
        <span>Выбрано · {chosen.length}</span>
        <button
          disabled={busy}
          onClick={() => pick(chosen.length === all.length ? [] : all)}
        >
          {chosen.length === all.length ? 'Снять выбор' : 'Весь день'}
        </button>
      </div>
      {available.map((l) => {
        const value = marks.get(l.start);
        return (
          <label key={l.start}>
            <input
              type="checkbox"
              checked={picked.includes(l.start)}
              disabled={busy}
              onChange={(e) =>
                pick(
                  e.currentTarget.checked
                    ? [...chosen, l.start]
                    : chosen.filter((t) => t !== l.start),
                )
              }
            />
            <time>{l.start}</time>
            <span>
              {l.title}
              <small>
                {value
                  ? (value.automatic ? 'Авто · ' : '') +
                    words[String(value.data.status)]
                  : 'Без отметки'}
              </small>
            </span>
          </label>
        );
      })}
      <div class="nt-tabs" role="group" aria-label="Общая отметка">
        {['present', 'absent', 'excused'].map((s) => (
          <button
            key={s}
            disabled={busy}
            onClick={() => set(s)}
            aria-pressed={status === s}
          >
            {s === 'excused' ? 'Уважит.' : words[s]}
          </button>
        ))}
      </div>
      <p class="nt-hint" aria-live="polite">
        {replacing
          ? 'Будут заменены прежние отметки · ' + replacing
          : chosen.length && !updates.length
            ? 'Эти отметки уже стоят.'
            : 'В списке только начавшиеся уроки.'}
      </p>
      {error && <p role="alert">{error}</p>}
      <button
        class="nt-primary"
        disabled={busy || !updates.length}
        onClick={() => mark(updates, status)}
      >
        {busy ? 'Сохраняю…' : 'Сохранить · ' + updates.length}
      </button>
    </div>
  );
}

export function DayMarks({
  d,
  available,
  marks,
  busy,
  mark,
  error,
  editing,
  change,
}: {
  d: Desk;
  available: Lesson[];
  marks: Map<string, Entry>;
  busy: boolean;
  mark: (starts: string[], status: string) => void;
  error: string;
  editing: boolean;
  change: (open: boolean) => void;
}) {
  const [history, show] = useState(false);
  const key = JSON.stringify([
    d.calendar_revision,
    d.lessons.map((l) => [l.start, marks.get(l.start)?.version]),
  ]);
  return (
    <div class="nt-day-actions">
      {!!available.length && (
        <button class="nt-action" disabled={busy} onClick={() => change(true)}>
          <Icon name="check-square" size={18} />
          Отметить день
        </button>
      )}
      <button class="nt-action" onClick={() => show(true)}>
        <Icon name="clock" size={17} />
        История
      </button>
      {editing && (
        <Sheet back title="Отметить день" close={() => change(false)}>
          <PickMarks
            key={key}
            available={available}
            marks={marks}
            busy={busy}
            mark={mark}
            error={error}
          />
        </Sheet>
      )}
      {history && (
        <Sheet back title="История отметок" close={() => show(false)}>
          <History d={d} />
        </Sheet>
      )}
    </div>
  );
}
