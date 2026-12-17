import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { Core } from './Core';
import { Sheet } from './Sheet';
import { titles, type Desk } from './client';
import type { Edit } from './Desk';

export const sections: Record<string, string> = {
  desk: 'Сегодня',
  academy: 'Учёба',
  shay: 'ИИ',
  stats: 'Аналитика',
  tools: 'Инструменты',
  tasks: 'Задачи',
  chronos: 'Сценарии',
  transit: 'Дорога',
  ledger: 'Учёт времени',
  oracle: 'Уведомления',
  sanctum: 'Материалы и заметки',
  workshop: 'Настройки',
  admin: 'Управление',
};
const icons: Record<string, IconName> = {
  desk: 'sun',
  academy: 'book-open',
  shay: 'circle',
  stats: 'trend-up',
  tools: 'toolbox',
  tasks: 'check-square',
  chronos: 'git-branch',
  transit: 'map-pin',
  ledger: 'clock',
  oracle: 'bell',
  sanctum: 'book-bookmark',
  workshop: 'gear',
  admin: 'shield',
};
const hints: Record<string, string> = {
  chronos: 'Сравнить варианты учебного дня',
  transit: 'Рейсы и время выхода',
  ledger: 'Нагрузка и свободное время',
  tasks: 'Дедлайны и выполненные работы',
  sanctum: 'Заметки, файлы и поиск',
  oracle: 'Правила и напоминания',
  workshop: 'Оформление, доступ и данные',
};
const primary = ['desk', 'academy', 'shay', 'stats', 'tools'];
const groups = [
  ['Планирование', 'chronos', 'transit', 'ledger'],
  ['Учебные материалы', 'tasks', 'sanctum'],
  ['Приложение', 'oracle', 'workshop'],
];
type Navigate = (id: string) => void;
export function Dock({
  selected,
  navigate,
}: {
  selected: string;
  navigate: Navigate;
}) {
  const parent = primary.includes(selected)
    ? selected
    : selected === 'tasks' || selected === 'sanctum'
      ? 'academy'
      : 'tools';
  return (
    <nav class="rq-dock" aria-label="Основная навигация">
      {primary.map((id) => (
        <button
          key={id}
          aria-label={sections[id]}
          aria-current={parent === id ? 'page' : undefined}
          onClick={() => navigate(id)}
        >
          {id === 'shay' ? <Core /> : <Icon name={icons[id]} size={22} />}
          <span>{id === 'tools' ? 'Ещё' : sections[id]}</span>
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
  journal,
  valid,
  navigate,
  d,
  edit,
  close,
}: {
  journal: () => void;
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
        ['Отметить урок', journal],
        ['Записать оценку', () => edit('grade')],
      ]
    : [];
  const results =
    d?.records
      .filter(
        (r) =>
          r.kind !== 'assistant_profile' &&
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
