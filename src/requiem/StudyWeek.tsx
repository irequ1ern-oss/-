import { useEffect, useMemo, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { moscowClock, weekdayIndex } from '../core/time';
import { api, type Desk } from './client';
import {
  recoveryPath,
  planLessons,
  weekPlan,
  shortDay,
  asPercent as pct,
  type Horizon,
  type CalendarDay,
  type PlannedSlot,
} from './outlook';
import { belowGoal } from './attendanceProjection';
import { units } from './AttendanceForecast';
import { attendanceTone } from './studyInsights';

export type WeekSelection = { offset: number; day: number };
type Props = {
  d: Desk;
  reload: () => Promise<void>;
  selection: WeekSelection;
  choose: (s: WeekSelection) => void;
  skip: Set<string>;
  update: (s: Set<string>) => void;
  go: (day: string, start?: string) => void;
};
type Result = ReturnType<typeof weekPlan>;
const weekdays = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];
const stamp = (day: string) =>
  weekdays[weekdayIndex(day)] + ', ' + shortDay(day);
const name = (d: Desk, s: string) => d.subjects[s]?.short ?? s;
const emptyLabel = (day: CalendarDay, today: string) => {
  if (day.events.length) return day.events[0].title;
  if (day.state === 'pending') return 'Расписание пока не опубликовано';
  if (day.state === 'practice') return 'Практика';
  if (day.state === 'break') return 'Каникулы';
  if (day.date === today || day.slots.length)
    return 'Нет оставшихся уроков для прогноза';
  return 'Занятий нет';
};

export function useOutlook(d: Desk, enabled: boolean) {
  const [attempt, retry] = useState(0);
  const [state, set] = useState<{
    data?: Horizon;
    error?: string;
    stale?: boolean;
  }>({});
  const [tick, clock] = useState(() => moscowClock());
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => clock(moscowClock());
    refresh();
    const timer = setInterval(refresh, 30000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [enabled]);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    set({});
    api<Horizon>('study/outlook', undefined, controller.signal)
      .then((result) => {
        if (controller.signal.aborted) return;
        if (result.username !== d.username) {
          window.dispatchEvent(new Event('session-ended'));
          return;
        }
        if (
          result.today !== d.today ||
          (d.calendar_revision && result.revision !== d.calendar_revision)
        ) {
          set({
            error: 'Расписание изменилось. Обнови данные перед расчётом.',
            stale: true,
          });
        } else set({ data: result });
      })
      .catch(() => {
        if (!controller.signal.aborted)
          set({ error: 'Не получилось загрузить расписание.' });
      });
    return () => controller.abort();
  }, [attempt, d.username, d.calendar_revision, d.today, enabled]);
  const data =
    state.data?.username === d.username &&
    state.data.today === d.today &&
    state.data.revision === d.calendar_revision
      ? state.data
      : undefined;
  const all = useMemo(
    () =>
      planLessons(
        d,
        data?.days ?? [],
        tick.date === d.today ? tick.minutes : 0,
      ),
    [d, data, tick.date, tick.minutes],
  );
  return { ...state, data, all, retry: () => retry((n) => n + 1) };
}
type Source = ReturnType<typeof useOutlook>;
function Waiting({
  source,
  reload,
}: {
  source: Source;
  reload: Props['reload'];
}) {
  const [failed, fail] = useState(false);
  return (
    <div class="wk-wait" role="status">
      {source.error ? (
        <>
          <span>{failed ? 'Проверь подключение.' : source.error}</span>
          <button
            onClick={async () => {
              try {
                if (source.stale) await reload();
                source.retry();
              } catch {
                fail(true);
              }
            }}
          >
            Повторить
          </button>
        </>
      ) : (
        <>Загружаю расписание…</>
      )}
    </div>
  );
}
export function WeekLink({
  d,
  source,
  open,
  reload,
}: {
  d: Desk;
  source: Source;
  open: (day: number) => void;
  reload: Props['reload'];
}) {
  if (!source.data) return <Waiting source={source} reload={reload} />;
  const { week, groups } = weekPlan(
    d,
    source.all,
    source.data.days,
    0,
    new Set(),
  );
  const next = groups[0];
  const event = week.findIndex((day) => day.events.length);
  const i = next
    ? week.findIndex((day) => day.date === next.next.date)
    : Math.max(0, event);
  const label = next
    ? name(d, next.stat.subject) +
      ' · ' +
      stamp(next.next.date).toLowerCase() +
      ' в ' +
      next.next.start
    : emptyLabel(week[i], d.today);
  const desc = next
    ? next.next.reason ||
      (next.crossed
        ? 'Ниже цели даже без пропусков'
        : next.recovery
          ? 'До цели · ' + shortDay(next.recovery.date)
          : next.reserve === 0
            ? 'Без запаса на пропуск'
            : 'Сравнить варианты посещения')
    : event >= 0
      ? stamp(week[i].date)
      : 'Посмотреть ближайшие дни';
  return (
    <button class="wk-link" onClick={() => open(i)}>
      <span class="wk-icon">
        <Icon name="calendar-dots" size={23} />
      </span>
      <span>
        <small>Ближайшие 7 дней</small>
        <strong>{label}</strong>
        <em>{desc}</em>
      </span>
      <Icon name="caret-right" size={17} />
    </button>
  );
}

