import { Journey, Grades, StudyParts } from './Dialogue';
import { haptic } from '../ui/haptics';
import { useEffect, useRef, useState } from 'preact/hooks';
import { memo } from 'preact/compat';
import { Icon } from '../ui/Icon';
import { api, ApiError, hm, words } from './client';
import { pairOf } from './lessonClock';
import type { AssistantCard, Call, Decision, Slot } from './stream';

const dateFormat = new Intl.DateTimeFormat('ru-RU', {
  day: 'numeric',
  month: 'long',
  timeZone: 'UTC',
});
function dateLabel(day: string) {
  const d = new Date(day);
  return Number.isNaN(d.getTime()) ? day : dateFormat.format(d);
}

export function paired(slots: Slot[]) {
  const blocks: Slot[] = [];
  for (const slot of slots) {
    const previous = blocks.at(-1),
      bell = pairOf(slot);
    if (
      previous &&
      bell &&
      previous.start === bell.start &&
      previous.end === bell.pause &&
      slot.start === bell.resume &&
      previous.title === slot.title &&
      previous.room === slot.room
    )
      previous.end = slot.end;
    else blocks.push({ ...slot });
  }
  return blocks;
}

// Only render text nodes and a small set of native elements. No HTML or URLs from the model.
function inline(text: string) {
  return text.split(/(\*\*[^*\n]+\*\*|\x60[^\x60\n]+\x60)/g).map((token, i) => {
    if (i % 2 === 0) return token;
    return token.startsWith('**') ? (
      <strong key={i}>{token.slice(2, -2)}</strong>
    ) : (
      <code key={i}>{token.slice(1, -1)}</code>
    );
  });
}
export const Answer = memo(function Answer({ text }: { text: string }) {
  const nodes = [];
  let code: string[] | null = null;
  for (const [i, line] of text.replace(/\r\n/g, '\n').split('\n').entries()) {
    if (line.startsWith('\x60\x60\x60')) {
      if (code) {
        nodes.push(<pre key={i}>{code.join('\n')}</pre>);
        code = null;
      } else code = [];
      continue;
    }
    if (code) {
      code.push(line);
      continue;
    }
    const bullet = line.match(/^\s*(?:[-*•]|(\d{1,3}[.)]))\s+(.+)/);
    if (bullet)
      nodes.push(
        <div class="nc-bullet" key={i}>
          <span>{bullet[1] ?? '•'}</span>
          <div>{inline(bullet[2])}</div>
        </div>,
      );
    else if (/^#{1,4} /.test(line))
      nodes.push(<h3 key={i}>{inline(line.replace(/^#+ /, ''))}</h3>);
    else
      nodes.push(
        <div key={i}>{line ? inline(line) : <div class="nc-break" />}</div>,
      );
  }
  if (code) nodes.push(<pre>{code.join('\n')}</pre>);
  return <div class="nc-answer">{nodes}</div>;
});

export type OpenView = (
  tab:
    | 'tasks'
    | 'calendar'
    | 'stats'
    | 'desk'
    | 'transit'
    | 'oracle'
    | 'records/grades',
  day?: string,
) => void;

function Result({ card, visit }: { card: AssistantCard; visit: OpenView }) {
  if (card.kind === 'journey') return <Journey card={card} visit={visit} />;
  if (card.kind === 'grades') return <Grades card={card} visit={visit} />;
  if (card.kind === 'schedule')
    return (
      <section class="nc-card">
        <div class="nc-eyebrow">
          <Icon name="calendar-dots" size={18} />
          {dateLabel(card.day)}
        </div>
        {paired(card.slots).map((s) => (
          <div key={s.start} class="nc-slot">
            <time>
              {s.start}
              <small>–{s.end}</small>
            </time>
            <span>{s.title}</span>
            <small>{/^\d+$/.test(s.room) ? 'каб. ' + s.room : s.room}</small>
          </div>
        ))}
        {card.events.map((e) => (
          <div class="nc-event">
            <b>{e.title}</b>
            <small>
              {[e.when || e.start, e.room].filter(Boolean).join(' · ')}
            </small>
            {e.note && <small>{e.note}</small>}
          </div>
        ))}
        {!card.slots.length && !card.events.length && (
          <div class="nc-event">
            {card.status === 'по расписанию' ? 'Нет занятий' : card.status}
          </div>
        )}
        {!!card.changed.length && (
          <small>Замены на уроках № {card.changed.join(', ')}</small>
        )}
        {!!card.cancelled.length && (
          <small>Отменены уроки № {card.cancelled.join(', ')}</small>
        )}
        {card.reminder && <small>{card.reminder}</small>}
        <button class="nc-visit" onClick={() => visit('desk', card.day)}>
          Открыть день
          <Icon name="arrow-right" size={17} />
        </button>
      </section>
    );
  if (card.kind === 'tasks')
    return (
      <section class="nc-card">
        <div class="nc-eyebrow">
          <Icon name="check-square" size={18} />
          {card.debts ? 'Долги' : 'Задачи'}
          {card.title ? ' · ' + card.title : ''} · {card.count}
        </div>
        {card.rows.map((row, i) => (
          <div class="nc-task" key={i}>
            <span>{i + 1}</span>
            <div>
              {row.title}
              <small>
                {[
                  dateLabel(row.due),
                  row.minutes && row.minutes + ' мин',
                  row.blocked && 'Есть зависимости',
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </small>
            </div>
          </div>
        ))}
        <button class="nc-visit" onClick={() => visit('tasks')}>
          Все задачи
          <Icon name="arrow-right" size={17} />
        </button>
      </section>
    );
  if (!card.rows.length) return null;
  return (
    <section class="nc-card">
      <div class="nc-eyebrow">
        <Icon name="trend-up" size={18} />
        Посещаемость
      </div>
      {card.rows.map((row, i) => (
        <div
          key={i}
          class="nc-stat"
          data-tone={
            row.percent >= row.target ? 'ok' : row.percent < 50 ? 'low' : 'mid'
          }
        >
          <div>
            {row.title}
            <b>{row.percent.toLocaleString('ru-RU')}%</b>
          </div>
          <div class="nc-bar" aria-hidden="true">
            <i style={{ width: row.percent + '%' }} />
            <span style={{ left: row.target + '%' }} />
          </div>
          <small>
            Цель {row.target}% · Пропущено {row.missed}{' '}
            {row.unit === 'мин' ? 'мин' : 'ур.'}
          </small>
        </div>
      ))}
      <button class="nc-visit" onClick={() => visit('stats')}>
        К аналитике
        <Icon name="arrow-right" size={17} />
      </button>
    </section>
  );
}

const labels: Record<string, string> = {
  mark_attendance: 'Журнал',
  study_batch: 'Изменения',
  record_grade: 'Оценка',
  ride_alarm: 'Напоминание о выходе',
  create_task: 'Новая задача',
  create_reminder: 'Напоминание',
  complete_task: 'Завершить задачу',
  update_task: 'Изменить задачу',
  save_memory: 'Личная память',
  delete_memory: 'Удалить из памяти',
  update_strategy: 'Сменить стратегию',
  save_observation: 'Наблюдение',
};
function Proposal({
  call,
  reload,
  visit,
  memory,
  decided,
}: {
  call: Call;
  reload: () => Promise<void>;
  visit: OpenView;
  memory: () => void;
  decided: (proposal: string, status: Decision) => void;
}) {
  const [state, set] = useState<Decision>(
    call.status ?? 'awaiting_confirmation',
  );
  const [working, busy] = useState(false),
    lock = useRef(false);
  const [error, fail] = useState('');
  useEffect(() => {
    if (call.status) set(call.status);
  }, [call.status]);
  const pending = state === 'awaiting_confirmation';
  useEffect(() => {
    if (!pending || !call.expires) return;
    const remaining = call.expires * 1000 - Date.now();
    const timer = window.setTimeout(
      () => {
        set('expired');
        decided(call.proposal!, 'expired');
      },
      Math.max(0, Math.min(remaining, 3600000)),
    );
    return () => clearTimeout(timer);
  }, [pending, call.expires]);
  async function resolve(accept: boolean) {
    if (lock.current || !pending) return;
    lock.current = true;
    busy(true);
    fail('');
    try {
      await api(accept ? 'ai/apply' : 'ai/decline', { id: call.proposal });
      haptic(accept ? 'medium' : 'light');
      set(accept ? 'applied' : 'declined');
      decided(call.proposal!, accept ? 'applied' : 'declined');
      if (accept)
        await reload().catch(() =>
          fail('Изменение сохранено. Обнови экран для сверки.'),
        );
    } catch (e) {
      if (
        e instanceof ApiError &&
        e.status === 409 &&
        e.message.includes('закрыто')
      ) {
        set('expired');
        decided(call.proposal!, 'expired');
      }
      fail((e as Error).message);
    } finally {
      lock.current = false;
      busy(false);
    }
  }
  const grade =
    call.change?.kind === 'grade' ||
    !!call.parts?.some((p) => p.kind === 'grade');
  const alarm = call.change?.kind === 'ride_alarm';
  const task =
      !!call.parts?.some((p) => p.kind === 'task') ||
      call.change?.kind === 'task',
    mem = call.change?.kind === 'memory';
  const data = call.change?.data;
  const target = call.marks?.[0]?.date;
  const summary =
    call.title || data?.text || data?.title || data?.strategy || data?.note;
  return (
    <section class="nc-card nc-proposal" data-state={state}>
      <div class="nc-eyebrow">
        <Icon
          name={
            mem
              ? 'book-bookmark'
              : task
                ? 'check-square'
                : call.marks
                  ? 'calendar-dots'
                  : 'note'
          }
          size={18}
        />
        {labels[call.name] ?? 'Изменение'}
        {call.count && ' · ' + call.count}
        {target && ' · ' + dateLabel(target)}
      </div>
      {call.marks?.map((m) => (
        <div key={m.start} class="nc-mark">
          <div>
            {m.title}
            <small>
              {m.start}–{m.end}
            </small>
          </div>
          <span>
            {m.before ? words[m.before] : 'Нет отметки'}{' '}
            <Icon name="arrow-right" size={14} /> <b>{words[m.status]}</b>
          </span>
        </div>
      ))}
      {call.parts && <StudyParts call={call} />}
      {summary && (
        <div class="nc-proposal-body">
          {String(summary)}
          {data?.grade && (
            <small>
              {call.subject} · {String(data.grade)} ·{' '}
              {dateLabel(String(data.date))}
            </small>
          )}
          {alarm && (
            <small>
              Выход · {dateLabel(String(data?.date))} в {call.leave}
            </small>
          )}
          {data?.due && (
            <small>
              Срок · {call.beforeDue && dateLabel(call.beforeDue) + ' → '}
              {dateLabel(String(data.due))}
            </small>
          )}
          {data?.teacher && (
            <small>
              {String(data.teacher)} · {String(data.subject)}
            </small>
          )}
        </div>
      )}
      {pending ? (
        <div class="nc-decide">
          <button disabled={working} onClick={() => resolve(false)}>
            Отклонить
          </button>
          <button
            class="nc-accept"
            disabled={working}
            onClick={() => resolve(true)}
          >
            {working
              ? 'Подожди…'
              : (call.count ?? 0) > 1
                ? 'Подтвердить всё'
                : 'Подтвердить'}
          </button>
        </div>
      ) : (
        <div class="nc-settled" role="status">
          <span>
            {state === 'applied' && <Icon name="check-circle" size={18} />}
            {state === 'applied'
              ? 'Применено'
              : state === 'declined'
                ? 'Отклонено'
                : state === 'replaced'
                  ? 'Заменено новым предложением'
                  : 'Срок истёк'}
          </span>
          {state === 'applied' && (
            <div class="dg-links">
              {mem && <button onClick={memory}>К памяти</button>}
              {target && (
                <button onClick={() => visit('calendar', target)}>
                  В журнал
                </button>
              )}
              {grade && (
                <button onClick={() => visit('records/grades')}>
                  К оценкам
                </button>
              )}
              {task && (
                <button onClick={() => visit('tasks')}>К задачам</button>
              )}
              {alarm && (
                <button onClick={() => visit('transit', String(data?.date))}>
                  К рейсам
                </button>
              )}
            </div>
          )}
        </div>
      )}
      {error && <small role="alert">{error}</small>}
    </section>
  );
}

export function Results({
  calls,
  visit,
  memory,
  reload,
  decided,
}: {
  calls: Call[];
  visit: OpenView;
  memory: () => void;
  decided: (proposal: string, status: Decision) => void;
  reload: () => Promise<void>;
}) {
  return (
    <>
      {calls.map((call, i) => {
        if (call.proposal)
          return (
            <Proposal
              key={call.proposal}
              call={call}
              visit={visit}
              memory={memory}
              decided={decided}
              reload={reload}
            />
          );
        if (call.card) return <Result key={i} card={call.card} visit={visit} />;
        if (!call.plans?.length) return null;
        return (
          <details key={i} class="nc-card">
            <summary>Варианты дня</summary>
            {call.plans.map((plan, index) => (
              <div key={index} class="nc-event">
                <b>
                  {plan.blocked.length
                    ? 'Есть ограничения'
                    : 'Вариант ' + (index + 1)}
                </b>
                <small>
                  Пропуск {plan.minutes} мин · Конец {hm(plan.end)}
                  {plan.net !== null ? ' · Экономия ' + plan.net + ' мин' : ''}
                </small>
                {[...plan.blocked, ...plan.unknown, ...plan.reasons]
                  .slice(0, 4)
                  .map((r) => (
                    <small>{r}</small>
                  ))}
              </div>
            ))}
          </details>
        );
      })}
    </>
  );
}
