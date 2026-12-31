import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import type { IconName } from '../ui/iconData';
import { type Desk, type Entry, api, download, titles } from './client';
import type { Edit } from './Desk';
import { attempts } from './progress';
import { Sheet } from './Sheet';
import {
  displayDay,
  lessonLink,
  noteTask,
  recordDay,
  recordText,
  recordTitle,
  rowsFor,
} from './entries';

export type CollectionProps = {
  d: Desk;
  edit: Edit;
  reload: () => Promise<void>;
};
type Navigation = {
  lesson?: (day: string, start: string, subject: string) => void;
  subject?: (id: string) => void;
};
const marks: Record<string, IconName> = {
  note: 'notepad',
  grade: 'graduation-cap',
  rule: 'bell',
  teacher: 'chalkboard-teacher',
  observation: 'pencil-simple',
  term: 'calendar',
  makeup: 'arrow-u-up-left',
  critical: 'flag',
  trip: 'map-pin',
  memory: 'sparkle',
  ledger: 'clock',
  strategy: 'compass-tool',
  pulse: 'heartbeat',
};

export function SearchBox({
  value,
  change,
  label,
}: {
  value: string;
  change: (s: string) => void;
  label: string;
}) {
  return (
    <div class="bk-search">
      <svg
        viewBox="0 0 24 24"
        width="21"
        height="21"
        stroke="currentColor"
        stroke-width="1.7"
        fill="none"
        aria-hidden="true"
      >
        <circle cx="10" cy="10" r="7" />
        <path d="M15 15l6 6" stroke-linecap="round" />
      </svg>
      <input
        type="search"
        autoComplete="off"
        aria-label={label}
        placeholder="Поиск…"
        value={value}
        onInput={(e) => change(e.currentTarget.value)}
      />
      {value && (
        <button
          type="button"
          aria-label="Очистить поиск"
          onClick={(e) => {
            change('');
            e.currentTarget.parentElement?.querySelector('input')?.focus();
          }}
        >
          <Icon name="x" size={16} />
        </button>
      )}
    </div>
  );
}