export function StudyWeek(props: Props & { source: Source }) {
  const { d, source, selection, choose, skip, update } = props;
  const [expanded, expand] = useState(false);
  const data = source.data;
  if (!data) return <Waiting source={source} reload={props.reload} />;
  const { offset, day } = selection;
  const result = weekPlan(d, source.all, data.days, offset, skip);
  const { week, slots, active, groups } = result;
  const current = week[day];
  const limit = active.size
    ? Math.max(1, groups.filter((g) => g.selected).length)
    : 3;
  const shown = expanded ? groups : groups.slice(0, limit);
  const list = slots.filter((s) => s.date === current.date);
  const jump = (step: number) => {
    expand(false);
    choose({ offset: offset + step, day: 0 });
    update(new Set());
  };
  const pick = (ids: string[]) => {
    const chosen = new Set(active);
    if (ids.every((id) => chosen.has(id)))
      ids.forEach((id) => chosen.delete(id));
    else ids.forEach((id) => chosen.add(id));
    update(chosen);
  };
  const losses = groups.filter((g) => g.crossed).length;

  const flags = new Set(
    groups.filter((g) => g.crossed || g.next.reason).map((g) => g.stat.subject),
  );
  const reset = week.some((day) => day.date === d.semester?.first);
  return (
    <section class="wk" aria-label="Прогноз на семь дней">
      <div class="wk-top">
        <button
          aria-label="Предыдущие семь дней"
          disabled={!offset}
          onClick={() => jump(-7)}
        >
          <Icon name="caret-left" size={18} />
        </button>
        <h2>
          {shortDay(week[0].date)} — {shortDay(week[6].date)}
        </h2>
        <button
          aria-label="Следующие семь дней"
          disabled={offset + 7 >= data.days.length}
          onClick={() => jump(7)}
        >
          <Icon name="caret-right" size={18} />
        </button>
      </div>
      <div class="wk-days" role="group" aria-label="День прогноза">
        {week.map((date, i) => {
          const rows = slots.filter((s) => s.date === date.date);
          const status = rows.some((s) => active.has(s.id))
            ? 'skip'
            : date.events.length || rows.some((s) => flags.has(s.subject))
              ? 'risk'
              : rows.length
                ? 'ok'
                : 'empty';
          return (
            <button
              key={date.date}
              aria-label={
                stamp(date.date) +
                (date.events.length ? ' · ' + date.events[0].title : '') +
                (status === 'skip' ? ' · выбран пропуск' : '')
              }
              data-dot={status}
              aria-pressed={i === day}
              onClick={() => choose({ offset, day: i })}
            >
              <small>{weekdays[weekdayIndex(date.date)]}</small>
              <b>{Number(date.date.slice(-2))}</b>
              <i />
            </button>
          );
        })}
      </div>
      <section class="wk-stage" key={current.date}>
        <div class="wk-caption">
          <h3>{stamp(current.date)}</h3>
          {list.length > 1 && (
            <button onClick={() => pick(list.map((s) => s.id))}>
              {list.every((s) => active.has(s.id))
                ? 'Вернуть день'
                : 'Пропустить день'}
            </button>
          )}
        </div>
        {current.events.map((e) => (
          <button
            class="wk-event"
            key={e.title}
            onClick={() => props.go(current.date)}
          >
            <Icon
              name={e.kind === 'practice' ? 'factory' : 'graduation-cap'}
              size={21}
            />
            <span>
              <b>{e.title}</b>
              <small>
                {e.when || e.start || 'Открыть журнал'}{' '}
                {e.room && ' · ауд. ' + e.room}
              </small>
            </span>
            <Icon name="caret-right" size={17} />
          </button>
        ))}
        {!list.length && !current.events.length && (
          <p>{emptyLabel(current, d.today)}</p>
        )}
        {list.length > 0 && (
          <>
            <p>Выбери уроки для пропуска. Журнал не изменится.</p>
            <div class="wk-options">
              {list.map((s) => (
                <SlotOption
                  key={s.id}
                  d={d}
                  slot={s}
                  checked={active.has(s.id)}
                  pick={() => pick([s.id])}
                  go={props.go}
                />
              ))}
            </div>
          </>
        )}
      </section>
      <div class="wk-results">
        <div class="wk-caption">
          <h3>Итог недели</h3>
          {active.size > 0 && (
            <button onClick={() => update(new Set())}>
              Сбросить · {active.size}
            </button>
          )}
        </div>
        <div class="wk-status" aria-live="polite">
          {!groups.length
            ? week.some((x) => x.state === 'pending')
              ? 'Ждём публикации расписания.'
              : 'Нет уроков для расчёта.'
            : active.size
              ? 'Пропуски в плане · ' + active.size + ' · Ниже цели · ' + losses
              : losses
                ? 'Ниже цели даже без пропусков · ' + losses
                : 'Все предметы в пределах цели'}
        </div>
        {groups.length > 0 && (
          <div class="wk-impact">
            <small class="wk-key">
              {active.size
                ? 'Без пропусков → По плану'
                : 'Сейчас → В конце недели'}
            </small>
            {shown.map((g) => (
              <Impact
                key={g.stat.subject}
                g={g}
                comparing={active.size > 0}
                {...props}
                select={(s) => {
                  choose({
                    offset,
                    day: week.findIndex((it) => it.date === s.date),
                  });
                  document
                    .querySelector<HTMLElement>('.wk-top')
                    ?.scrollIntoView({ block: 'start' });
                }}
              />
            ))}
            {groups.length > limit && (
              <button
                class="wk-more"
                aria-expanded={expanded}
                onClick={() => expand(!expanded)}
              >
                {expanded ? 'Свернуть' : 'Все предметы · ' + groups.length}
                <Icon name={expanded ? 'caret-up' : 'caret-down'} size={16} />
              </button>
            )}
          </div>
        )}
        {groups.length > 0 && (
          <p>
            Показываю прогноз до {shortDay(week[6].date)} и отметки в журнале.{' '}
            {reset &&
              'С ' + shortDay(d.semester!.first) + ' начинается новый семестр.'}
          </p>
        )}
        {!groups.length && offset + 7 < data.days.length && (
          <button class="wk-more" onClick={() => jump(7)}>
            Следующие 7 дней <Icon name="arrow-right" size={18} />
          </button>
        )}
      </div>
      <Restoration
        {...props}
        all={source.all}
        active={active}
        future={
          !!d.semester &&
          d.today < d.semester.first &&
          week[6].date >= d.semester.first
        }
        limit={data.days.at(-1)!.date}
      />
    </section>
  );
}

