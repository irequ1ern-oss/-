import { TimeField } from './TimeField';
import { useEffect, useState } from 'preact/hooks';
import { addDays } from '../core/time';
import { DatePicker } from '../ui/DatePicker';
import bells from '../../data/bells.json';
import { api, ApiError, type Desk } from './client';
import { Sheet } from './Sheet';

export interface Slot {
  start: string;
  end: string;
  subjectId: string;
  room?: string;
  rooms?: string[];
  teacher?: string;
  single?: boolean;
}
interface Preview {
  removed: Slot[];
  added: Slot[];
}
interface Props {
  date: string;
  version: number;
  slots: Slot[];
  selected: Slot;
  subjects: Desk['subjects'];
  close: () => void;
  saved: () => void;
  refresh: () => void;
}
const local = (date: string) => date.split('-').reverse().join('.');
export function ScheduleMove({
  date,
  version,
  slots,
  selected,
  subjects,
  close,
  saved,
  refresh,
}: Props) {
  const bell = bells.find(
    (b) => b.start <= selected.start && selected.end <= b.end,
  );
  const pair =
    bell &&
    slots.filter((s) => bell.start <= s.start && s.end <= bell.end).length > 1;
  const [scope, choose] = useState<'lesson' | 'pair'>('lesson');
  const [to, target] = useState(addDays(date, 1));
  const [start, time] = useState(selected.start);
  const [reason, setReason] = useState('');
  const [preview, show] = useState<
    (Preview & { targetVersion: number }) | null
  >(null);
  const [error, fail] = useState('');
  const [busy, wait] = useState(false);
  const [conflict, setConflict] = useState(false);
  useEffect(() => {
    show(null);
    fail('');
  }, [scope, to, start, reason]);
  const run = async () => {
    wait(true);
    fail('');
    setConflict(false);
    try {
      const targetVersion =
        preview?.targetVersion ??
        (await api<{ version: number }>('admin/day?day=' + to)).version;
      const data = {
        day: date,
        version,
        target_day: to,
        target_version: targetVersion,
        start: selected.start,
        target_start: start,
        scope,
        reason,
      };
      if (preview) {
        await api('calendar/move', data);
        saved();
      } else {
        const plan = await api<Preview>('calendar/move-preview', data);
        show({ ...plan, targetVersion });
      }
    } catch (e) {
      setConflict(e instanceof ApiError && e.status === 409);
      show(null);
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  };
  return (
    <Sheet
      title="Перенести занятие"
      close={() => {
        if (!busy) close();
      }}
    >
      <fieldset disabled={busy} class="move-fields">
        <legend>
          {subjects[selected.subjectId]?.full} · {local(date)} ·{' '}
          {selected.start}
        </legend>
        {pair && (
          <label>
            Объём переноса
            <select
              value={scope}
              onChange={(e) => {
                const value = e.currentTarget.value as 'lesson' | 'pair';
                choose(value);
                time(value === 'pair' ? bell.start : selected.start);
              }}
            >
              <option value="lesson">Только этот урок</option>
              <option value="pair">Вся пара с переменой</option>
            </select>
          </label>
        )}
        <div>
          <span>Новая дата</span>
          <DatePicker
            label="Новая дата переноса"
            value={to}
            onChange={target}
          />
        </div>
        {scope === 'pair' ? (
          <label>
            Пара на новой дате
            <select value={start} onChange={(e) => time(e.currentTarget.value)}>
              {bells.map((b) => (
                <option key={b.number} value={b.start}>
                  Пара {b.number} · {b.start}–{b.end}
                </option>
              ))}
            </select>
          </label>
        ) : (
          <label>
            Новое начало
            <TimeField
              required
              value={start}
              onInput={(e) => time(e.currentTarget.value)}
            />
          </label>
        )}
        <label>
          Причина, если известна
          <input
            maxLength={300}
            value={reason}
            onInput={(e) => setReason(e.currentTarget.value)}
          />
        </label>
        {preview && (
          <div class="move-preview" role="status">
            <strong>Изменение для всей группы</strong>
            <ul>
              {preview.added.map((s, i) => (
                <li key={s.start}>
                  {subjects[s.subjectId]?.short} · {local(date)}{' '}
                  {preview.removed[i].start} → {local(to)} {s.start}–{s.end}
                </li>
              ))}
            </ul>
            <small>
              Личные отметки останутся на исходной дате. Перенос можно отменить
              в истории.
            </small>
          </div>
        )}
        {error && <p role="alert">{error}</p>}
        {conflict && <button onClick={refresh}>Перечитать расписание</button>}
        <button disabled={to === date || !start} onClick={() => void run()}>
          {preview ? 'Подтвердить перенос для группы' : 'Проверить перенос'}
        </button>
      </fieldset>
    </Sheet>
  );
}
