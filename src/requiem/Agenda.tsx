import { haptic } from '../ui/haptics';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { toMinutes } from '../core/time';
import { api, type Desk, type Entry } from './client';
import { type Edit } from './Desk';
import { Sheet } from './Sheet';
import { ToolArt } from './ToolArt';

export function Agenda({
  d,
  edit,
  workload,
  openChat,
  assignments,
  reload,
}: {
  d: Desk;
  edit: Edit;
  workload: boolean;
  openChat: (id: number) => void;
  assignments: () => void;
  reload: () => Promise<void>;
}) {
  const tabs = ['Все', 'К сдаче', 'В дороге', 'Готово'] as const;
  const [tab, change] = useState<(typeof tabs)[number]>('Все'),
    [filter, search] = useState('');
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
      if (
        tab === 'Готово'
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
      tab === 'Готово'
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
  async function write(entry: Entry, remove = false) {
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
            data: remove ? null : { ...entry.data, done: !entry.data.done },
          },
        ],
      });
      haptic('medium');
      saved = true;
      ask(undefined);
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
        <button class="nt-primary" onClick={() => edit('task')}>
          <Icon name="plus" size={18} />
          Задача
        </button>
      </div>
      <button class="v7-cross" onClick={assignments}>
        <Icon name="users-three" size={20} />
        Задания группы
        <Icon name="caret-right" size={15} />
      </button>
      {workload && !!estimate && (
        <p>
          К выбранной дате осталось дел на {estimate} мин. Между занятиями
          свободно {gaps} мин.
        </p>
      )}
      <div
        class="nt-tabs nx-segment"
        style={{ '--pick': tabs.indexOf(tab) }}
        role="group"
        aria-label="Список задач"
      >
        {tabs.map((l, i) => (
          <button key={i} aria-pressed={tab === l} onClick={() => change(l)}>
            {l}
          </button>
        ))}
      </div>
      {(tasks.length > 5 || filter) && (
        <input
          type="search"
          aria-label="Поиск задач"
          placeholder="Название или предмет…"
          value={filter}
          onInput={(e) => search(e.currentTarget.value)}
        />
      )}
      {error && !pending && (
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
            const when =
              date === d.today
                ? 'Сегодня'
                : date.split('-').reverse().join('.');
            return (
              <div class="nt-row" key={r.id}>
                <button
                  class="nt-done"
                  disabled={busy || stale || blocked}
                  aria-label={
                    (t.done ? 'Вернуть в работу · ' : 'Завершить · ') + t.title
                  }
                  onClick={() => write(r)}
                >
                  <Icon name={t.done ? 'check-circle' : 'circle'} size={25} />
                </button>
                <button class="nt-main" onClick={() => edit('task', r.id)}>
                  <b>{String(t.title)}</b>
                  <small class={!t.done && date < d.today ? 'nt-late' : ''}>
                    {[
                      !t.done && date < d.today ? 'Просрочено · ' + when : when,
                      d.subjects[String(t.subject)]?.short,
                      blocked
                        ? 'Ждёт предыдущую задачу'
                        : !t.done &&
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
                {/^room-\d+$/.test(r.id) && (
                  <button
                    class="v7-source"
                    onClick={() => openChat(Number(r.id.slice(5)))}
                  >
                    <Icon name="arrow-u-up-left" size={16} />К сообщению
                  </button>
                )}
              </div>
            );
          })}
        </div>
      ) : (
        <div class="nt-empty" role="status">
          <ToolArt id="tasks" />
          <strong>
            {filter
              ? 'Ничего не нашлось'
              : tab === 'Все'
                ? tasks.length
                  ? 'Все дела закрыты'
                  : 'Пока нет задач'
                : tab === 'В дороге'
                  ? 'В дорогу пока нечего взять'
                  : tab === 'К сдаче'
                    ? 'На сегодня всё сдано'
                    : 'Здесь появятся готовые работы'}
          </strong>
          {filter ? (
            <button onClick={() => search('')}>Сбросить поиск</button>
          ) : tab === 'В дороге' ? (
            <p>Отметь «Можно сделать в дороге» в задаче без зависимостей.</p>
          ) : tab === 'Все' ? (
            <button onClick={() => edit('task')}>Добавить задачу</button>
          ) : null}
        </div>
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
          <button disabled={busy} onClick={() => write(pending, true)}>
            Удалить задачу
          </button>
        </Sheet>
      )}
    </div>
  );
}