function SlotOption({
  slot,
  checked,
  pick,
  go,
  d,
}: {
  slot: PlannedSlot;
  checked: boolean;
  pick: () => void;
  go: Props['go'];
  d: Desk;
}) {
  const title = name(d, slot.subject);
  return (
    <div class="wk-choice" data-skip={checked}>
      <button
        onClick={pick}
        aria-pressed={checked}
        aria-label={'Пропустить ' + title + ' в ' + slot.start}
      >
        <i>
          <Icon name={checked ? 'x' : 'check'} size={15} />
        </i>
        <time>
          {slot.start}
          <small>{slot.end}</small>
        </time>
        <span>
          <strong>{title}</strong>
          <small>{slot.reason || (checked ? 'Пропущу' : 'Приду')}</small>
        </span>
      </button>
      <button
        aria-label={'Открыть урок · ' + title + ' в ' + slot.start}
        onClick={() => go(slot.date, slot.start)}
      >
        <Icon name="caret-right" size={16} />
      </button>
    </div>
  );
}
function Impact({
  g,
  comparing,
  d,
  select,
}: Props & {
  comparing: boolean;
  g: Result['groups'][number];
  select: (s: PlannedSlot) => void;
}) {
  const stat = g.stat;
  const title = name(d, stat.subject);
  const hint = g.conflict
    ? 'Проверь остаток занятий'
    : g.next.reason ||
      (g.margin.kind === 'recovery'
        ? 'До цели ещё ' + units(g.margin.needed, stat)
        : g.margin.kind === 'unreachable'
          ? 'Цель недостижима'
          : g.reserve === 0
            ? 'Нет запаса'
            : g.reserve != null
              ? 'Запас · ' + units(g.reserve, stat)
              : 'Без ограничений');
  return (
    <button
      class="wk-result"
      onClick={() => select(g.next)}
      data-alert={g.crossed || g.conflict}
      data-attendance={attendanceTone(g.result, stat.target)}
    >
      <span>
        <strong>{title}</strong>
        <b>
          {pct(comparing ? g.full : stat.percent)}{' '}
          <Icon name="arrow-right" size={14} /> <em>{pct(g.result)}</em>
        </b>
      </span>
      <i>
        <i style={{ transform: 'scaleX(' + (g.result ?? 0) / 100 + ')' }} />
        <u style={{ left: stat.target + '%' }} />
      </i>
      <small>
        {hint} · {shortDay(g.next.date)} <span>Цель {stat.target}%</span>
      </small>
    </button>
  );
}
function Restoration({
  d,
  future,
  all,
  limit,
  active,
  go,
}: {
  d: Desk;
  future: boolean;
  all: PlannedSlot[];
  limit: string;
  active: Set<string>;
  go: Props['go'];
}) {
  const boundary = d.semester?.first;
  if (
    !future &&
    d.semester &&
    d.today > d.semester.last &&
    d.today < d.semester.first
  )
    return (
      <div class="wk-return">
        <h3>Семестр завершён</h3>
        <p>
          С {shortDay(d.semester.first)} посещаемость начнётся заново. Даты
          восстановления появятся вместе с уроками нового семестра.
        </p>
      </div>
    );
  const sameTerm = all.filter((a) =>
    future
      ? !!boundary && a.date >= boundary
      : !boundary || d.today >= boundary || a.date < boundary,
  );
  const list = d.stats
    .flatMap((base) => {
      const stat = future
        ? { ...base, attended: 0, total: 0, remaining: null }
        : base;
      const slots = sameTerm.filter((s) => s.subject === stat.subject);
      if (!belowGoal(stat) && !slots.some((s) => active.has(s.id))) return [];
      const path = recoveryPath(stat, slots, active);
      return [{ stat, ...path }];
    })
    .sort((a, b) =>
      (a.visit?.id ?? '9999').localeCompare(b.visit?.id ?? '9999'),
    );
  if (!list.length) return null;
  return (
    <div class="wk-return">
      <h3>Возврат к цели</h3>
      <p>
        Если после выбранных пропусков ходить на все занятия. Расписание до{' '}
        {shortDay(
          !future && boundary && d.today < boundary && limit >= boundary
            ? d.semester!.last
            : limit,
        )}
        .
      </p>
      {list.map(({ stat, visit, margin: m, short }) => {
        const hint = visit
          ? stamp(visit.date) + ' · ' + visit.start
          : m.kind === 'unreachable'
            ? 'Цель 100% уже недостижима'
            : m.kind === 'recovery'
              ? short
                ? 'Остатка занятий не хватит'
                : 'Нужно ' + units(m.needed, stat) + ' · даты пока нет'
              : 'Цель сохраняется';
        return (
          <button
            key={stat.subject}
            disabled={!visit}
            onClick={() => visit && go(visit.date, visit.start)}
          >
            <span>
              <strong>
                {name(d, stat.subject)} · {stat.target}%
              </strong>
              <small>{hint}</small>
            </span>
            {visit && <Icon name="caret-right" size={16} />}
          </button>
        );
      })}
    </div>
  );
}
