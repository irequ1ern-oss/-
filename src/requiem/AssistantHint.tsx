import { belowGoal } from './attendanceProjection';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { toMinutes, type Clock } from '../core/time';
import { hm, type Desk } from './client';
import { departures } from './HomeJourney';
import { useClock } from './useClock';
import type { OpenView } from './AssistantCards';

export function hintFor(d: Desk, clock: Clock) {
  if (
    d.date !== clock.date ||
    d.today !== clock.date ||
    d.records.find((r) => r.kind === 'workshop')?.data.daily_hints === false
  )
    return null;
  const { practice, exam, toSite, toCollege, home } = departures(d, clock);
  for (const [label, minute] of [
    [
      practice ? 'На практику' : exam ? 'На экзамен' : 'На занятия',
      toSite ?? toCollege,
    ],
    ['Домой', home],
  ] as const) {
    if (minute == null || minute < clock.minutes || minute > clock.minutes + 30)
      continue;
    return {
      key: label + minute,
      icon: 'clock',
      target: practice && !practice.rail ? 'desk' : 'transit',
      title: label + ' · ' + hm(minute),
      detail:
        minute === clock.minutes
          ? 'Пора выходить'
          : 'До выхода ' + (minute - clock.minutes) + ' мин',
    } as const;
  }
  const change = d.substitutions?.changes.find(
    (c) => toMinutes(c.end) > clock.minutes,
  );
  if (change)
    return {
      key: 'change' + change.start + d.calendar_revision,
      icon: 'swap',
      target: 'oracle',
      title: (change.subject ? 'Замена' : 'Отмена') + ' · ' + change.start,
      detail: change.subject
        ? d.subjects[change.subject]?.short || 'Новый предмет'
        : 'Урок отменён',
    } as const;
  const due = d.tasks.find((t) => !t.blocked && t.due <= clock.date);
  if (due)
    return {
      key: 'task' + due._id,
      icon: 'check-square',
      target: 'tasks',
      title: due.due === clock.date ? 'Сдать сегодня' : 'Срок прошёл',
      detail: due.title,
    } as const;
  for (const l of d.lessons) {
    if (toMinutes(l.end) <= clock.minutes) continue;
    const s = d.stats.find((stat) => stat.subject === l.subject);
    if (s && belowGoal(s))
      return {
        key: 'risk' + l.subject,
        icon: 'trend-up',
        target: 'stats',
        title: l.title + ' · ' + s.percent + '%',
        detail: 'Ниже цели ' + s.target + '%',
      } as const;
  }
  return null;
}
export function AssistantHint({ d, visit }: { d: Desk; visit: OpenView }) {
  const hint = hintFor(d, useClock());
  const [closed, dismiss] = useState<string[]>([]);
  if (!hint || closed.includes(hint.key)) return null;
  return (
    <div class="nc-hint">
      <button onClick={() => visit(hint.target)}>
        <Icon name={hint.icon} size={19} />
        <span>
          <b>{hint.title}</b>
          <small>{hint.detail}</small>
        </span>
        <Icon name="caret-right" size={15} />
      </button>
      <button
        aria-label="Скрыть подсказку"
        onClick={() => dismiss([...closed, hint.key])}
      >
        <Icon name="x" size={15} />
      </button>
    </div>
  );
}
