import type { Call, Message } from './stream';
import { clean } from './directoryData';
import { TIME_ZONE } from '../core/time';

const calendar = new Intl.DateTimeFormat('ru-RU', {
  timeZone: TIME_ZONE,
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});
export function whenSent(value?: string) {
  return value && Number.isFinite(Date.parse(value))
    ? calendar.format(new Date(value)).replace(' г.', '')
    : '';
}

export function recordDecision(
  items: Message[],
  proposal: string,
  status: Call['status'],
) {
  return items.map((m) =>
    m.tools.some((t) => t.proposal === proposal)
      ? {
          ...m,
          tools: m.tools.map((t) =>
            t.proposal === proposal ? { ...t, status } : t,
          ),
        }
      : m,
  );
}

export const historyTabs = ['Все', 'Действия', 'Расчёты'] as const;
export function searchHistory(
  items: Message[],
  q: string,
  tab: (typeof historyTabs)[number],
) {
  const query = clean(q);
  return items
    .filter((m) => {
      if (tab === 'Действия' && !m.tools.some((a) => a.proposal)) return false;
      if (tab === 'Расчёты' && !m.tools.some((a) => a.card || a.plans?.length))
        return false;
      const content = m.tools.flatMap((c) => {
        const card = c.card;
        const context =
          card?.kind === 'journey'
            ? [
                card.day,
                card.trip?.number,
                ...card.impacts.map((row) => row.title),
              ]
            : card?.kind === 'schedule'
              ? [
                  card.day,
                  ...card.slots.map((s) => s.title),
                  ...card.events.map((e) => e.title),
                ]
              : (card?.rows.map((row) => row.title) ?? []);
        return [
          ...context,
          card && 'title' in card ? card.title : '',
          c.title,
          c.change?.data?.title,
          ...(c.parts ?? []).flatMap((p) => [p.title, p.subject]),
          ...(c.marks ?? []).map((r) => r.title),
        ];
      });
      return (
        !query ||
        clean(
          [m.question, m.answer, whenSent(m.at), ...content].join(' '),
        ).includes(query)
      );
    })
    .reverse();
}

// These are editable follow-ups. Never send a message on selection.
export function suggestions(calls: Call[], personal: boolean) {
  const card = calls.find((c) => c.card)?.card;
  if (!card || calls.some((c) => c.proposal)) return [];
  if (card.kind === 'schedule')
    return card.slots.length
      ? ['А завтра?', 'А если уйду после второй пары?']
      : ['А завтра?', 'Мои задачи'];
  if (card.kind === 'journey')
    return [
      ...(card.pair && card.pair > 1
        ? [
            'А после ' +
              ['', 'первой', 'второй', 'третьей'][card.pair - 1] +
              '?',
          ]
        : []),
      ...(personal && card.alarm ? ['Напомни выйти'] : []),
      'А завтра?',
    ];
  if (card.kind === 'tasks')
    return [
      ...(card.rows.length ? ['Перенеси первую на завтра'] : []),
      ...(card.subject ? ['А оценки?', 'А посещаемость?'] : ['Мои оценки']),
    ];
  if (card.kind === 'grades')
    return card.subject ? ['А задачи?', 'А посещаемость?'] : ['Мои задачи'];
  return card.subject ? ['А оценки?', 'А задачи?'] : ['Мои задачи'];
}
