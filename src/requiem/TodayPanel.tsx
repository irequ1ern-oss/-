import { toMinutes, addDays, type Clock } from '../core/time';
import { lessonDraft } from './LessonHub';
import type { Edit } from './Desk';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { Desk } from './client';
import type { Priority } from './priorities';
import { ChangesSheet } from './Substitutions';

const icons = {
  changes: 'swap',
  exam: 'graduation-cap',
  train: 'clock-countdown',
  task: 'check-square',
} as const;

export function Priorities({
  d,
  items,
  now,
  openLesson,
  changing,
  edit,
  travel,
  tasks,
  select,
}: {
  d: Desk;
  items: Priority[];
  changing: boolean;
  now: Clock;
  openLesson: (start: string) => void;
  edit: Edit;
  travel: () => void;
  tasks: () => void;
  select: (date: string) => void;
}) {
  const [expanded, toggle] = useState(false);
  const [changes, show] = useState(false);
  if (!items.length) {
    if (
      now.date !== d.date ||
      d.today !== d.date ||
      d.events?.length ||
      !d.lessons.length
    )
      return null;
    const active = d.lessons.find(
      (l) =>
        toMinutes(l.start) <= now.minutes && now.minutes < toMinutes(l.end),
    );
    const upcoming = d.lessons.find((l) => toMinutes(l.start) > now.minutes);
    // The timer already names the upcoming class before school and during breaks.
    if (!active && upcoming) return null;
    const next = active ? upcoming : d.tomorrow?.[0];
    if (!next) return null;
    return (
      <section
        class="now-priority"
        aria-label="Следующее занятие"
        inert={changing}
      >
        <div class="now-main">
          <button
            class="now-action"
            onClick={() =>
              active ? openLesson(next.start) : select(addDays(d.date, 1))
            }
          >
            <Icon name="calendar-dots" size={21} />
            <span>
              <small>
                {active ? 'Следом' : 'Завтра'} · {next.start}
              </small>
              <strong>
                {next.title}
                {next.room ? ' · каб. ' + next.room : ''}
              </strong>
            </span>
            <Icon name="caret-right" size={15} />
          </button>
          {active && (
            <button
              class="now-more"
              onClick={() =>
                edit('note', undefined, lessonDraft('note', d, active))
              }
            >
              <Icon name="notepad" size={17} />
              Заметка · {active.title}
            </button>
          )}
        </div>
      </section>
    );
  }
  const due = d.tasks.filter(
    (t) => !t.done && t.due && t.due <= d.today,
  ).length;
  function open(item: Priority) {
    switch (item.kind) {
      case 'changes':
        return show(true);
      case 'exam':
        if (item.key) select(item.key);
        return;
      case 'train':
        return travel();
      case 'task':
        if (item.key) edit('task', item.key);
        return;
    }
  }
  function action(item: Priority) {
    return (
      <button
        key={item.kind}
        class="now-action"
        data-kind={item.kind}
        onClick={() => open(item)}
      >
        <Icon name={icons[item.kind]} size={21} />
        <span>
          <small>{item.label}</small>
          <strong>{item.title}</strong>
        </span>
        <Icon name="caret-right" size={15} />
      </button>
    );
  }
  const many = items.length > 1;
  return (
    <section
      class="now-priority"
      aria-label="Важное на сегодня"
      inert={changing}
    >
      <div class="now-main">
        {action(items[0])}
        {many ? (
          <button
            class="now-more"
            onClick={() => toggle(!expanded)}
            aria-expanded={expanded}
          >
            {expanded ? 'Скрыть' : 'Ещё ' + (items.length - 1)}
            <Icon name="caret-down" size={14} />
          </button>
        ) : (
          !!due && (
            <button class="now-more" onClick={tasks}>
              Все задачи<small>К сдаче · {due}</small>
            </button>
          )
        )}
      </div>
      {many && expanded && (
        <div class="now-extra">
          {items.slice(1).map(action)}
          {!!due && (
            <button class="now-all" onClick={tasks}>
              Все задачи · к сдаче {due}
              <Icon name="arrow-right" size={17} />
            </button>
          )}
        </div>
      )}
      {changes && <ChangesSheet d={d} close={() => show(false)} />}
    </section>
  );
}
