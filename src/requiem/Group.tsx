import { useSwipe } from '../ui/swipe';
import { useEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { DatePicker } from '../ui/DatePicker';
import { Sheet } from './Sheet';
import { api } from './client';
import { addDays, moscowClock } from '../core/time';
import { useClock } from './useClock';

export type Topic = 'question' | 'assignment' | 'lesson';
export type Card = {
  topic: Topic;
  subject?: string | null;
  day?: string | null;
  start?: string | null;
  title?: string | null;
  room?: string | null;
  solved?: boolean;
};
type Section =
  | Topic
  | 'saved'
  | 'all'
  | 'answers'
  | 'announcement'
  | 'poll'
  | 'file';
export type View = { section: Section; parent?: number; text?: string };
type Slot = { start: string; end: string; title: string; room?: string | null };
export type Result = Partial<Card> & {
  id: number;
  posted: string;
  text: string;
  author: string;
  replies: number;
  saved: boolean;
  origin?: Card;
  file?: { name: string };
};
export const sections = {
  all: 'Поиск',
  question: 'Вопросы',
  assignment: 'Задания',
  lesson: 'Пары',
  saved: 'Закладки',
  announcement: 'Объявления',
  poll: 'Опросы',
  file: 'Файлы',
  answers: 'Ответы',
};
const names = {
  question: 'Вопрос группе',
  assignment: 'Задание',
  lesson: 'Пара',
};
const icons = {
  question: 'users-three',
  assignment: 'notepad',
  lesson: 'calendar-dots',
} as const;
const presentDay = (day: string) =>
  new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'short',
    timeZone: 'UTC',
    year:
      day.slice(0, 4) !== moscowClock().date.slice(0, 4)
        ? 'numeric'
        : undefined,
  });
export function describeCard(c: Card) {
  if (c.topic === 'question')
    return c.solved ? 'Вопрос решён' : 'Вопрос группе';
  if (c.topic === 'assignment') return 'Сдать до ' + presentDay(c.day!);
  return [c.title, presentDay(c.day!), c.start, c.room && 'каб. ' + c.room]
    .filter(Boolean)
    .join(' · ');
}

export function Tabs({
  view,
  open,
}: {
  view: View | null;
  open: (v: View | null) => void;
}) {
  const swipe = useSwipe();
  const selection = view?.section;
  return (
    <nav class="gr-tabs" {...swipe} aria-label="Разделы чата">
      <button aria-pressed={!view} onClick={() => open(null)}>
        Беседа
      </button>
      {(['question', 'assignment', 'lesson'] as const).map((section) => (
        <button
          key={section}
          aria-pressed={section === selection}
          onClick={() => open({ section })}
        >
          {sections[section]}
        </button>
      ))}
    </nav>
  );
}

