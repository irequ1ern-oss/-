import { useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { Sheet } from './Sheet';
import { titles, type Desk } from './client';
import type { Edit } from './Desk';

export const sections: Record<string, string> = {
  desk: 'Расписание',
  calendar: 'Журнал',
  subjects: 'Дисциплины',
  shay: 'ИИ',
  stats: 'Аналитика',
  tools: 'Инструменты',
  room: 'Общий чат',
  achievements: 'Достижения',
  tasks: 'Задачи',
  chronos: 'Сценарии',
  transit: 'Дорога',
  ledger: 'Учёт времени',
  oracle: 'Уведомления',
  profile: 'Профиль',
  workshop: 'Настройки',
  admin: 'Управление',
};
const icons: Record<string, IconName> = {
  desk: 'sun',
  calendar: 'calendar-dots',
  subjects: 'book-bookmark',
  shay: 'circle',
  stats: 'trend-up',
  tools: 'toolbox',
  room: 'users-three',
  achievements: 'confetti',
  tasks: 'check-square',
  chronos: 'git-branch',
  transit: 'map-pin',
  ledger: 'clock',
  oracle: 'bell',
  profile: 'user',
  workshop: 'gear',
  admin: 'shield',
};
const hints: Record<string, string> = {
  room: 'Беседа группы и @nyx',
  achievements: 'Коллекция наград и рейтинг «Олимп»',
  subjects: 'Предметы, преподаватели и оценки',
  chronos: 'Сравнить варианты учебного дня',
  transit: 'Рейсы и время выхода',
  ledger: 'Нагрузка и свободное время',
  tasks: 'Дедлайны и выполненные работы',
  oracle: 'Правила и напоминания',
  profile: 'Ник, фото, пароль и данные',
  workshop: 'Учёба, уведомления и офлайн-доступ',
};
const primary = ['desk', 'calendar', 'shay', 'stats', 'tools'];
const groups = [
  ['Занятия', 'room', 'achievements', 'subjects'],
  ['Планирование', 'tasks', 'chronos', 'transit', 'ledger'],
  ['Приложение', 'profile', 'oracle', 'workshop'],
];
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
  selected,
  navigate,
}: {
  selected: string;
  navigate: Navigate;
}) {
  const parent = primary.includes(selected) ? selected : 'tools';
  return (
    <nav
      class="rq-dock"
      style={{ '--tab': primary.indexOf(parent) }}
      aria-label="Основная навигация"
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
export function Launcher({ navigate }: { navigate: Navigate }) {
  const [q, query] = useState('');
  const term = q.trim().toLocaleLowerCase('ru');
  const search = useRef<HTMLInputElement>(null);
  const matched = groups
    .map(([title, ...ids]) => ({
      title,
      ids: ids.filter((id) =>
        (sections[id] + ' ' + (hints[id] ?? ''))
          .toLocaleLowerCase('ru')
          .includes(term),
      ),
    }))
    .filter((g) => g.ids.length);
  return (
    <section class="launcher ny-tools" aria-labelledby="ny-tools-title">
      <header class="ny-tools-head">
        <div class="ny-tools-search">
          <svg
            width="20"
            height="20"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.65"
            stroke-linecap="round"
            aria-hidden="true"
          >
            <circle cx="10.5" cy="10.5" r="6.5" />
            <path d="m16 16 4 4" />
          </svg>
          <input
            type="search"
            ref={search}
            aria-label="Найти инструмент"
            onKeyDown={(e) => {
              if (e.isComposing) return;
              if (e.key === 'Escape') query('');
              if (
                e.key === 'Enter' &&
                matched.length === 1 &&
                matched[0].ids.length === 1
              )
                navigate(matched[0].ids[0]);
            }}
            placeholder="Найти инструмент"
            value={q}
            onInput={(e) => query(e.currentTarget.value)}
          />
          {q && (
            <button
              class="ny-clear"
              aria-label="Очистить поиск"
              onClick={() => {
                query('');
                search.current?.focus();
              }}
            >
              <Icon name="x" size={17} />
            </button>
          )}
        </div>
      </header>
      <div class="ny-tools-groups">
        {matched.map((g) => (
          <section class="ny-tools-group" key={g.title}>
            <h2>{g.title}</h2>
            <div class="ny-launcher-grid">
              {g.ids.map((id) => (
                <button
                  key={id}
                  type="button"
                  aria-label={sections[id]}
                  onClick={() => navigate(id)}
                >
                  <span class="ny-tools-icon" aria-hidden="true">
                    <Icon name={icons[id]} size={20} />
                  </span>
                  <span class="ny-tools-copy">
                    <strong>{sections[id]}</strong>
                    <small class={term ? '' : 'ny-tool-hint'}>
                      {hints[id]}
                    </small>
                  </span>
                  <Icon name="caret-right" size={14} />
                </button>
              ))}
            </div>
          </section>
        ))}
      </div>
      {!matched.length && (
        <p class="ny-tools-empty" role="status">
          Ничего не найдено.
        </p>
      )}
    </section>
  );
}
export function Search({
  valid,
  navigate,
  d,
  edit,
  close,
}: {
  valid: string[];
  navigate: Navigate;
  d: Desk | null;
  edit: Edit;
  close: () => void;
}) {
  const [q, query] = useState('');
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
  const matches = (s: string) =>
    s.toLocaleLowerCase('ru').includes(q.trim().toLocaleLowerCase('ru'));
  const links = valid.filter(
    (k) =>
      matches(sections[k]) ||
      (k === 'achievements' &&
        matches('ачивки награды опыт олимп рейтинг лидерборд')) ||
      (k === 'calendar' && matches('Календарь посещаемости')),
  );
  const actions: [string, () => void][] = d
    ? [
        ['Новая задача', () => edit('task')],
        ['Отметить урок', () => navigate('calendar')],
        ['Записать оценку', () => edit('grade')],
      ]
    : [];
  const results =
    d?.records
      .filter(
        (r) =>
          r.kind !== 'assistant_profile' &&
          r.kind !== 'workshop' &&
          r.kind !== 'note' &&
          q.trim() &&
          matches(Object.values(r.data).join(' ')),
      )
      .slice(0, 12) ?? [];
  return (
    <Sheet title="Поиск и команды" close={close}>
      <input
        autoFocus
        ref={input}
        onKeyDown={step}
        type="search"
        aria-label="Поиск"
        placeholder="Раздел, действие или запись"
        value={q}
        onInput={(e) => query(e.currentTarget.value)}
      />
      <div class="menu-links" ref={list} onKeyDown={step}>
        {actions
          .filter(([label]) => matches(label))
          .map(([label, fn]) => (
            <button
              key={label}
              onClick={() => {
                close();
                fn();
              }}
            >
              <Icon name="plus" size={18} />
              {label}
            </button>
          ))}
        {links.map((k) => (
          <button key={k} onClick={() => navigate(k)}>
            <Icon name={icons[k]} size={18} />
            {sections[k]}
          </button>
        ))}
        {results.map((r) => (
          <button
            key={r.kind + r.id}
            onClick={() => {
              close();
              edit(r.kind, r.id);
            }}
          >
            {String(
              r.data.title ||
                r.data.text ||
                r.data.content ||
                titles[r.kind] ||
                r.kind,
            ).slice(0, 80)}
          </button>
        ))}
      </div>
      {!links.length &&
        !results.length &&
        !actions.some(([label]) => matches(label)) && <p>Совпадений нет.</p>}
    </Sheet>
  );
}
