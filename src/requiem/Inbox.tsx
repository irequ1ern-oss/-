import { useSwipe } from '../ui/swipe';
import { haptic } from '../ui/haptics';
import type { ComponentChildren } from 'preact';
import { useState, useEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { addDays } from '../core/time';
import { api, localStamp, type Desk } from './client';
import { departures, duration } from './HomeJourney';
import { type Edit } from './Desk';
import { RulePreview, type Runner } from './Tools';
import { ToolArt } from './ToolArt';
import { useClock } from './useClock';
import { journeyClock } from './practice';

type Notice = {
  id: number;
  title: string;
  at: string;
  seen: number;
  target_day?: string | null;
};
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
  const swipe = useSwipe();
  const [list, set] = useState<Notice[]>(),
    [failed, fail] = useState(false),
    [tryAgain, retry] = useState(0);
  const [tab, setTab] = useState(() =>
    [0, 1, 2].includes(history.state?.nyxTab)
      ? Number(history.state.nyxTab)
      : location.hash === '#oracle/received'
        ? 1
        : location.hash === '#oracle/rules' ||
            history.state?.nyxFrom === 'workshop'
          ? 2
          : 0,
  );
  function choose(i: number) {
    history.replaceState({ ...history.state, nyxTab: i }, '');
    setTab(i);
  }
  const clock = useClock();
  const unread = list?.filter((n) => !n.seen).length ?? 0;
  const [reading, lock] = useState(false);
  async function markRead() {
    if (!list?.length || reading) return;
    lock(true);
    const through = list[0].id;
    try {
      await api('oracle/seen', { username: d.username, through });
      set((items) =>
        items?.map((n) => (n.id <= through ? { ...n, seen: 1 } : n)),
      );
      haptic('medium');
    } catch {
      fail(true);
    } finally {
      lock(false);
    }
  }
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
  }, [tryAgain, d.username, tab]);
  const cards: {
    icon: 'check-square' | 'clock' | 'calendar-dots' | 'swap';
    title: string;
    detail: string;
    open: () => void;
    elapsed?: boolean;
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
  const { practice, exam, toSite, toCollege, home } = departures(d, clock);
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
    [
      practice ? 'На практику' : exam ? 'На экзамен' : 'На занятия',
      toSite ?? toCollege,
    ],
    ['Домой', home],
  ] as const) {
    if (at == null) continue;
    const point = journeyClock(d.date, at);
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
      title: title + ' · выход в ' + point.label,
      detail:
        point.offset === 0 ? note : point.day.split('-').reverse().join('.'),
      open: travel,
      elapsed: d.date === clock.date && ahead < 0,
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
  cards.sort((a, b) => Number(!!a.elapsed) - Number(!!b.elapsed));
  return (
    <div class="nt-panel nx-inbox">
      <div
        class="nt-tabs nx-segment" {...swipe}
        style={{ '--pick': tab }}
        role="group"
        aria-label="Центр уведомлений"
      >
        {['События', 'Получено', 'Правила'].map((l, i) => (
          <button key={i} aria-pressed={tab === i} onClick={() => choose(i)}>
            {l}
            {i === 1 && !!unread && (
              <i aria-label={'Непрочитанных ' + unread} />
            )}
          </button>
        ))}
      </div>
      {tab === 0 && (
        <>
          <div class="nx-date">
            <h2>
              {new Intl.DateTimeFormat('ru-RU', {
                day: 'numeric',
                month: 'long',
                timeZone: 'Europe/Moscow',
              }).format(new Date(d.date + 'T12:00:00+03:00'))}
            </h2>
            <button
              onClick={() => choose(2)}
              aria-label="Настроить уведомления"
            >
              <Icon name="gear" size={18} />
              Настроить
            </button>
          </div>
          {cards.length ? (
            <div class="nt-list">
              {cards.map((v, i) => (
                <button
                  key={i}
                  class="nt-row"
                  onClick={v.open}
                  data-elapsed={v.elapsed}
                >
                  <span class="nx-glyph" data-icon={v.icon}>
                    <Icon name={v.icon} size={21} />
                  </span>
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
              <div class="nx-date">
                <h2>{unread ? 'Новые · ' + unread : 'Все прочитаны'}</h2>
                {unread > 0 && (
                  <button onClick={markRead} disabled={reading}>
                    <Icon name="check" size={16} />
                    Прочитать все
                  </button>
                )}
              </div>
              {list.map((n) => {
                const inside = (
                  <>
                    <span class="nx-glyph" data-unread={!n.seen}>
                      <Icon name="bell" size={20} />
                    </span>
                    <span class="nt-main">
                      <b>{n.title}</b>
                      <small>{localStamp(n.at)} МСК</small>
                    </span>
                  </>
                );
                return n.target_day ? (
                  <button
                    key={n.id}
                    class="nt-row"
                    onClick={() => journal(n.target_day!)}
                  >
                    {inside}
                    <Icon name="caret-right" size={16} />
                  </button>
                ) : (
                  <div key={n.id} class="nt-row">
                    {inside}
                  </div>
                );
              })}
            </div>
          ) : (
            list && (
              <div class="nt-empty">
                <ToolArt id="oracle" />
                <strong>Сообщений пока нет</strong>
                <p>Включи напоминания о занятиях, заменах и выходе из дома.</p>
                <button onClick={() => choose(2)}>Выбрать напоминания</button>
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