export function Collection({
  view,
  user,
  visit,
  compose,
  reply,
  refresh,
  close,
  hasTask,
  task,
  calendar,
  resolve,
  solved,
}: {
  view: View;
  user: string;
  visit: (id: number) => void;
  compose: (topic: Topic) => void;
  reply: () => void;
  refresh: string;
  close: () => void;
  hasTask: (id: number) => boolean;
  task: (item: Pick<Result, 'id' | 'text' | 'day' | 'origin'>) => void;
  calendar: (
    day: string,
    start: string,
    subject?: string | null,
    title?: string | null,
  ) => void;
  resolve?: () => void;
  solved?: boolean;
}) {
  const [query, search] = useState('');
  const [result, set] = useState<Result[]>([]);
  const [before, more] = useState<number | undefined>();
  const [extra, enable] = useState(false);
  const [busy, load] = useState(true);
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
  const [activeOnly, filter] = useState(false);
  const section = view.section;
  const scroll = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    load(true);
    fail('');
    const delay = window.setTimeout(
      async () => {
        try {
          const data = await api<{
            items: Result[];
            username: string;
            more: boolean;
          }>(
            'room/find',
            {
              username: user,
              section,
              parent: view.parent,
              text: query,
              before,
              open_only: activeOnly,
            },
            controller.signal,
          );
          if (controller.signal.aborted) return;
          if (data.username !== user) {
            window.dispatchEvent(new Event('session-ended'));
            return;
          }
          set((prev) =>
            before
              ? [...prev.filter((r) => r.id >= before), ...data.items]
              : data.items,
          );
          enable(data.more);
        } catch (e) {
          if (!controller.signal.aborted) fail((e as Error).message);
        } finally {
          if (!controller.signal.aborted) load(false);
        }
      },
      query ? 185 : 0,
    );
    return () => {
      window.clearTimeout(delay);
      controller.abort();
    };
  }, [section, view.parent, user, query, before, attempt, activeOnly, refresh]);
  function reset() {
    scroll.current?.scrollTo(0, 0);
    set([]);
    enable(false);
    more(undefined);
  }
  const action =
    section === 'assignment'
      ? 'Дать задание'
      : section === 'question'
        ? 'Задать вопрос'
        : section === 'lesson'
          ? 'Обсудить пару'
          : null;
  const hint = {
    question: 'Спроси группу о занятиях или сдаче работ.',
    assignment:
      'Здесь появятся задания со сроками. Их можно добавить в личные задачи.',
    saved:
      'Нажми на сообщение и выбери «В закладки». Закладки видишь только ты.',
    lesson:
      'Прикрепи пару из расписания. Любой участник сможет открыть этот день.',
    all: 'Пока нет сообщений.',
    answers: 'Пока нет ответов.',
    announcement: 'Здесь появятся объявления от администраторов.',
    poll: 'Чтобы создать опрос, нажми «+» в беседе.',
    file: 'Здесь будут фотографии и документы группы.',
  };
  return (
    <section class="gr-board" aria-label={sections[section]}>
      <div class="gr-controls">
        <header>
          <h2>{sections[section]}</h2>
          <button aria-label="Вернуться к беседе" onClick={close}>
            <Icon name="x" size={18} />
          </button>
        </header>
        {view.text && <p>{view.text.slice(0, 150)}</p>}
        <div class="gr-input">
          <SearchGlyph />
          <input
            type="search"
            maxLength={120}
            value={query}
            autoFocus={section === 'all'}
            aria-label="Поиск по переписке"
            placeholder="Текст, предмет или автор…"
            onInput={(e) => {
              reset();
              search(e.currentTarget.value);
            }}
          />
        </div>
        {section === 'question' && (
          <button
            class="gr-toggle"
            aria-pressed={activeOnly}
            onClick={() => {
              reset();
              filter(!activeOnly);
            }}
          >
            <Icon name={activeOnly ? 'check-circle' : 'circle'} size={18} />
            Только открытые
          </button>
        )}
      </div>
      <div class="gr-items" ref={scroll} aria-busy={busy}>
        {result.map((r) => (
          <article class="gr-result" key={r.id}>
            <button
              class="gr-item"
              data-topic={r.topic}
              onClick={() => visit(r.id)}
            >
              <span>
                <b dir="auto">{r.author}</b>
                {!!r.saved && <Icon name="book-bookmark" size={15} />}
                <time>
                  {new Date(r.posted).toLocaleString('ru-RU', {
                    day: 'numeric',
                    month: 'short',
                    hour: '2-digit',
                    minute: '2-digit',
                    timeZone: 'Europe/Moscow',
                  })}
                </time>
              </span>
              {r.topic && <small>{describeCard(r as Card)}</small>}
              {r.file && <small>{r.file.name}</small>}
              <strong dir="auto">{r.text}</strong>
              {r.replies > 0 && <em>Ответы · {r.replies}</em>}
            </button>
            {r.topic === 'assignment' && (
              <button class="gr-direct" onClick={() => task(r)}>
                <Icon
                  name={hasTask(r.id) ? 'check-circle' : 'plus'}
                  size={17}
                />
                {hasTask(r.id) ? 'В моих задачах' : 'В мои задачи'}
              </button>
            )}
            {r.topic === 'lesson' && r.day && r.start && (
              <button
                class="gr-direct"
                onClick={() =>
                  calendar(r.day!, r.start!, r.origin?.subject, r.title)
                }
              >
                <Icon name="calendar" size={17} />В журнал
              </button>
            )}
          </article>
        ))}
        {busy ? (
          <p role="status">Ищу сообщения…</p>
        ) : error ? (
          <div role="alert">
            {error}
            <button onClick={() => retry(attempt + 1)}>Повторить</button>
          </div>
        ) : extra ? (
          <button onClick={() => more(result.at(-1)?.id)}>Показать ещё</button>
        ) : (
          !result.length && (
            <div class="gr-blank">
              <Icon
                name={section === 'saved' ? 'book-bookmark' : 'moon-stars'}
                size={40}
              />
              <p>
                {query
                  ? 'Ничего не найдено. Попробуй другое слово.'
                  : activeOnly
                    ? 'Нет открытых вопросов.'
                    : hint[section]}
              </p>
            </div>
          )
        )}
      </div>
      {action && (
        <button class="gr-primary" onClick={() => compose(section as Topic)}>
          <Icon name="plus" size={18} />
          {action}
        </button>
      )}
      {section === 'answers' && (
        <div class="gr-thread">
          <button class="gr-primary" onClick={reply}>
            <Icon name="arrow-u-up-left" size={18} />
            Ответить
          </button>
          {resolve && (
            <button onClick={resolve} class="gr-primary">
              <Icon name="check-circle" size={18} />
              {solved ? 'Открыть заново' : 'Вопрос решён'}
            </button>
          )}
        </div>
      )}
    </section>
  );
}