function Details({
  row,
  d,
  edit,
  reload,
  close,
  lesson,
  subject,
}: CollectionProps & Navigation & { row: Entry; close: () => void }) {
  const { kind, data } = row;
  const [confirm, ask] = useState(false),
    [busy, wait] = useState(false),
    [error, fail] = useState('');
  const [removed, mark] = useState(false);
  const title = recordTitle(row);
  const link = String(data.link || '');
  const id = String(data.subject || '');
  const course = d.subjects[id];
  const anchor = lessonLink(data.lesson);
  const day = displayDay(anchor?.day ?? recordDay(row), d.today);
  async function remove() {
    if (busy) return;
    wait(true);
    fail('');
    let done = removed;
    try {
      if (!done) {
        await api('changes', {
          username: d.username,
          changes: [{ kind, id: row.id, version: row.version, data: null }],
        });
        done = true;
        mark(true);
      }
      await reload();
      close();
    } catch (e) {
      fail(done ? 'Запись удалена. Обнови список.' : (e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <Sheet
      title={confirm ? 'Удалить запись?' : titles[kind]}
      close={() => {
        if (!busy) close();
      }}
    >
      <div class="bk-reader">
        <small>{[course?.short, day].filter(Boolean).join(' · ')}</small>
        <h3>{title}</h3>
        {confirm ? (
          <>
            {!removed && (
              <p>
                Запись исчезнет из твоего аккаунта. Отменить удаление нельзя.
                {kind==='grade'&&!!attempts(data).length&&' История исправлений тоже будет удалена.'}
                {kind==='grade'&&!!data.work&&' Сама работа останется.'}
              </p>
            )}
            {error && <p role="alert">{error}</p>}
            <div class="bk-duo">
              {!removed && (
                <button
                  disabled={busy}
                  onClick={() => {
                    ask(false);
                    fail('');
                  }}
                >
                  Отмена
                </button>
              )}
              <button class="bk-danger" disabled={busy} onClick={remove}>
                {busy ? 'Подожди…' : removed ? 'Обновить список' : 'Удалить'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div class="bk-duo">
              <button
                onClick={() => {
                  close();
                  edit(kind, row.id);
                }}
              >
                <Icon name="pencil-simple" size={18} />
                Изменить
              </button>
              {kind==='grade'&&!!data.work&&<button onClick={()=>{close();edit('task',String(data.work))}}>
                <Icon name="book-open" size={17}/>К работе
              </button>}
              {kind === 'note' && (
                <button
                  onClick={() => {
                    close();
                    edit('task', undefined, noteTask(data, d.today));
                  }}
                >
                  <Icon name="plus" size={17} />В задачи
                </button>
              )}
            </div>
            {kind === 'note' && data.text && <p class="bk-text">{data.text}</p>}
            {kind === 'note' && /^(https?|obsidian):\/\//i.test(link) && (
              <a href={link} target="_blank" rel="noopener noreferrer">
                <Icon name="arrow-square-out" size={18} />
                Открыть ссылку
              </a>
            )}
            {anchor && lesson && course && (
              <button
                onClick={() => {
                  close();
                  lesson(anchor.day, anchor.start, id);
                }}
              >
                <Icon name="calendar" size={19} />К уроку ·{' '}
                {displayDay(anchor.day, d.today)} в {anchor.start}
              </button>
            )}
            {course && subject && d.stats.some((s) => s.subject === id) && (
              <button
                onClick={() => {
                  close();
                  subject(id);
                }}
              >
                <Icon name="book-open" size={19} />К предмету · {course.short}
              </button>
            )}
            {kind === 'note' && (
              <button
                onClick={() =>
                  download(
                    'NYX-' + row.id + '.md',
                    ['# ' + title, data.text, link]
                      .filter(Boolean)
                      .join('\n\n'),
                    'text/markdown;charset=utf-8',
                  )
                }
              >
                <Icon name="note" size={19} />
                Сохранить в Markdown
              </button>
            )}
            <button class="bk-danger" onClick={() => ask(true)}>
              <Icon name="trash" size={18} />
              Удалить запись
            </button>
          </>
        )}
      </div>
    </Sheet>
  );
}

export function RecordList({
  rows,
  limit = 20,
  ...props
}: CollectionProps & Navigation & { rows: Entry[]; limit?: number }) {
  const [count, expand] = useState(limit);
  const [selected, open] = useState<Entry>();
  const { d, edit } = props;
  return (
    <div class="bk-list">
      {rows.slice(0, count).map((r) => {
        const course = d.subjects[String(r.data.subject)];
        const detail = recordText(r);
        const note = r.kind === 'note';
        const name = recordTitle(r);
        const origin = lessonLink(r.data.lesson);
        const day = origin?.day ?? recordDay(r);
        return (
          <div
            class="bk-row"
            key={r.kind + '.' + r.id}
            data-kind={r.kind}
            data-score={r.data.grade}
          >
            <button
              class="bk-item"
              onClick={() => (note ? open(r) : edit(r.kind, r.id))}
            >
              {!note && (
                <span class="bk-mark">
                  {r.kind === 'grade' ? (
                    r.data.grade
                  ) : (
                    <Icon name={marks[r.kind] || 'scroll'} size={19} />
                  )}
                </span>
              )}
              <span class="bk-body">
                <span class="bk-line">
                  <small>
                    {note ? (
                      <>
                        <Icon name={origin ? 'calendar' : 'note'} size={15} />
                        {course?.short || 'Без предмета'}
                        {origin ? ' · ' + origin.start : ''}
                      </>
                    ) : r.kind === 'grade' ? (
                      course?.short
                    ) : (
                      titles[r.kind]
                    )}
                  </small>
                  <time dateTime={day}>{displayDay(day, d.today)}</time>
                </span>
                <strong>{name}</strong>
                {r.kind==='grade'&&!!attempts(r.data).length&&<span class="bk-detail">Исправлено · {[...attempts(r.data).map(a=>a.grade),r.data.grade].join(' → ')}</span>}
                {detail && <span class="bk-detail">{detail}</span>}
              </span>
            </button>
            <button
              class="bk-extra"
              onClick={() => open(r)}
              aria-label={'Действия · ' + name}
              aria-haspopup="dialog"
            >
              <svg
                width="20"
                height="18"
                viewBox="0 0 20 18"
                fill="currentColor"
                aria-hidden="true"
              >
                {[3, 10, 17].map((x) => (
                  <circle key={x} cx={x} cy="9" r="1.65" />
                ))}
              </svg>
            </button>
          </div>
        );
      })}
      {count < rows.length && (
        <button class="bk-more" onClick={() => expand(count + limit)}>
          Показать ещё · {rows.length - count}
          <Icon name="caret-down" size={16} />
        </button>
      )}
      {selected && (
        <Details {...props} row={selected} close={() => open(undefined)} />
      )}
    </div>
  );
}

export function ArchiveList({
  kinds,
  ...props
}: CollectionProps & { kinds: string[] }) {
  const [query, change] = useState('');
  const all = rowsFor(props.d, kinds);
  const list = query ? rowsFor(props.d, kinds, query) : all;
  return (
    <section class="bk-archive">
      <div class="bk-add">
        {kinds
          .filter((k) => !['decision', 'layout'].includes(k))
          .map((k) => (
            <button
              key={k}
              onClick={() =>
                props.edit(
                  k,
                  ['travel', 'chat_settings'].includes(k)
                    ? 'default'
                    : undefined,
                )
              }
            >
              <Icon name="plus" size={16} />
              {k === 'rule' ? 'Новое правило' : titles[k]}
            </button>
          ))}
      </div>
      {(all.length > 4 || query) && (
        <SearchBox value={query} change={change} label="Найти запись" />
      )}
      <RecordList rows={list} {...props} />
      {!list.length && (
        <p role="status">
          {query
            ? 'Ничего не найдено'
            : kinds[0] === 'rule'
              ? 'Можно настроить напоминание о выходе, сроках или занятиях.'
              : 'Здесь пока нет записей.'}
        </p>
      )}
    </section>
  );
}
