import { useEffect, useState } from 'preact/hooks';
import { ScheduleMove, type Slot } from './ScheduleMove';
import { DatePicker } from '../ui/DatePicker';
import { moscowClock } from '../core/time';
import bells from '../../data/bells.json';
import { api, download, type Desk } from './client';

interface Change {
  at: string;
  author: string;
  reason?: string;
  previous: Slot[] | null;
  move_id?: string;
  operation?: string;
  linked_day?: string;
}
interface Day {
  version: number;
  lessons: Slot[];
  original: Slot[];
}
const expand = (slots: Slot[]) =>
  slots.flatMap((s) => {
    const pair = bells.find((b) => s.start === b.start && s.end === b.end);
    return pair && !s.single
      ? [
          { ...s, end: pair.pause, single: true },
          { ...s, start: pair.resume, single: true },
        ]
      : [{ ...s, single: true }];
  });
export function ScheduleEditor({
  subjects,
  reload,
}: {
  subjects: Desk['subjects'];
  reload: () => Promise<void>;
}) {
  const [date, day] = useState(moscowClock().date),
    [saved, setSaved] = useState<Day | null>(null);
  const [draft, setDraft] = useState<Slot[]>([]),
    [history, log] = useState<Change[]>([]),
    [reason, setReason] = useState('');
  const [moving, setMoving] = useState<Slot | null>(null);
  const [reversing, setReversing] = useState<string | null>(null);
  const [review, confirm] = useState(false),
    [busy, wait] = useState(false),
    [msg, say] = useState(''),
    [revision, refresh] = useState(0);
  useEffect(() => {
    let live = true;
    setSaved(null);
    setMoving(null);
    setReversing(null);
    confirm(false);
    setReason('');
    log([]);
    Promise.all([
      api<Day>('admin/day?day=' + date),
      api<Change[]>('schedule/changes?day=' + date),
    ])
      .then(([data, events]) => {
        if (live) {
          setSaved(data);
          setDraft(expand(data.lessons));
          log(events);
        }
      })
      .catch((e) => {
        if (live) say(e.message);
      });
    return () => {
      live = false;
    };
  }, [date, revision]);
  const modify = (slots: Slot[]) => {
    setDraft(slots);
    confirm(false);
    say('');
  };
  const edit = (index: number, patch: Partial<Slot>) =>
    modify(
      draft.map((slot, i) => (i === index ? { ...slot, ...patch } : slot)),
    );
  const dirty =
    saved && JSON.stringify(draft) !== JSON.stringify(expand(saved.lessons));
  return (
    <section class="rq-card schedule-editor">
      <h2>Расписание группы</h2>
      <DatePicker
        label="Дата изменения расписания"
        value={date}
        onChange={(v) => {
          say('');
          day(v);
        }}
      />
      {saved && (
        <fieldset disabled={busy}>
          <legend>Занятия группы</legend>
          {draft.map((slot, i) => (
            <details key={i}>
              <summary>
                {slot.start}–{slot.end} · {subjects[slot.subjectId]?.short}
              </summary>
              <label>
                Дисциплина
                <select
                  value={slot.subjectId}
                  onChange={(e) =>
                    edit(i, { subjectId: e.currentTarget.value })
                  }
                >
                  {Object.values(subjects).map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.full}
                    </option>
                  ))}
                </select>
              </label>
              <div class="inline">
                <label>
                  Начало
                  <input
                    type="time"
                    value={slot.start}
                    onInput={(e) => edit(i, { start: e.currentTarget.value })}
                  />
                </label>
                <label>
                  Конец
                  <input
                    type="time"
                    value={slot.end}
                    onInput={(e) => edit(i, { end: e.currentTarget.value })}
                  />
                </label>
              </div>
              <label>
                Преподаватель
                <input
                  value={slot.teacher ?? ''}
                  maxLength={120}
                  onInput={(e) => edit(i, { teacher: e.currentTarget.value })}
                />
              </label>
              <label>
                Кабинет
                <input
                  value={slot.room || slot.rooms?.join(' / ') || ''}
                  maxLength={100}
                  onInput={(e) =>
                    edit(i, { room: e.currentTarget.value, rooms: [] })
                  }
                />
              </label>
              {!dirty && (
                <button onClick={() => setMoving(slot)}>
                  Перенести на другую дату
                </button>
              )}
              <button onClick={() => modify(draft.filter((_, n) => n !== i))}>
                Отменить урок
              </button>
              {bells.some(
                (b) => slot.start >= b.start && slot.end <= b.end,
              ) && (
                <button
                  onClick={() => {
                    const pair = bells.find(
                      (b) => slot.start >= b.start && slot.end <= b.end,
                    )!;
                    modify(
                      draft.filter(
                        (s) => s.start < pair.start || s.end > pair.end,
                      ),
                    );
                  }}
                >
                  Отменить пару
                </button>
              )}
            </details>
          ))}
          {!draft.length && <p>На эту дату занятий нет.</p>}
          <button
            onClick={() =>
              modify([
                ...draft,
                {
                  start: '',
                  end: '',
                  subjectId: Object.keys(subjects)[0],
                  single: true,
                },
              ])
            }
          >
            Добавить урок
          </button>
          <button onClick={() => modify(expand(saved.original))}>
            Исходное расписание
          </button>
          {dirty && (
            <>
              <button onClick={() => modify(expand(saved.lessons))}>
                Сбросить черновик
              </button>
              <label>
                Причина изменения
                <input
                  maxLength={300}
                  value={reason}
                  onInput={(e) => {
                    setReason(e.currentTarget.value);
                    confirm(false);
                  }}
                />
              </label>
              {review && (
                <p>
                  Изменение увидит вся группа. На {date} останется уроков ·{' '}
                  {draft.length}.
                </p>
              )}
              <button
                onClick={async () => {
                  const sorted = [...draft].sort((a, b) =>
                    a.start.localeCompare(b.start),
                  );
                  if (
                    sorted.some(
                      (s, i) =>
                        !s.start ||
                        !s.end ||
                        s.end <= s.start ||
                        (i > 0 && s.start < sorted[i - 1].end),
                    )
                  ) {
                    say('Проверь время и пересечения уроков');
                    return;
                  }
                  if (!review) {
                    confirm(true);
                    return;
                  }
                  wait(true);
                  try {
                    await api('calendar', {
                      day: date,
                      version: saved.version,
                      reason,
                      lessons:
                        JSON.stringify(sorted) ===
                        JSON.stringify(expand(saved.original))
                          ? null
                          : sorted,
                    });
                    say('Расписание группы обновлено');
                    refresh((v) => v + 1);
                    await reload();
                  } catch (e) {
                    say((e as Error).message);
                  } finally {
                    wait(false);
                  }
                }}
              >
                {review ? 'Подтвердить для всей группы' : 'Проверить изменения'}
              </button>
            </>
          )}
        </fieldset>
      )}
      {moving && saved && (
        <ScheduleMove
          date={date}
          version={saved.version}
          slots={draft}
          selected={moving}
          subjects={subjects}
          close={() => setMoving(null)}
          refresh={() => {
            setMoving(null);
            refresh((v) => v + 1);
          }}
          saved={() => {
            setMoving(null);
            say('Перенос сохранён на обеих датах');
            refresh((v) => v + 1);
            void reload().catch((e) => say(e.message));
          }}
        />
      )}
      {!!history.length && saved && (
        <details>
          <summary>История изменений</summary>
          {history.map((h, i) => (
            <div key={h.at + i}>
              <p>
                {new Date(h.at).toLocaleString('ru-RU')} · {h.author} {h.reason}
                {h.linked_day &&
                  ' · Связанная дата ' +
                    h.linked_day.split('-').reverse().join('.')}
              </p>
              {h.operation === 'move' && h.move_id && i === 0 && (
                <button
                  disabled={busy}
                  onClick={async () => {
                    if (reversing !== h.move_id) {
                      setReversing(h.move_id!);
                      return;
                    }
                    wait(true);
                    try {
                      await api('calendar/undo-move', { move_id: h.move_id });
                      say('Перенос отменён на обеих датах');
                      refresh((v) => v + 1);
                      await reload();
                    } catch (e) {
                      say((e as Error).message);
                    } finally {
                      wait(false);
                      setReversing(null);
                    }
                  }}
                >
                  {reversing === h.move_id
                    ? 'Подтвердить отмену на обеих датах'
                    : 'Отменить перенос'}
                </button>
              )}
              {!h.operation && (
                <button
                  disabled={busy}
                  onClick={() => modify(expand(h.previous ?? saved.original))}
                >
                  Восстановить предыдущий вариант
                </button>
              )}
            </div>
          ))}
        </details>
      )}
      <button
        disabled={busy}
        onClick={async () => {
          try {
            download(
              'schedule.json',
              JSON.stringify(await api('calendar'), null, 2),
            );
          } catch (e) {
            say((e as Error).message);
          }
        }}
      >
        Скачать изменения
      </button>
      {msg && (
        <p role="status">
          {msg}{' '}
          <button onClick={() => refresh((v) => v + 1)}>Обновить дату</button>
        </p>
      )}
    </section>
  );
}
