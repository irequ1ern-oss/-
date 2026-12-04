import { useState } from 'preact/hooks';
import { moscowClock, toMinutes } from '../core/time';
import { DatePicker } from '../ui/DatePicker';
import { type Entry, type Fields, type Lesson } from './client';

interface Props {
  lesson: Lesson;
  mark?: Entry;
  makeup?: Entry;
  partial: (minutes: number) => void;
  saveMakeup: (data: Fields | null) => Promise<void>;
}
export function AttendanceFacts({
  lesson,
  mark,
  makeup,
  partial,
  saveMakeup,
}: Props) {
  const today = moscowClock();
  const limit = Math.min(
    toMinutes(lesson.end) - toMinutes(lesson.start) - 1,
    lesson.date === today.date ? today.minutes - toMinutes(lesson.start) : 1440,
  );
  const [minutes, setMinutes] = useState(
    String(mark?.data.minutes_present ?? ''),
  );
  const [when, setDate] = useState(String(makeup?.data.date ?? today.date));
  const [spent, setSpent] = useState(String(makeup?.data.minutes ?? ''));
  const [busy, setBusy] = useState(false);
  const [error, fail] = useState('');
  async function save(data: Fields | null) {
    if (busy) return;
    setBusy(true);
    try {
      await saveMakeup(data);
    } catch (e) {
      fail((e as Error).message);
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      {limit > 0 && (
        <details class="attendance-fact">
          <summary>Был часть урока</summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              partial(Number(minutes));
            }}
          >
            <label>
              Минут на уроке
              <input
                type="number"
                inputMode="numeric"
                required
                min={1}
                max={limit}
                value={minutes}
                onInput={(e) => setMinutes(e.currentTarget.value)}
              />
            </label>
            <button>Сохранить минуты</button>
          </form>
        </details>
      )}
      {(makeup ||
        ['partial', 'absent', 'excused'].includes(
          String(mark?.data.status),
        )) && (
        <details class="attendance-fact">
          <summary>
            {makeup ? 'Изменить отработку' : 'Записать отработку'}
          </summary>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void save({
                lesson_date: lesson.date,
                start: lesson.start,
                subject: lesson.subject,
                date: when,
                minutes: spent === '' ? null : Number(spent),
              });
            }}
          >
            <span>Дата отработки</span>
            <DatePicker
              label="Дата отработки"
              value={when}
              onChange={setDate}
            />
            <label>
              Затрачено минут, если известно
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={1440}
                value={spent}
                onInput={(e) => setSpent(e.currentTarget.value)}
              />
            </label>
            <button disabled={busy}>Сохранить отработку</button>
            {makeup && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void save(null)}
              >
                Снять отметку об отработке
              </button>
            )}
            {error && <p role="alert">{error}</p>}
          </form>
        </details>
      )}
    </>
  );
}
