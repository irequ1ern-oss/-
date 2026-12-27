import type { ComponentChildren } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { addDays, toMinutes } from '../core/time';
import { api, hm, localStamp, type Desk } from './client';
import { commute } from './Commute';
import { nextConnection, duration, inboundLeave } from './HomeJourney';
import { type Edit } from './Desk';
import { RulePreview, type Runner } from './Tools';
import { ToolArt } from './ToolArt';
import { useClock } from './useClock';

type Notice = { id: number; title: string; at: string };
export function Inbox({
  d,
  edit,
  run,
  journal,
  travel,
  children,
}: {
  d: Desk;
  edit: Edit;
  run: Runner;
  journal: (when: string) => void;
  travel: () => void;
  children: ComponentChildren;
}) {
  const [list, set] = useState<Notice[]>(),
    [failed, fail] = useState(false),
    [tryAgain, retry] = useState(0);
  const [tab, choose] = useState(() =>
    location.hash === '#oracle/received'
      ? 1
      : history.state?.nyxFrom === 'workshop'
        ? 2
        : 0,
  );
  const clock = useClock();
  useEffect(() => {
    const c = new AbortController();
    let pending = false;
    const load = async () => {
      if (document.hidden || pending) return;
      pending = true;
      try {
        const items = await api<Notice[]>(
          'oracle/notices',
          undefined,
          c.signal,
        );
        if (!c.signal.aborted) {
          set(items);
          fail(false);
        }
      } catch {
        if (!c.signal.aborted) fail(true);
      } finally {
        pending = false;
      }
    };
    void load();
    const timer = setInterval(load, 30000);
    document.addEventListener('visibilitychange', load);
    return () => {
      c.abort();
      clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [tryAgain, d.username]);
  const cards: {
    icon: 'check-square' | 'clock' | 'calendar-dots' | 'swap';
    title: string;
    detail: string;
    open: () => void;
  }[] = [];
  const selected = d.date.split('-').reverse().join('.');
  for (const c of d.substitutions?.changes ?? []) {
    const was = c.previous && d.subjects[c.previous]?.short;
    const next = c.subject && d.subjects[c.subject]?.short;
    cards.push({
      icon: 'swap',
      title: next ? 'Замена · ' + next : 'Отмена занятия',
      detail: [selected, c.start, was].filter(Boolean).join(' · '),
      open: () => journal(d.date),
    });
  }
  if (d.substitutions?.reminder)
    cards.push({
      icon: 'calendar-dots',
      title: d.substitutions.reminder,
      detail: selected,
      open: () => journal(d.date),
    });
  for (const day of d.changed_days ?? [])
    if (day !== d.date)
      cards.push({
        icon: 'swap',
        title: 'Изменения в расписании',
        detail: day.split('-').reverse().join('.'),
        open: () => journal(day),
      });
  for (const e of d.events ?? [])
    cards.push({
      icon: 'calendar-dots',
      title: e.title,
      detail: [selected, e.when || e.start, e.room].filter(Boolean).join(' · '),
      open: () => journal(d.date),
    });
  const route = commute(d);
  const last = d.lessons.at(-1),
    first = d.lessons[0];
  const practice = d.semester?.status === 'practice' ? d.semester.plan : null;
  const outbound = last ? toMinutes(last.end) : null;
  const train =
    route.scheduled && outbound != null
      ? nextConnection(
          d,
          Math.max(outbound, d.date === clock.date ? clock.minutes : 0),
        )
      : null;
  const toCollege = !first
    ? null
    : route.scheduled
      ? inboundLeave(d, toMinutes(first.start))
      : typeof route.inbound === 'number'
        ? toMinutes(first.start) - route.inbound
        : null;
  const toSite =
    practice?.start && practice.to_site != null
      ? toMinutes(practice.start) - practice.to_site
      : null;
  const home = practice?.end
    ? toMinutes(practice.end)
    : route.scheduled
      ? train?.leave
      : typeof route.outbound === 'number'
        ? outbound
        : null;
  const next = d.semester?.upcoming?.find((date) => date > d.date);
  if (next && d.semester?.status === 'break') {
    const plan = d.semester.plan;
    cards.push({
      icon: 'calendar-dots',
      title: plan.title || 'Практика',
      detail: [
        next.split('-').reverse().join('.'),
        plan.start && 'Начало в ' + plan.start,
      ]
        .filter(Boolean)
        .join(' · '),
      open: () => journal(next),
    });
  }
  for (const [title, at] of [
    [practice ? 'На практику' : 'На занятия', toSite ?? toCollege],
    ['Домой', home],
  ] as const) {
    if (at == null) continue;
    const ahead = at - clock.minutes;
    const note =
      d.date === clock.date
        ? ahead === 0
          ? 'Пора выходить'
          : ahead > 0
            ? 'До выхода ' + duration(ahead)
            : 'По плану'
        : selected;
    cards.push({
      icon: 'clock',
      title: title + ' · выход в ' + hm(at),
      detail: note,
      open: practice ? () => journal(d.date) : travel,
    });
  }
  for (const t of d.tasks)
    if (t.due <= addDays(d.date, 1)) {
      const label =
        t.due < d.today ? 'Просрочено' : t.due === d.today ? 'Сегодня' : 'Срок';
      cards.push({
        icon: 'check-square',
        title: t.title,
        detail: label + ' · ' + t.due.split('-').reverse().join('.'),
        open: () => edit('task', t._id),
      });
    }
  return (
    <div class="nt-panel">
      <div class="nt-tabs" role="group" aria-label="Центр уведомлений">
        {['События', 'Получено', 'Правила'].map((l, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => choose(i)}>
            {l}
            {i === 1 && list?.length ? ' · ' + list.length : ''}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <p class="nt-hint">Расписание и сроки · {selected}</p>
          {cards.length ? (
            <div class="nt-list">
              {cards.map((v, i) => (
                <button key={i} class="nt-row" onClick={v.open}>
                  <Icon name={v.icon} size={22} />
                  <span class="nt-main">
                    <b>{v.title}</b>
                    <small>{v.detail}</small>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              ))}
            </div>
          ) : (
            <div class="nt-empty">
              <ToolArt id="oracle" />
              <strong>На эту дату всё спокойно</strong>
              <p>Здесь появятся замены, сроки работ и время выхода.</p>
              <button onClick={() => choose(2)}>Настроить напоминания</button>
            </div>
          )}
        </>
      )}
      {tab === 1 && (
        <>
          {failed ? (
            <p role="alert">
              Не удалось обновить сообщения.{' '}
              <button onClick={() => retry(tryAgain + 1)}>Повторить</button>
            </p>
          ) : !list ? (
            <p role="status">Загружаю уведомления…</p>
          ) : null}
          {list?.length ? (
            <div class="nt-list">
              {list.map((n) => (
                <div key={n.id} class="nt-row">
                  <Icon name="bell" size={20} />
                  <span class="nt-main">
                    <b>{n.title}</b>
                    <small>{localStamp(n.at)} МСК</small>
                  </span>
                </div>
              ))}
            </div>
          ) : (
            list && (
              <div class="nt-empty">
                <ToolArt id="oracle" />
                <strong>Сообщений пока нет</strong>
              </div>
            )
          )}
        </>
      )}
      {tab === 2 && (
        <>
          {children}
          {d.records.some((e) => e.kind === 'rule') && (
            <details class="nt-disclosure">
              <summary>Проверить срабатывание</summary>
              <RulePreview d={d} run={run} />
            </details>
          )}
        </>
      )}
    </div>
  );
}
