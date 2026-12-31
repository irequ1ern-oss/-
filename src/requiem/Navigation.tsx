import { displayDay, recordTitle } from './entries';
import {
  excerpt,
  recordMatches,
  schoolMatches,
  scopes,
  type Scope,
} from './find';
import { RoomResults } from './RoomResults';
import { useSwipe } from '../ui/swipe';
import './find.css';
import { commute, showJourney } from './Commute';
import { primary, dockIndex, dockPosition, releaseTab } from './routeMotion';
import { haptic } from '../ui/haptics';
import { crossed, staticMotion, swipeAxis } from '../ui/swipe';
import { clean, directoryData } from './directoryData';
import type { DirectoryView } from './Directory';
import { useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { Sheet } from './Sheet';
import { titles, type Desk } from './client';
import type { Edit } from './Desk';

export const sections: Record<string, string> = {
  desk: 'Расписание',
  calendar: 'Журнал',
  subjects: 'Дисциплины',
  records: 'Записи',
  shay: 'ИИ',
  stats: 'Аналитика',
  tools: 'Инструменты',
  room: 'Общий чат',
  achievements: 'Достижения',
  tasks: 'Задачи',
  transit: 'Дорога',
  oracle: 'Уведомления',
  profile: 'Профиль',
  workshop: 'Настройки',
  admin: 'Управление',
};
const icons: Record<string, IconName> = {
  desk: 'sun',
  calendar: 'calendar-dots',
  subjects: 'book-bookmark',
  records: 'notepad',
  shay: 'circle',
  stats: 'trend-up',
  tools: 'toolbox',
  room: 'users-three',
  achievements: 'confetti',
  tasks: 'check-square',
  transit: 'map-pin',
  oracle: 'bell',
  profile: 'user',
  workshop: 'gear',
  admin: 'shield',
};
const aliases: Record<string, string> = {
  calendar: 'календарь отметки посещаемость',
  records: 'тетрадь заметки конспекты оценки отработки',
  subjects: 'предметы преподаватели оценки',
  achievements: 'ачивки награды опыт олимп рейтинг лидерборд',
  transit: 'электричка поезд транспорт маршрут домой рейсы',
  stats: 'статистика посещаемость прогноз пропуски цели по предметам запас итоги семестр семестры сравнить осень весна',
  oracle: 'замены напоминания события',
  profile: 'ник фото аватар пароль практика смены',
  tasks: 'задания дедлайны домашние работы сроки',
  workshop:
    'жесты свайпы вибрация движение офлайн отклик анимации подсказки свободные окна период аналитики',
};
type Navigate = (id: string) => void;
function AssistantMark() {
  return (
    <svg class="ny-star" viewBox="0 0 72 50" aria-hidden="true">
      <defs>
        <linearGradient id="ny-thread">
          <stop stop-color="var(--rose)" stop-opacity="0" />
          <stop offset=".27" stop-color="var(--rose)" />
          <stop offset=".5" stop-color="#fff5ed" />
          <stop offset=".73" stop-color="var(--rose)" />
          <stop offset="1" stop-color="var(--rose)" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="ny-pearl" x1="0" x2=".8" y1="0" y2="1">
          <stop stop-color="#fff9e9" />
          <stop offset=".48" stop-color="#fff4f4" />
          <stop offset="1" stop-color="var(--rose)" />
        </linearGradient>
      </defs>
      <g
        class="ny-threads"
        stroke="url(#ny-thread)"
        fill="none"
        stroke-width=".8"
      >
        {Array.from({ length: 9 }, (_, i) => (
          <path
            key={i}
            opacity={0.88 - i * 0.08}
            d={
              'M0 ' +
              (30 - i * 1.6) +
              ' C 15 ' +
              (0 + i * 4) +
              ' 24 ' +
              (28 + i) +
              ' 36 25 S 57 ' +
              (50 - i * 4) +
              ' 72 ' +
              (20 + i * 1.6)
            }
          />
        ))}
      </g>
      <path
        class="ny-spark"
        d="M36 6Q37.6 23.4 52 25Q37.6 26.6 36 44Q34.4 26.6 20 25Q34.4 23.4 36 6"
        fill="url(#ny-pearl)"
      />
      <path
        d="M51 7Q51.4 11.6 55 12Q51.4 12.4 51 17Q50.6 12.4 47 12Q50.6 11.6 51 7"
        fill="var(--rose)"
      />
    </svg>
  );
}
// Shared 24px grid, rounded joins and a tinted fill on the active tab.
const dockPaths: Record<string, string> = {
  desk: 'M3 10.1 10.6 3.5Q12 2.3 13.4 3.5L21 10.1V18.5Q21 21 18.5 21H5.5Q3 21 3 18.5ZM9 16.8H15',
  calendar:
    'M7.5 2V6M16.5 2V6M3 9H21M6 4H18Q21 4 21 7V18Q21 21 18 21H6Q3 21 3 18V7Q3 4 6 4ZM8.5 14.6 11 17 15.8 12.5',
  stats:
    'M3 16.5V19Q3 21 5 21H5.5Q7.5 21 7.5 19V16.5Q7.5 14.5 5.5 14.5H5Q3 14.5 3 16.5ZM9.75 11V19Q9.75 21 12 21T14.25 19V11Q14.25 9 12 9T9.75 11ZM16.5 5V19Q16.5 21 18.75 21T21 19V5Q21 3 18.75 3T16.5 5Z',
  tools:
    'M3 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 6.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M3 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0M14 17.5a3.5 3.5 0 1 0 7 0a3.5 3.5 0 1 0-7 0',
};
export function Dock({
  actions,
  selected,
  navigate,
}: {
  selected: string;
  actions: () => void;
  navigate: Navigate;
}) {
  const index = dockIndex(selected);
  const parent = primary[index];
  const gesture = useRef<{
    id: number;
    start: number;
    y: number;
    left: number;
    step: number;
    last: number;
    time: number;
    velocity: number;
    axis: 'x' | 'y' | null;
    ready: boolean;
    tick: number;
    painted: number;
    frame?: number;
    snap: boolean;
  } | null>(null);
  const suppress = useRef(false);
  useLayoutEffect(
    () => () => {
      if (gesture.current?.frame !== undefined)
        cancelAnimationFrame(gesture.current.frame);
    },
    [],
  );
  function reset(node: HTMLElement) {
    if (gesture.current?.frame !== undefined)
      cancelAnimationFrame(gesture.current.frame);
    gesture.current = null;
    node.removeAttribute('data-slide');
    node.removeAttribute('data-tip');
    node.removeAttribute('data-lift');
    node.removeAttribute('data-armed');
    node.style.removeProperty('--lift');
    node.style.removeProperty('--slide');
    node.querySelector('[data-point]')?.removeAttribute('data-point');
  }
  function finish(e: PointerEvent) {
    const g = gesture.current;
    if (!g || g.id !== e.pointerId) return;
    const node = e.currentTarget as HTMLElement;
    // A visible destination wins over flick inertia. A quick release
    // between frames can still use the velocity of the last movement.
    const previewed = node.hasAttribute('data-tip') && g.painted === g.tick;
    reset(node);
    if (!g.axis) return;
    suppress.current = true;
    if (e.type !== 'pointerup') return;
    if (g.axis === 'y') {
      if (crossed(g.y - e.clientY, e.clientX - g.start, e.timeStamp - g.time)) {
        if (!g.ready) haptic();
        actions();
      }
      return;
    }
    if (Math.abs(e.clientY - g.y) > 78) return;
    const next = releaseTab(
      dockPosition(e.clientX, g.left, g.step),
      previewed || g.snap || e.timeStamp - g.time > 85 ? 0 : g.velocity,
    );
    if (primary[next] !== selected) {
      if (next !== g.painted) haptic();
      navigate(primary[next]);
    }
  }
  return (
    <nav
      class="rq-dock"
      style={{ '--tab': index }}
      onPointerDown={(e) => {
        if (!e.isPrimary) {
          suppress.current = true;
          return reset(e.currentTarget);
        }
        if (e.button !== 0) return;
        suppress.current = false;
        const el = e.currentTarget,
          r = el.querySelector('button')!.getBoundingClientRect();
        const pos = dockPosition(e.clientX, r.left, r.width);
        gesture.current = {
          id: e.pointerId,
          start: e.clientX,
          y: e.clientY,
          left: r.left,
          step: r.width,
          last: pos,
          time: e.timeStamp,
          velocity: 0,
          axis: null,
          ready: false,
          tick: index,
          painted: index,
          snap: staticMotion(el),
        };
      }}
      onPointerMove={(e) => {
        const g = gesture.current;
        if (!g || g.id !== e.pointerId || !e.buttons) return;
        const node = e.currentTarget;
        const dx = e.clientX - g.start,
          up = g.y - e.clientY;
        if (!g.axis) {
          const axis = swipeAxis(dx, up);
          if (axis === 'pending') return;
          suppress.current = true;
          if (axis === 'cancel' || (axis === 'y' && up < 0)) return reset(node);
          g.axis = axis;
          node.setPointerCapture(e.pointerId);
          if (axis === 'x') node.dataset.slide = '';
          else {
            node.dataset.lift = '';
            node.dataset.tip = 'Все действия';
          }
        }
        if (g.axis === 'y') {
          const armed = up > 53 && up > Math.abs(dx) * 1.4;
          if (armed && !g.ready) haptic();
          g.ready = armed;
          node.toggleAttribute('data-armed', armed);
          if (!g.snap)
            node.style.setProperty(
              '--lift',
              Math.min(42, Math.max(0, up) * 0.41) + 'px',
            );
          return;
        }
        const value = dockPosition(e.clientX, g.left, g.step);
        const tick = Math.round(value);
        g.velocity = (value - g.last) / Math.max(1, e.timeStamp - g.time);
        g.time = e.timeStamp;
        g.last = value;
        g.tick = tick;
        if (g.frame === undefined)
          g.frame = requestAnimationFrame(() => {
            g.frame = undefined;
            if (gesture.current !== g) return;
            node.dataset.tip = sections[primary[g.tick]];
            node.style.setProperty('--slide', String(g.snap ? g.tick : g.last));
            if (g.tick !== g.painted) {
              node.children[g.painted]?.removeAttribute('data-point');
              node.children[g.tick]?.setAttribute('data-point', '');
              g.painted = g.tick;
              haptic();
            }
          });
      }}
      onLostPointerCapture={(e) => {
        if (e.target === e.currentTarget && gesture.current?.axis) finish(e);
      }}
      onPointerCancel={finish}
      onPointerUp={finish}
      onClickCapture={(e) => {
        if (e.detail && suppress.current) {
          e.preventDefault();
          e.stopPropagation();
          suppress.current = false;
        }
      }}
      onKeyDown={(e) => {
        if (e.altKey || e.ctrlKey || e.metaKey) return;
        if (e.key === 'ArrowUp') {
          e.preventDefault();
          actions();
          return;
        }
        const i = Array.from(e.currentTarget.children).indexOf(
          e.target as Element,
        );
        const next =
          e.key === 'Home'
            ? 0
            : e.key === 'End'
              ? 4
              : e.key === 'ArrowRight'
                ? (i + 1) % 5
                : e.key === 'ArrowLeft'
                  ? (i + 4) % 5
                  : null;
        if (next === null) return;
        e.preventDefault();
        (e.currentTarget.children[next] as HTMLElement).focus({
          preventScroll: true,
        });
        if (primary[next] !== selected) navigate(primary[next]);
      }}
      aria-label="Основная навигация"
      aria-description="Проведи вверх или нажми стрелку вверх, чтобы открыть все действия"
    >
      {primary.map((id) => (
        <button
          key={id}
          title={sections[id]}
          aria-label={sections[id]}
          aria-current={parent === id ? 'page' : undefined}
          onClick={() => navigate(id)}
        >
          {id === 'shay' ? (
            <AssistantMark />
          ) : (
            <svg
              class="ny-dock-icon"
              aria-hidden="true"
              width="25"
              height="25"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.65"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d={dockPaths[id]} />
            </svg>
          )}
        </button>
      ))}
    </nav>
  );
}
export type Feature = 'practice' | 'forecast' | 'route' | 'diary';
export function Search({
  feature,
  actionsFirst,
  allActions,
  openLesson,
  diary,
  valid,
  openDirectory,
  navigate,
  d,
  edit,
  close,
}: {
  feature: (key: Feature) => void;
  actionsFirst: boolean;
  allActions: () => void;
  openLesson: (start: string) => void;
  diary: (id?: string) => void;
  valid: string[];
  openDirectory: (target: DirectoryView['trail'][number]) => void;
  navigate: Navigate;
  d: Desk | null;
  edit: Edit;
  close: () => void;
}) {
  const [q, query] = useState('');
  const [scope, choose] = useState<Scope>('all');
  const [limit, show] = useState(12);
  const swipe = useSwipe();
  const term = clean(q);
  const all = scope === 'all';
  const landing = !term && all && !actionsFirst;
  const actionsOnly = !term && actionsFirst;
  const withRoom = (all || scope === 'room') && term.length >= 2 && !!d;
  function reset() {
    show(12);
    const dialog = input.current?.closest('dialog');
    if (dialog) dialog.scrollTop = 0;
  }
  const input = useRef<HTMLInputElement>(null);
  const list = useRef<HTMLDivElement>(null);
  function step(e: KeyboardEvent) {
    if (e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    if (!['ArrowDown', 'ArrowUp', 'Enter'].includes(e.key)) return;
    const items = Array.from(list.current?.querySelectorAll('button') ?? []);
    const index = items.findIndex((b) => b === e.target);
    if (e.key === 'Enter') {
      if (e.target === input.current && q.trim()) items[0]?.click();
      return;
    }
    e.preventDefault();
    const next = index + (e.key === 'ArrowDown' ? 1 : -1);
    (next < 0 && index < 0
      ? items.at(-1)
      : (items[next] ?? input.current)
    )?.focus();
  }
  const directory = useMemo(() => (d ? directoryData(d) : null), [d]);
  const matches = (s: string | undefined) => clean(s).includes(term);
  const links =
    all && term
      ? valid.filter((k) => matches(sections[k]) || matches(aliases[k]))
      : [];
  const { lessons, people } = useMemo(
    () =>
      d && directory && (scope === 'school' || (all && term))
        ? schoolMatches(d, term, directory)
        : { lessons: [], people: [] },
    [scope, d, term, directory],
  );
  const records = useMemo(
    () =>
      d && (scope === 'records' || (all && term)) ? recordMatches(d, term) : [],
    [scope, d, term],
  );
  type Action = [
    label: string,
    icon: IconName,
    perform: () => void,
    keywords: string,
  ];
  const actions: Action[] = d
    ? [
        [
          'Новая задача',
          'check-square',
          () => edit('task'),
          'задание добавить',
        ],
        ['Новая заметка', 'notepad', () => edit('note'), 'конспект добавить'],
        [
          'Записать оценку',
          'graduation-cap',
          () => edit('grade'),
          'добавить балл',
        ],
        [
          'Отметить урок',
          'calendar',
          () => navigate('calendar'),
          'присутствие посещаемость журнал',
        ],
      ]
    : [];
  const groups: { title: string; items: Action[] }[] = [];
  if (d) {
    const school: Action[] = [
      [
        'Мои заметки',
        'notepad',
        () => navigate('records'),
        'записи конспекты тетрадь',
      ],
      [
        'Мои оценки',
        'graduation-cap',
        () => navigate('records/grades'),
        'успеваемость баллы',
      ],
      [
        'Учебные записи',
        'scroll',
        () => navigate('records/study'),
        'семестр отработки наблюдения обязательные занятия',
      ],
    ];
    if (d.stats.length || d.lessons.length)
      school.push([
        'Прогноз посещаемости',
        'trend-up',
        () => feature('forecast'),
        'риски цель пропуски',
      ]);
    if (d.semester || d.records.some((r) => r.kind === 'shift_log'))
      school.push([
        'Дневник практики',
        'notepad',
        () => diary(),
        'смены часы завод фото отчёт',
      ]);
    if (d.semester)
      school.push([
        'Настроить практику',
        'factory',
        () => feature('practice'),
        'смена завод график',
      ]);
    const planning: Action[] = [
      ['Создать напоминание', 'bell', () => edit('rule'), 'новое правило'],
      [
        'Настроить уведомления',
        'gear',
        () => navigate('oracle/rules'),
        'правила тихие часы',
      ],
    ];
    if (showJourney(d)) {
      planning.push([
        'Мой маршрут',
        'map-pin',
        () => feature('route'),
        'дорога домой метро транспорт электричка рейс',
      ]);
      if (commute(d).scheduled)
        planning.push([
          'Добавить рейс',
          'calendar-plus',
          () => edit('trip'),
          'транспорт электричка дорога',
        ]);
    }
    groups.push(
      { title: 'Учёба', items: school },
      {
        title: 'Группа',
        items: [
          [
            'Задания группы',
            'check-square',
            () => navigate('room/assignments'),
            'сроки дедлайны чат домашка',
          ],
          [
            'Вопросы группы',
            'users-three',
            () => navigate('room/questions'),
            'ответы чат',
          ],
          [
            'Закладки чата',
            'book-bookmark',
            () => navigate('room/saved'),
            'избранное',
          ],
          [
            'Обсуждения пар',
            'book-open',
            () => navigate('room/lessons'),
            'чат обсуждения уроков',
          ],
        ],
      },
      { title: 'Планирование', items: planning },
      {
        title: 'Приложение',
        items: [
          [
            'Настройки приложения',
            'gear-six',
            () => navigate('workshop'),
            'вибрация движение настройки анимация',
          ],
        ],
      },
    );
  }
  const include = ([label, , , keys]: Action) => matches(label + ' ' + keys);
  const visible =
    all && !landing
      ? groups
          .map((group) => ({ ...group, items: group.items.filter(include) }))
          .filter((g) => g.items.length)
      : [];
  const quick = all ? actions.filter(include) : [];
  const empty =
    !links.length &&
    !lessons.length &&
    !people.length &&
    !records.length &&
    !quick.length &&
    !visible.length &&
    !withRoom;
  const changeScope = (s: Scope) => {
    choose(s);
    reset();
    if (!term) input.current?.focus({ preventScroll: true });
  };
  return (
    <Sheet
      title={actionsFirst ? 'Все действия' : 'Поиск и команды'}
      close={close}
    >
      <div class="sf-head">
        <div class="nx-find">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.7"
            aria-hidden="true"
          >
            <circle cx="10" cy="10" r="7" />
            <path d="M15 15l6 6" />
          </svg>
          <input
            autoFocus={!actionsFirst}
            ref={input}
            onKeyDown={step}
            type="search"
            aria-label="Поиск"
            placeholder={
              scope === 'room'
                ? 'Сообщение или автор'
                : scope === 'school'
                  ? 'Предмет, ФИО, кабинет'
                  : scope === 'records'
                    ? 'Задача, заметка, оценка'
                    : 'Найти в NYX…'
            }
            maxLength={120}
            value={q}
            onInput={(e) => {
              reset();
              query(e.currentTarget.value);
              if (actionsFirst && !e.currentTarget.value.trim()) choose('all');
            }}
          />
        </div>
        {!actionsOnly && (
          <div
            class="sf-filters"
            role="group"
            aria-label="Где искать"
            {...swipe}
          >
            {(Object.keys(scopes) as Scope[]).map((k) => (
              <button
                key={k}
                aria-pressed={scope === k}
                onClick={() => changeScope(k)}
              >
                {scopes[k]}
              </button>
            ))}
          </div>
        )}
      </div>
      <div class="nx-matches sf-body" ref={list} onKeyDown={step}>
        {landing && <h3>Быстрые действия</h3>}
        {!!quick.length && (
          <div class="nx-shortcuts">
            {quick.map(([label, icon, fn]) => (
              <button
                key={label}
                onClick={() => {
                  close();
                  fn();
                }}
              >
                <Icon name={icon} size={20} />
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
        {landing && (
          <section class="sf-group sf-launch">
            <button onClick={allActions}>
              <Icon name="toolbox" size={20} />
              <span>Все действия</span>
              <Icon name="caret-right" size={16} />
            </button>
            {d?.semester && (
              <button onClick={() => diary()}>
                <Icon name="factory" size={20} />
                <span>
                  Дневник практики
                  <small>
                    {d.semester.plan.shift
                      ? 'Смена ' + d.semester.plan.shift
                      : 'График и часы'}
                  </small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
            )}
          </section>
        )}
        {!!lessons.length && d && (
          <section class="sf-group">
            <h3>Расписание · {displayDay(d.date, d.today)}</h3>
            {lessons.slice(0, all ? 2 : lessons.length).map((l) => (
              <button key={l.start} onClick={() => openLesson(l.start)}>
                <b class="sf-time">{l.start}</b>
                <span>
                  {l.title}
                  <small>
                    {[l.room && 'Каб. ' + l.room, l.teacher]
                      .filter(Boolean)
                      .join(' · ') || 'До ' + l.end}
                  </small>
                </span>
                <Icon name="caret-right" size={16} />
              </button>
            ))}
            {all && lessons.length > 2 && (
              <button class="sf-more" onClick={() => changeScope('school')}>
                Все занятия · {lessons.length}
              </button>
            )}
          </section>
        )}
        {!!people.length && (
          <section class="sf-group">
            <h3>Дисциплины и преподаватели</h3>
            {people
              .slice(0, all ? 3 : limit)
              .map(({ kind, key, title, detail }) => (
                <button
                  key={kind + key}
                  onClick={() => openDirectory({ kind, key })}
                >
                  <Icon
                    name={
                      kind === 'teacher'
                        ? 'chalkboard-teacher'
                        : 'book-bookmark'
                    }
                    size={20}
                  />
                  <span>
                    {title}
                    <small>{detail}</small>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              ))}
            {people.length > (all ? 3 : limit) && (
              <button
                class="sf-more"
                onClick={() =>
                  all ? changeScope('school') : show((n) => n + 12)
                }
              >
                Ещё в разделе «Учёба»
              </button>
            )}
          </section>
        )}
        {!!records.length && (
          <section class="sf-group">
            <h3>Мои записи</h3>
            {records.slice(0, all ? 3 : limit).map((r) => {
              const shift = r.kind === 'shift_log';
              return (
                <button
                  key={r.kind + r.id}
                  onClick={() => {
                    if (shift) diary(r.id);
                    else edit(r.kind, r.id);
                  }}
                >
                  <Icon
                    name={
                      shift
                        ? 'factory'
                        : r.kind === 'task'
                          ? 'check-square'
                          : r.kind === 'grade'
                            ? 'graduation-cap'
                            : 'notepad'
                    }
                    size={19}
                  />
                  <span>
                    {shift
                      ? 'Смена · ' + r.id.split('-').reverse().join('.')
                      : excerpt(recordTitle(r), term, 80)}
                    <small>
                      {shift
                        ? excerpt(
                            String(r.data.work || 'Дневник практики'),
                            term,
                          )
                        : [
                            titles[r.kind],
                            d?.subjects[String(r.data.subject)]?.short,
                            r.data.grade,
                            r.data.due &&
                              String(r.data.due).split('-').reverse().join('.'),
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                    </small>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              );
            })}
            {records.length > (all ? 3 : limit) && (
              <button
                class="sf-more"
                onClick={() =>
                  all ? changeScope('records') : show((n) => n + 12)
                }
              >
                Ещё записи
              </button>
            )}
          </section>
        )}
        {d && withRoom && (
          <RoomResults
            key={JSON.stringify([d.username, term])}
            user={d.username}
            term={term}
            full={scope === 'room'}
            expand={() => changeScope('room')}
            open={(id) => navigate('room/' + id)}
          />
        )}
        {visible.map(({ title, items }) => (
          <section class="bk-commands" key={title}>
            <h3>{title}</h3>
            <div class="v7-action-list">
              {items.map(([label, icon, fn]) => (
                <button
                  key={label}
                  onClick={() => {
                    close();
                    fn();
                  }}
                >
                  <Icon name={icon} size={19} />
                  <span>{label}</span>
                </button>
              ))}
            </div>
          </section>
        ))}
        {!!links.length && (!actionsFirst || !!term) && (
          <>
            <h3>Разделы</h3>
            <div class="nx-links">
              {links.map((k) => (
                <button key={k} onClick={() => navigate(k)}>
                  <Icon name={icons[k]} size={19} />
                  {sections[k]}
                </button>
              ))}
            </div>
          </>
        )}
        {empty && (
          <div class="nx-nothing" role="status">
            <Icon name="moon-stars" size={36} />
            <strong>
              {scope === 'room'
                ? 'Поиск в общем чате'
                : scope === 'records' && !term
                  ? 'Пока нет записей'
                  : 'Совпадений нет'}
            </strong>
            <span>
              {scope === 'room'
                ? 'Введи хотя бы два символа.'
                : scope === 'records' && !term
                  ? 'Здесь будут твои задачи, заметки и оценки.'
                  : 'Попробуй часть названия или фамилии.'}
            </span>
          </div>
        )}
      </div>
    </Sheet>
  );
}
