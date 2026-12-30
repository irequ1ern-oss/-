import { useSwipe } from '../ui/swipe';
import { haptic } from '../ui/haptics';
import { useState, useEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { toMinutes } from '../core/time';
import { api, type Desk, type Entry } from './client';
import { type Edit } from './Desk';
import { Sheet } from './Sheet';
import {
  WorkSummary,
  WorkOverview,
  StepTitle,
  StepOptions,
} from './WorkStatus';
import { type Stage, steps, stageOf, moveTask, deadline } from './progress';
import { ToolArt } from './ToolArt';

const tabs = ['Все', 'К сдаче', 'В дороге', 'Сдано'] as const;
export type TaskFilters = {
  subject: string | null;
  step: Stage | null;
  tab: (typeof tabs)[number];
  filter: string;
};
export function Agenda({
  filters,
  openLesson,
  d,
  edit,
  workload,
  openChat,
  assignments,
  reload,
}: {
  d: Desk;
  filters: { current: TaskFilters | null };
  openLesson: (day: string, start: string, subject: string) => void;
  edit: Edit;
  workload: boolean;
  openChat: (id: number) => void;
  assignments: () => void;
  reload: () => Promise<void>;
}) {
  const [tab, change] = useState<(typeof tabs)[number]>(
      filters.current?.tab ?? 'Все',
    ),
    [filter, search] = useState(filters.current?.filter ?? '');
  const swipe = useSwipe();
  const [overview, showOverview] = useState(false);
  const [subject, setSubject] = useState<string | null>(
    filters.current?.subject ?? null,
  );
  const [step, setStep] = useState<Stage | null>(filters.current?.step ?? null);
  useEffect(() => {
    filters.current = { subject, step, tab, filter };
  }, [subject, step, tab, filter, filters]);
  const [changing, changeStatus] = useState<Entry>();
  function pick(subject: string | null, stage: Stage | null) {
    setSubject(subject);
    setStep(stage);
    search('');
    const closed =
      subject !== null &&
      !tasks.some((r) => (r.data.subject || '') === subject && !r.data.done);
    change(stage === 'submitted' || closed ? 'Сдано' : 'Все');
    showOverview(false);
  }
  const [pending, ask] = useState<Entry>(),
    [busy, lock] = useState(false),
    [error, fail] = useState(''),
    [stale, warn] = useState(false);
  const tasks = d.records.filter((e) => e.kind === 'task');
  const open = new Map(
    d.tasks.map((t, i) => [t._id, { i, blocked: t.blocked }]),
  );
  const shown = tasks
    .filter(({ id, data: t }) => {
      if (subject !== null && (t.subject || '') !== subject) return false;
      if (step && stageOf(t) !== step) return false;
      if (
        tab === 'Сдано'
          ? !t.done
          : t.done ||
            (tab === 'К сдаче' && String(t.due) > d.today) ||
            (tab === 'В дороге' && (!t.portable || open.get(id)?.blocked))
      )
        return false;
      return [t.title, d.subjects[String(t.subject)]?.short]
        .join(' ')
        .toLowerCase()
        .includes(filter.trim().toLowerCase());
    })
    .sort((a, b) =>
      tab === 'Сдано'
        ? b.updated.localeCompare(a.updated)
        : (open.get(a.id)?.i ?? 0) - (open.get(b.id)?.i ?? 0),
    );
  const due = d.tasks.filter((t) => t.due <= d.date);
  const estimate = due.reduce(
    (sum, t) => sum + Math.max(0, Number(t.minutes) - Number(t.spent)),
    0,
  );
  const gaps = d.lessons
    .slice(1)
    .reduce(
      (sum, l, i) =>
        sum + Math.max(0, toMinutes(l.start) - toMinutes(d.lessons[i].end)),
      0,
    );
  async function refresh() {
    await reload();
    warn(false);
    fail('');
  }
  async function write(entry: Entry, stage: Stage | null) {
    if (busy || stale) return;
    lock(true);
    fail('');
    let saved = false;
    try {
      await api('changes', {
        username: d.username,
        changes: [
          {
            kind: 'task',
            id: entry.id,
            version: entry.version,
            data: stage ? moveTask(entry.data, stage) : null,
          },
        ],
      });
      haptic('medium');
      saved = true;
      ask(undefined);
      changeStatus(undefined);
      await refresh();
    } catch (e) {
      warn(saved);
      fail(
        saved ? 'Изменения сохранены. Обнови список.' : (e as Error).message,
      );
    } finally {
      lock(false);
    }
  }
  return (
    <div class="nt-panel nx-agenda">
      <div class="nt-summary">
        <ToolArt id="tasks" prefix="head" />
        <div>
          <small>В работе</small>
          <strong>{d.tasks.length}</strong>
        </div>
        <div>
          <small>К сдаче</small>
          <strong>{d.tasks.filter((t) => t.due <= d.today).length}</strong>
        </div>
        <WorkSummary tasks={tasks} open={() => showOverview(true)} />
      </div>
      <div class="pw-tools">
        <button
          class="nt-primary"
          onClick={() => edit('task', undefined, { subject: subject ?? '' })}
        >
          <Icon name="plus" size={18} />
          Задача
        </button>
        <button class="v7-cross" onClick={assignments}>
          <Icon name="users-three" size={20} />
          Задания группы
          <Icon name="caret-right" size={15} />
        </button>
      </div>
      {workload && !!estimate && (
        <p>
          К выбранной дате осталось дел на {estimate} мин. Между занятиями
          свободно {gaps} мин.
        </p>
      )}
      <div
        class="nt-tabs nx-segment" {...swipe}
        style={{ '--pick': tabs.indexOf(tab) }}
        role="group"
        aria-label="Список задач"
      >
        {tabs.map((l, i) => (
          <button
            key={i}
            aria-pressed={tab === l}
            onClick={() => {
              change(l);
              setStep(null);
            }}
          >
            {l}
          </button>
        ))}
      </div>
      {(subject !== null || step) && (
        <button class="pw-applied" onClick={() => pick(null, null)}>
          {step
            ? steps[step]
            : d.subjects[subject ?? '']?.short || 'Без предмета'}
          <Icon name="x" size={16} />
        </button>
      )}
      {(tasks.length > 5 || filter) && (
        <input
          type="search"
          aria-label="Поиск задач"
          placeholder="Название или предмет…"
          value={filter}
          onInput={(e) => search(e.currentTarget.value)}
        />
      )}
      {error && !pending && !changing && (
        <p role="alert">
          {error}{' '}
          {stale && (
            <button onClick={() => refresh().catch(() => fail(error))}>
              Обновить
            </button>
          )}
        </p>
      )}
      {shown.length ? (
        <div class="nt-list" key={tab}>
          {shown.map((r) => {
            const t = r.data,
              blocked = open.get(r.id)?.blocked;
            const date = String(t.due);
            const when = t.done ? '' : deadline(date, d.today);
            return (
              <div class="nt-row pw-row" key={r.id}>
                <button
                  class="pw-status"
                  disabled={busy || stale}
                  aria-label={'Статус · ' + t.title + ' · ' + steps[stageOf(t)]}
                  onClick={() => {
                    fail('');
                    changeStatus(r);
                  }}
                >
                  <StepTitle row={r} />
                  <Icon name="caret-down" size={13} />
                </button>
                <button class="nt-main" onClick={() => edit('task', r.id)}>
                  <b>{String(t.title)}</b>
                  <small class={!t.done && date < d.today ? 'nt-late' : ''}>
                    {[
                      when,
                      d.subjects[String(t.subject)]?.short,
                      blocked
                        ? 'Ждёт предыдущую задачу'
                        : !t.done &&
                          stageOf(t) !== 'ready' &&
                          Math.max(0, Number(t.minutes) - Number(t.spent)) +
                            ' мин',
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </small>
                </button>
                <button
                  disabled={busy || stale}
                  aria-label={'Удалить · ' + t.title}
                  onClick={() => {
                    fail('');
                    ask(r);
                  }}
                >
                  <Icon name="trash" size={17} />
                </button>
                {(!!t.lesson || /^room-\d+$/.test(r.id)) && (
                  <div class="pw-sources">
                    {!!t.lesson && (
                      <button
                        onClick={() =>
                          openLesson(
                            String(t.lesson).slice(0, 10),
                            String(t.lesson).slice(11),
                            String(t.subject),
                          )
                        }
                      >
                        <Icon name="calendar" size={16} />К уроку
                      </button>
                    )}
                    {/^room-\d+$/.test(r.id) && (
                      <button onClick={() => openChat(Number(r.id.slice(5)))}>
                        <Icon name="arrow-u-up-left" size={16} />К сообщению
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div class="nt-empty" role="status">
          <ToolArt id="tasks" />
          <strong>
            {filter || step || subject !== null
              ? 'Нет работ по фильтру'
              : tab === 'Все'
                ? tasks.length
                  ? 'Все дела закрыты'
                  : 'Пока нет задач'
                : tab === 'В дороге'
                  ? 'В дорогу пока нечего взять'
                  : tab === 'К сдаче'
                    ? 'На сегодня всё сдано'
                    : 'Здесь появятся сданные работы'}
          </strong>
          {filter || step || subject !== null ? (
            <button onClick={() => pick(null, null)}>Сбросить фильтры</button>
          ) : tab === 'В дороге' ? (
            <p>Отметь «Можно сделать в дороге» в задаче без зависимостей.</p>
          ) : tab === 'Все' ? (
            <button
              onClick={() =>
                edit('task', undefined, { subject: subject ?? '' })
              }
            >
              Добавить задачу
            </button>
          ) : null}
        </div>
      )}
      {overview && (
        <WorkOverview
          tasks={tasks}
          d={d}
          pick={pick}
          close={() => showOverview(false)}
        />
      )}
      {changing && (
        <Sheet
          title="Статус работы"
          back
          close={() => {
            changeStatus(undefined);
            fail('');
          }}
        >
          <div class="pw-change">
            <b>{String(changing.data.title)}</b>
            <StepOptions
              value={stageOf(changing.data)}
              disabled={open.get(changing.id)?.blocked}
              busy={busy}
              choose={(s) =>
                s === stageOf(changing.data)
                  ? changeStatus(undefined)
                  : void write(changing, s)
              }
            />
            {open.get(changing.id)?.blocked ? (
              <p>Перед сдачей заверши предыдущую задачу.</p>
            ) : (
              <p>Готовая работа остаётся в списке до сдачи.</p>
            )}
            {error && <p role="alert">{error}</p>}
          </div>
        </Sheet>
      )}
      {pending && (
        <Sheet
          title="Удалить задачу?"
          close={() => {
            ask(undefined);
            fail('');
          }}
        >
          <p>«{String(pending.data.title)}» и все её вложения будут удалены.</p>
          {error && <p role="alert">{error}</p>}
          <button disabled={busy} onClick={() => write(pending, null)}>
            Удалить задачу
          </button>
        </Sheet>
      )}
    </div>
  );
}