export function SearchGlyph() {
  return (
    <svg
      viewBox="0 0 24 24"
      width="21"
      height="21"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.85"
      strokeLinecap="round"
      aria-hidden="true"
    >
      <circle cx="10.6" cy="10.6" r="7.5" />
      <path d="m16 16 5 5" />
    </svg>
  );
}

export function AddCard({
  user,
  extra,
  thread,
  mode,
  initial,
  attach,
  close,
}: {
  user: string;
  mode: Topic | 'choose';
  thread?: boolean;
  extra?: import('preact').ComponentChildren;
  initial?: string;
  attach: (card: Card) => void;
  close: () => void;
}) {
  const { date: today } = useClock();
  const [topic, pick] = useState(mode);
  const [day, change] = useState(
    mode === 'assignment' ? addDays(today, 1) : initial || today,
  );
  const [slots, show] = useState<Slot[] | null>(null);
  const [error, fail] = useState('');
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if (topic !== 'lesson') return;
    const c = new AbortController();
    show(null);
    fail('');
    api<{ slots: Slot[]; username: string }>(
      'room/lessons?day=' + day,
      undefined,
      c.signal,
    )
      .then((data) => {
        if (c.signal.aborted) return;
        if (data.username === user) show(data.slots);
        else window.dispatchEvent(new Event('session-ended'));
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [day, user, topic, attempt]);
  return (
    <Sheet
      title={topic === 'choose' ? 'Написать группе' : names[topic]}
      close={close}
    >
      <div class="gr-attach">
        {topic === 'choose' ? (
          <>
            {(Object.keys(names) as Topic[])
              .filter((t) => !thread || t !== 'lesson')
              .map((t) => (
                <button
                  key={t}
                  onClick={() => {
                    if (t === 'question') {
                      attach({ topic: t });
                      return;
                    }
                    change(
                      t === 'assignment' ? addDays(today, 1) : initial || today,
                    );
                    pick(t);
                  }}
                >
                  <i>
                    <Icon name={icons[t]} size={23} />
                  </i>
                  <span>
                    {names[t]}
                    <small>
                      {t === 'question'
                        ? 'Собрать ответы и отметить решение'
                        : t === 'assignment'
                          ? 'Указать срок сдачи'
                          : 'Приложить пару из расписания'}
                    </small>
                  </span>
                  <Icon name="caret-right" size={16} />
                </button>
              ))}
            {extra}
          </>
        ) : (
          <>
            <div>
              <DatePicker
                label={topic === 'lesson' ? 'Учебная дата' : 'Срок сдачи'}
                value={day}
                min="2000-01-01"
                max="2100-12-31"
                onChange={(v) => {
                  if (day !== v) {
                    show(null);
                    change(v);
                  }
                }}
              />
            </div>
            {topic === 'lesson' ? (
              error ? (
                <p role="alert">
                  {error}
                  <button onClick={() => retry(attempt + 1)}>Повторить</button>
                </p>
              ) : slots === null ? (
                <p role="status">Загружаю расписание…</p>
              ) : slots.length ? (
                slots.map((s) => (
                  <button
                    key={s.start}
                    onClick={() =>
                      attach({
                        topic: 'lesson',
                        day,
                        start: s.start,
                        title: s.title,
                        room: s.room,
                      })
                    }
                  >
                    <b>{s.start}</b>
                    <span>
                      {s.title}
                      <small>
                        {s.room ? 'Каб. ' + s.room : 'Кабинет не указан'}
                      </small>
                    </span>
                    <Icon name="plus" size={18} />
                  </button>
                ))
              ) : (
                <p>Пар на эту дату нет. Выбери другой день.</p>
              )
            ) : (
              <button
                class="gr-primary"
                onClick={() => attach({ topic: 'assignment', day })}
              >
                Добавить срок
              </button>
            )}
          </>
        )}
        <p>
          Перед отправкой ты сможешь добавить текст. Личные отметки и задачи
          останутся у тебя.
        </p>
      </div>
    </Sheet>
  );
}
