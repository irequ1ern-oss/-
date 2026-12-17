import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { Sheet } from './Sheet';
import { titles, type Desk } from './client';
import type { Edit } from './Desk';

export const sections: Record<string, string> = {
  desk: 'Сегодня',
  journal: 'Журнал',
  calendar: 'Календарь',
  subjects: 'Дисциплины',
  shay: 'ИИ',
  stats: 'Аналитика',
  tools: 'Инструменты',
  tasks: 'Задачи',
  chronos: 'Сценарии',
  transit: 'Дорога',
  ledger: 'Учёт времени',
  oracle: 'Уведомления',
  workshop: 'Настройки',
  admin: 'Управление',
};
const icons: Record<string, IconName> = {
  desk: 'sun',
  journal: 'book-open',
  calendar: 'calendar-dots',
  subjects: 'book-bookmark',
  shay: 'circle',
  stats: 'trend-up',
  tools: 'toolbox',
  tasks: 'check-square',
  chronos: 'git-branch',
  transit: 'map-pin',
  ledger: 'clock',
  oracle: 'bell',
  workshop: 'gear',
  admin: 'shield',
};
const hints: Record<string, string> = {
  journal: 'Расписание и отметки по урокам',
  calendar: 'Заполненность журнала по датам',
  subjects: 'Цели, оценки и запас пропусков',
  chronos: 'Сравнить варианты учебного дня',
  transit: 'Рейсы и время выхода',
  ledger: 'Нагрузка и свободное время',
  tasks: 'Дедлайны и выполненные работы',
  oracle: 'Правила и напоминания',
  workshop: 'Оформление, доступ и данные',
};
const primary = ['desk', 'shay', 'stats', 'tools'];
const groups = [
  ['Занятия', 'journal', 'calendar', 'subjects'],
  ['Планирование', 'tasks', 'chronos', 'transit', 'ledger'],
  ['Приложение', 'oracle', 'workshop'],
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
export function Dock({
  selected,
  navigate,
}: {
  selected: string;
  navigate: Navigate;
}) {
  const parent = primary.includes(selected) ? selected : 'tools';
  return (
    <nav class="rq-dock" aria-label="Основная навигация">
      {primary.map((id) => (
        <button
          key={id}
          aria-label={sections[id]}
          aria-current={parent === id ? 'page' : undefined}
          onClick={() => navigate(id)}
        >
          {id === 'shay' ? (
            <AssistantMark />
          ) : (
            <>
              <Icon name={icons[id]} size={22} />
              <span>{id === 'tools' ? 'Ещё' : sections[id]}</span>
            </>
          )}
        </button>
      ))}
    </nav>
  );
}
export function Launcher({ navigate }: { navigate: Navigate }) {
  const [q, query] = useState('');
  const matched = groups
    .map(([title, ...ids]) => ({
      title,
      ids: ids.filter((id) =>
        (sections[id] + ' ' + (hints[id] ?? ''))
          .toLocaleLowerCase('ru')
          .includes(q.trim().toLocaleLowerCase('ru')),
      ),
    }))
    .filter((g) => g.ids.length);
  return (
    <section class="launcher">
      <h1>Инструменты</h1>
      <input
        type="search"
        aria-label="Найти инструмент"
        placeholder="Найти инструмент"
        value={q}
        onInput={(e) => query(e.currentTarget.value)}
      />
      {matched.map((g) => (
        <section key={g.title}>
          <h2>{g.title}</h2>
          <div>
            {g.ids.map((id) => (
              <button
                key={id}
                aria-label={sections[id]}
                onClick={() => navigate(id)}
              >
                <Icon name={icons[id]} size={24} />
                <span>
                  {sections[id]}
                  <small>{hints[id]}</small>
                </span>
                <Icon name="caret-right" size={15} />
              </button>
            ))}
          </div>
        </section>
      ))}
      {!matched.length && <p>Ничего не найдено.</p>}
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
  const matches = (s: string) =>
    s.toLocaleLowerCase('ru').includes(q.trim().toLocaleLowerCase('ru'));
  const links = valid.filter((k) => matches(sections[k]));
  const actions: [string, () => void][] = d
    ? [
        ['Новая задача', () => edit('task')],
        ['Отметить урок', () => navigate('journal')],
        ['Записать оценку', () => edit('grade')],
      ]
    : [];
  const results =
    d?.records
      .filter(
        (r) =>
          r.kind !== 'assistant_profile' &&
          r.kind !== 'note' &&
          q.trim() &&
          matches(Object.values(r.data).join(' ')),
      )
      .slice(0, 12) ?? [];
  return (
    <Sheet title="Поиск и команды" close={close}>
      <input
        autoFocus
        type="search"
        aria-label="Поиск"
        placeholder="Раздел, действие или запись"
        value={q}
        onInput={(e) => query(e.currentTarget.value)}
      />
      <div class="menu-links">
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
