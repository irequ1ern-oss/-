import { nextConnection, duration } from './HomeJourney';
import { useClock } from './useClock';
import { toMinutes } from '../core/time';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { awardsFor, levelFor } from './awards';
import { api, hm, type Desk } from './client';
import { Avatar, type Person } from './Profile';
import { sections } from './Navigation';
import { staticMotion } from './motion';
import { NightRail, ToolArt, type ToolId } from './ToolArt';
import { commute, showJourney } from './Commute';
import { HoldButton, Shortcuts, type Shortcut } from './Shortcuts';
import './toolkit.css';

const tools: ToolId[] = ['subjects', 'tasks', 'transit', 'room', 'oracle'];
function readPins(key: string) {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(raw)
      ? [...new Set(raw.filter((v): v is ToolId => tools.includes(v)))]
      : [];
  } catch {
    return [];
  }
}

function ToolProfile({
  d,
  navigate,
}: {
  d: Desk;
  navigate: (id: string) => void;
}) {
  const [person, set] = useState<Person>();
  useEffect(() => {
    const request = new AbortController();
    api<Person>('profile', undefined, request.signal)
      .then((p) => {
        if (!request.signal.aborted && p.username === d.username) set(p);
      })
      .catch(() => {
        /* The local username is enough to open the profile. */
      });
    return () => request.abort();
  }, [d.username]);
  const badges = awardsFor(d),
    rank = levelFor(badges);
  return (
    <div class="nt-hero">
      <NightRail />
      <span aria-hidden="true" class="ny-light" />
      <button
        class="nt-person"
        onClick={() => navigate('profile')}
        aria-label="Профиль"
      >
        <Avatar
          person={
            person ?? { username: d.username, nickname: '', avatar: null }
          }
        />
        <span>
          <strong>{person?.nickname || d.username}</strong>
          <small>
            Профиль <Icon name="caret-right" size={12} />
          </small>
        </span>
      </button>
      <button
        class="nt-awards"
        aria-label="Достижения"
        onClick={() => navigate('achievements')}
      >
        <Icon name="sparkle" weight="fill" size={16} />
        {badges.length
          ? 'Уровень ' + rank.level + ' · ' + rank.xp + ' XP'
          : 'Достижения'}
        <Icon name="caret-right" size={12} />
      </button>
    </div>
  );
}
export function Launcher({
  edit,
  actions,
  d,
  navigate,
}: {
  d: Desk;
  navigate: (id: string) => void;
  edit: (kind: string) => void;
  actions: () => void;
}) {
  const key = 'nyx.tools.v1.' + d.username;
  const [pins, save] = useState<ToolId[]>(() => readPins(key));
  const [quick, pick] = useState<ToolId | null>(null);
  const [arrange, toggle] = useState(false);
  const [draft, set] = useState(pins);
  const [limited, note] = useState(false);
  const board = useRef<HTMLDivElement>(null);
  function change() {
    set(pins);
    if (arrange) {
      const rects = new Map(
        Array.from(board.current?.children ?? [], (el) => [
          el,
          el.getBoundingClientRect(),
        ]),
      );
      try {
        localStorage.setItem(key, JSON.stringify(draft));
        note(false);
      } catch {
        note(true);
      }
      save(draft);
      requestAnimationFrame(() => {
        if (!board.current || staticMotion(board.current)) return;
        rects.forEach((prev, el) => {
          const next = el.getBoundingClientRect();
          if (prev.x !== next.x || prev.y !== next.y)
            el.animate?.(
              [
                {
                  transform:
                    'translate(' +
                    (prev.x - next.x) +
                    'px,' +
                    (prev.y - next.y) +
                    'px)',
                },
                { transform: 'none' },
              ],
              { duration: 320, easing: 'cubic-bezier(.22,.82,.22,1)' },
            );
        });
      });
    }
    toggle(!arrange);
  }
  const route = commute(d);
  const omit = showJourney(d) ? 'room' : 'transit';
  const due = d.tasks.filter((t) => t.due < d.today).length;
  const clock = useClock();
  const shift = d.semester?.status === 'practice' ? d.semester.plan : null;
  const last = d.lessons.at(-1);
  const ready = Math.max(
    last ? toMinutes(last.end) : 0,
    d.date === clock.date ? clock.minutes : 0,
  );
  const train = route.scheduled ? nextConnection(d, ready) : null;
  const practiceRoutes = d.semester?.routes?.[d.date];
  const trainForShift =
    shift?.start &&
    clock.date === d.date &&
    clock.minutes >= toMinutes(shift.start)
      ? practiceRoutes?.out[0]
      : practiceRoutes?.in[0];
  const commuteHint = trainForShift
    ? 'Рейс · ' + hm(trainForShift.dep % 1440)
    : shift
      ? shift.start
        ? 'Смена · ' + shift.start
        : 'Практика'
      : train
        ? 'Рейс · ' + hm(train.dep)
        : route.scheduled
          ? 'Расписание'
          : typeof route.outbound === 'number'
            ? 'Домой · ' + duration(route.outbound)
            : 'Мой маршрут';
  function shortcuts(id: ToolId): Shortcut[] {
    const options: Record<ToolId, Shortcut[]> = {
      subjects: [
        ['Мои оценки', 'graduation-cap', () => navigate('records/grades')],
        ['Мои заметки', 'notepad', () => navigate('records')],
        ['Записать оценку', 'plus', () => edit('grade')],
      ],
      tasks: [
        ['Новая задача', 'plus', () => edit('task')],
        ['Задания группы', 'users-three', () => navigate('room/assignments')],
      ],
      room: [
        ['Задания группы', 'check-square', () => navigate('room/assignments')],
        ['Вопросы группы', 'users-three', () => navigate('room/questions')],
        ['Закладки чата', 'book-bookmark', () => navigate('room/saved')],
      ],
      transit: [['Напоминания', 'bell', () => navigate('oracle/rules')]],
      oracle: [
        ['Создать напоминание', 'plus', () => edit('rule')],
        ['Правила уведомлений', 'gear', () => navigate('oracle/rules')],
        ['Полученные', 'bell', () => navigate('oracle/received')],
      ],
    };
    if (route.scheduled)
      options.transit.unshift([
        'Добавить рейс',
        'calendar-plus',
        () => edit('trip'),
      ]);
    return [
      ...options[id],
      ['Открыть раздел', 'arrow-right', () => navigate(id)],
      ['Настроить избранное', 'sparkle', change],
    ];
  }
  const changes = d.substitutions?.changes.length || 0;
  const captions: Record<ToolId, string> = {
    subjects: 'Преподаватели',
    tasks: due
      ? 'Просрочено · ' + due
      : d.tasks.length
        ? 'В работе · ' + d.tasks.length
        : 'Планы и сроки',
    transit: commuteHint,
    room: 'Вопросы и задания',
    oracle: changes ? 'Замены · ' + changes : 'События дня',
  };
  return (
    <section
      class="launcher ny-tools"
      aria-labelledby="ny-tools-title"
      onKeyDown={(e) => {
        if (e.key === 'Escape') toggle(false);
      }}
    >
      <div class="nt-title">
        <h1 id="ny-tools-title">{arrange ? 'Закрепить' : 'Инструменты'}</h1>
        <div class="tools-options">
          {!arrange && (
            <button
              class="nt-edit"
              aria-label="Настройки приложения"
              onClick={() => navigate('workshop')}
            >
              <Icon name="gear" size={22} />
            </button>
          )}
          <button
            class="nt-edit"
            aria-label={arrange ? 'Готово' : 'Настроить избранное'}
            aria-pressed={arrange}
            onClick={change}
          >
            {arrange ? 'Готово' : <Icon name="pencil-simple" size={19} />}
          </button>
        </div>
      </div>
      <ToolProfile d={d} navigate={navigate} />

      {!arrange && (
        <nav class="v7-quick" aria-label="Быстрые действия">
          <button onClick={() => edit('task')}>
            <Icon name="plus" size={16} />
            Задача
          </button>
          <button onClick={() => edit('grade')}>
            <Icon name="plus" size={16} />
            Оценка
          </button>
          <button onClick={() => navigate('records')}>
            <Icon name="notepad" size={18} />
            Записи
          </button>
          <button onClick={actions} aria-label="Все действия">
            <Icon name="list-bullets" size={18} />
            Ещё
          </button>
        </nav>
      )}
      {limited && (
        <p role="status">Браузер блокирует сохранение порядка на устройстве.</p>
      )}
      <div class="nt-grid" ref={board}>
        {[...pins, ...tools.filter((id) => !pins.includes(id))]
          .filter((id) => id !== omit)
          .map((id) => {
            const chosen = (arrange ? draft : pins).includes(id);
            return (
              <HoldButton
                key={id}
                class="nt-tile"
                data-tool={id}
                aria-label={sections[id]}
                aria-pressed={arrange ? chosen : undefined}
                hold={arrange ? undefined : () => pick(id)}
                open={() =>
                  arrange
                    ? set(
                        chosen ? draft.filter((v) => v !== id) : [...draft, id],
                      )
                    : navigate(id)
                }
              >
                <span aria-hidden="true" class="ny-light" />
                <ToolArt id={id} />
                {(arrange || chosen) && (
                  <span class="nt-pin" data-on={chosen}>
                    <Icon
                      name={arrange ? 'check' : 'sparkle'}
                      weight={chosen ? 'fill' : 'regular'}
                      size={16}
                    />
                  </span>
                )}
                <span class="nt-label">{sections[id]}</span>
                <small>{captions[id]}</small>
              </HoldButton>
            );
          })}
      </div>
      {quick && quick !== omit && (
        <Shortcuts
          title={sections[quick]}
          detail={captions[quick]}
          close={() => pick(null)}
          items={shortcuts(quick)}
        />
      )}
    </section>
  );
}
