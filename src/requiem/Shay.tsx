import { AiUsage } from './AiUsage';
import { useDictation, messageLimit } from './useDictation';
import { Silk } from './Silk';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { useLayoutEffect, useEffect, useRef, useState } from 'preact/hooks';
import { api, apiResponse, hm, type Desk } from './client';
import { readEvents } from './stream';
import { Core } from './Core';
import type { Edit } from './Desk';
interface Call {
  name: string;
  proposal?: string;
  change?: unknown;
  plans?: {
    minutes: number;
    net: number | null;
    end: number | null;
    blocked: string[];
    unknown: string[];
    reasons: string[];
  }[];
}
interface Message {
  id: number;
  question: string;
  answer: string;
  tools: Call[];
}
export function Shay({
  initialQuestion, consumed,
  d,
  close,
  navigate,
  edit,
  reload,
}: {
  initialQuestion?:string; consumed?:()=>void;
  d: Desk;
  close?: () => void;
  navigate?: (id: string) => void;
  edit: Edit;
  reload: () => Promise<void>;
}) {
  const [items, set] = useState<Message[]>([]),
    [text, write] = useState(initialQuestion??''),
    [error, fail] = useState(''),
    [busy, work] = useState(false);
  useEffect(()=>{if(initialQuestion)consumed?.()},[initialQuestion]);
  const [partial, setPartial] = useState(''),
    [actions, setActions] = useState<string[]>([]);
  const [useHistory, setHistory] = useState(true),
    [attachment, attach] = useState<{ name: string; text: string } | null>(
      null,
    );
  const [applied, markApplied] = useState<string[]>([]);
  const [dialog, open] = useState<'name' | 'more' | 'usage' | null>(null);
  const [draft, rename] = useState('');
  const [saving, save] = useState(false);
  const [problem, report] = useState('');
  const [pending, send] = useState('');
  const [ready, loaded] = useState(false);
  const [copied, confirm] = useState<number | null>(null);
  const [away, scrolled] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const pin = useRef(true);
  const profile = d.records.find(
    (r) => r.kind === 'assistant_profile' && r.id === 'default',
  );
  const provider =
    d.records.find((r) => r.kind === 'chat_settings' && r.id === 'default')
      ?.data.provider ?? d.ai_models?.[0]?.provider;
  const name = String(profile?.data.name ?? 'Ассистент');
  function changeName() {
    rename(String(profile?.data.name ?? ''));
    report('');
    open('name');
  }
  async function persist(value: string | null) {
    if (saving) return;
    if (
      value !== null &&
      !/^[\p{L}\p{N}][\p{L}\p{M}\p{N} .’'_-]*$/u.test(value)
    ) {
      report(
        'Начни с буквы или цифры. Можно добавить пробел, точку, дефис или апостроф.',
      );
      return;
    }
    save(true);
    try {
      await api('changes', {
        username: d.username,
        changes: [
          {
            kind: 'assistant_profile',
            id: 'default',
            version: profile?.version ?? 0,
            data: value ? { name: value } : null,
          },
        ],
      });
      await reload();
      open(null);
    } catch (e) {
      report((e as Error).message);
    } finally {
      save(false);
    }
  }
  function bottom() {
    pin.current = true;
    scrolled(false);
    if (log.current) log.current.scrollTop = log.current.scrollHeight;
  }
  useLayoutEffect(() => {
    if (pin.current) bottom();
  }, [items, partial, busy, ready, error]);
  const field = useRef<HTMLTextAreaElement>(null);
  const voice = useDictation(text, write);
  const speaking = !!voice.status;
  const displayed = voice.preview || text;
  useEffect(() => {
    if (!close || !speaking) return;
    const wide = matchMedia('(min-width:1200px)');
    const hide = () => {
      if (!wide.matches) voice.cancel();
    };
    wide.addEventListener('change', hide);
    return () => wide.removeEventListener('change', hide);
  }, [speaking, close]);
  useLayoutEffect(() => {
    const el = field.current;
    if (!el) return;
    el.style.height = 'auto';
    el.style.height = Math.min(136, el.scrollHeight) + 'px';
    if (speaking) el.scrollTop = el.scrollHeight;
  }, [displayed, speaking]);
  useEffect(() => {
    const host = log.current?.closest<HTMLElement>('.rq-body');
    const view = window.visualViewport;
    if (!host || !view) return;
    const resize = () => {
      if (view.scale !== 1) return;
      host.style.setProperty('--chat-height', view.height + 'px');
      host.classList.toggle('typing', window.innerHeight - view.height > 120);
      if (pin.current) bottom();
    };
    resize();
    view.addEventListener('resize', resize);
    return () => {
      view.removeEventListener('resize', resize);
      host.classList.remove('typing');
      host.style.removeProperty('--chat-height');
    };
  }, []);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    let alive = true;
    api<Message[]>('ai/history')
      .then((x) => {
        if (alive) set((current) => [...x, ...current]);
      })
      .catch((e) => {
        if (alive) fail(e.message);
      })
      .finally(() => {
        if (alive) loaded(true);
      });
    return () => {
      alive = false;
      controller.current?.abort();
    };
  }, []);
  async function ask(question: string, retry = false) {
    if (speaking || !question.trim() || controller.current) return;
    voice.clear();
    pin.current = true;
    send(question);
    if (!retry) write('');
    work(true);
    setPartial('');
    setActions([]);
    fail('');
    const req = new AbortController();
    controller.current = req;
    try {
      const response = await apiResponse(
        'ai/ask',
        {
          text: question,
          stream: true,
          include_history: useHistory,
          attachment: retry ? '' : (attachment?.text ?? ''),
        },
        req.signal,
      );
      if (!response.body) throw Error('Браузер не вернул поток ответа');
      let complete = false;
      for await (const event of readEvents(response.body)) {
        if (event.type === 'error') throw Error(event.detail);
        if (event.type === 'delta') setPartial((s) => s + event.text);
        if (event.type === 'tool') {
          setPartial('');
          setActions((items) => [...items, event.name]);
        }
        if (event.type === 'complete') {
          complete = true;
          send('');
          set((s) => [
            ...s,
            {
              id: Date.now(),
              question,
              answer: event.answer,
              tools: event.tools,
            },
          ]);
          if (!retry) attach(null);
        }
      }
      if (!complete)
        throw Error(
          'Соединение прервалось до завершения ответа. Запрос сохранён в форме.',
        );
    } catch (e) {
      if (!retry) write(question);
      if (!req.signal.aborted) fail((e as Error).message);
    } finally {
      work(false);
      controller.current = null;
    }
  }
  async function attachText(file?: File) {
    if (!file) return;
    try {
      if (!/\.(txt|md|csv)$/i.test(file.name) || file.size > 24000)
        throw Error('Выбери текстовый файл до 6000 символов');
      const content = await file.text();
      if (!content.trim() || content.length > 6000)
        throw Error('Вложение должно содержать от 1 до 6000 символов');
      attach({ name: file.name, text: content });
      fail('');
    } catch (e) {
      fail((e as Error).message);
    }
  }
  return (
    <section class="ny-chat">
      <header class="nc-head">
        <button
          class="nc-name"
          aria-label="Изменить имя ассистента"
          aria-haspopup="dialog"
          disabled={speaking}
          onClick={changeName}
        >
          <Core state={busy ? 'thinking' : 'idle'} />
          <span>{name}</span>
          <Icon name="pencil-simple" size={16} />
        </button>
        <button
          aria-label="Параметры чата"
          disabled={speaking}
          onClick={() => open('more')}
        >
          <svg aria-hidden="true" width="23" height="22" fill="currentColor">
            {[4, 11.5, 19].map((x) => (
              <circle cx={x} cy="11" r="1.7" />
            ))}
          </svg>
        </button>
        {close && (
          <button aria-label="Закрыть панель" onClick={close}>
            <Icon name="x" size={20} />
          </button>
        )}
      </header>
      <div
        class="nc-log"
        ref={log}
        onScroll={(e) => {
          const el = e.currentTarget;
          pin.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
          scrolled(!pin.current);
        }}
      >
        {!items.length && !busy && ready && (
          <div class="nc-welcome">
            <div class="nc-art">
              <Silk />
              <svg viewBox="0 0 64 64" aria-hidden="true">
                <path
                  d="M32 1Q34 30 63 32Q34 34 32 63Q30 34 1 32Q30 30 32 1"
                  fill="currentColor"
                />
              </svg>
            </div>
            <h1>С чего начнём?</h1>
            <div class="ny-prompts">
              {[
                'Что у меня завтра?',
                'Где больше пропусков?',
                'Что сдавать первым?',
              ].map((q, i) => (
                <button
                  key={q}
                  disabled={speaking}
                  onClick={() => {
                    voice.clear();
                    write(q);
                    field.current?.focus();
                  }}
                >
                  <Icon
                    name={
                      i === 0
                        ? 'calendar'
                        : i === 1
                          ? 'trend-up'
                          : 'check-square'
                    }
                    size={18}
                  />
                  {q}
                </button>
              ))}
            </div>
            {provider === 'openrouter' && (
              <small class="nc-provider">
                Вопрос и нужные для ответа данные получат OpenRouter и выбранная
                им модель.
              </small>
            )}
          </div>
        )}
        {!ready && <p>Загружаю переписку…</p>}
        {items.map((i) => (
          <article key={i.id}>
            <div class="nc-question">{i.question}</div>
            <div class="nc-answer">{i.answer}</div>
            {i.tools.map((c) => (
              <details>
                <summary>{c.name}</summary>
                {c.plans?.map((plan) => (
                  <div class="rq-scenario">
                    <strong>
                      {plan.blocked.length
                        ? 'Ограничение стратегии'
                        : 'Расчёт Chronos'}
                    </strong>
                    <p>
                      Пропущено по сценарию {plan.minutes} мин · Окончание{' '}
                      {hm(plan.end)} · Чистая экономия{' '}
                      {plan.net === null
                        ? 'пока неизвестна'
                        : plan.net + ' мин'}
                    </p>
                    {[...plan.blocked, ...plan.unknown, ...plan.reasons]
                      .slice(0, 4)
                      .map((r) => (
                        <small>{r}</small>
                      ))}
                  </div>
                ))}
                {c.proposal && (
                  <>
                    <pre>{JSON.stringify(c.change, null, 2)}</pre>
                    <button
                      disabled={applied.includes(c.proposal)}
                      onClick={async () => {
                        try {
                          await api('ai/apply', { id: c.proposal });
                          markApplied((s) => [...s, c.proposal!]);
                          await reload();
                          fail('Изменение применено');
                        } catch (e) {
                          fail((e as Error).message);
                        }
                      }}
                    >
                      {applied.includes(c.proposal)
                        ? 'Применено'
                        : 'Подтвердить изменение'}
                    </button>
                  </>
                )}
              </details>
            ))}

            <div class="nc-actions">
              <button
                aria-label="Копировать ответ"
                onClick={async () => {
                  try {
                    await navigator.clipboard.writeText(i.answer);
                    confirm(i.id);
                  } catch {
                    fail('Копирование недоступно');
                  }
                }}
              >
                {copied === i.id ? (
                  <Icon name="check" size={18} />
                ) : (
                  <svg
                    width="18"
                    height="18"
                    viewBox="0 0 24 24"
                    fill="none"
                    stroke="currentColor"
                    stroke-width="1.6"
                  >
                    <rect x="8" y="8" width="13" height="13" rx="3" />
                    <path d="M15 5V4a2 2 0 0 0-2-2H5a3 3 0 0 0-3 3v8a2 2 0 0 0 2 2h1" />
                  </svg>
                )}
              </button>
              <button
                aria-label="Повторить вопрос"
                disabled={busy || speaking}
                onClick={() => ask(i.question, true)}
              >
                <Icon name="arrows-clockwise" size={18} />
              </button>
            </div>
          </article>
        ))}
        {busy && pending && (
          <article aria-busy="true">
            <div class="nc-question">{pending}</div>
            {!partial && (
              <small class="nc-thinking">
                {actions.length ? 'Проверяю данные…' : 'Думаю…'}
              </small>
            )}
            <div class="nc-answer">{partial}</div>
          </article>
        )}
      </div>
      <footer>
        {away && (
          <button
            class="nc-jump"
            aria-label="К последнему сообщению"
            onClick={bottom}
          >
            <Icon name="caret-down" size={18} />
          </button>
        )}
        {error && <p role="status">{error}</p>}
        {voice.notice && <p role="status">{voice.notice}</p>}
        {speaking && (
          <p role="status" class="nc-listening">
            <span aria-hidden="true">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <i key={i} style={{ animationDelay: -i * 0.18 + 's' }} />
              ))}
            </span>
            {voice.status === 'starting'
              ? 'Подключаю микрофон…'
              : voice.status === 'stopping'
                ? 'Распознаю…'
                : 'Слушаю…'}
          </p>
        )}
        {attachment && (
          <button
            class="nc-file"
            disabled={busy || speaking}
            onClick={() => attach(null)}
          >
            {attachment.name} <Icon name="x" size={16} />
          </button>
        )}
        <form
          class="nc-compose"
          data-recording={speaking}
          onSubmit={(e) => {
            e.preventDefault();
            void ask(text.trim());
          }}
        >
          <input
            type="file"
            ref={file}
            hidden
            accept=".txt,.md,.csv"
            onChange={(e) => {
              void attachText(e.currentTarget.files?.[0]);
              e.currentTarget.value = '';
            }}
          />
          <button
            type="button"
            disabled={busy}
            aria-label={
              speaking ? 'Отменить диктовку' : 'Прикрепить текстовый файл'
            }
            onClick={() => (speaking ? voice.cancel() : file.current?.click())}
          >
            <Icon name={speaking ? 'x' : 'plus'} size={23} />
          </button>
          <textarea
            rows={1}
            ref={field}
            aria-label="Запрос к ассистенту"
            value={displayed}
            readOnly={busy || speaking}
            maxLength={messageLimit}
            placeholder={speaking ? 'Говори…' : 'Сообщение…'}
            onInput={(e) => {
              voice.clear();
              write(e.currentTarget.value);
            }}
            onKeyDown={(e) => {
              if (
                e.key === 'Enter' &&
                !e.shiftKey &&
                !e.isComposing &&
                !busy &&
                (e.ctrlKey || e.metaKey || matchMedia('(pointer:fine)').matches)
              ) {
                e.preventDefault();
                void ask(text.trim());
              }
            }}
          />
          {!busy && (
            <button
              type="button"
              class="nc-mic"
              key="mic"
              aria-label={speaking ? 'Завершить диктовку' : 'Голосовой ввод'}
              title={
                speaking ? 'Завершить диктовку' : 'Голосовой ввод на русском'
              }
              disabled={
                voice.status === 'stopping' || voice.status === 'starting'
              }
              onClick={() => {
                if (speaking) return voice.stop();
                field.current?.blur();
                voice.start();
              }}
            >
              {speaking ? (
                <Icon name="check" size={22} />
              ) : (
                <svg
                  width="23"
                  height="23"
                  viewBox="0 0 24 24"
                  fill="none"
                  stroke="currentColor"
                  stroke-width="1.7"
                  stroke-linecap="round"
                  aria-hidden="true"
                >
                  <rect x="8.5" y="2" width="7" height="13" rx="3.5" />
                  <path d="M5 10.5V12a7 7 0 0 0 14 0v-1.5M12 19v3" />
                </svg>
              )}
            </button>
          )}
          {busy ? (
            <button
              type="button"
              key="stop"
              class="nc-send"
              aria-label="Остановить ответ"
              onClick={() => controller.current?.abort()}
            >
              <i />
            </button>
          ) : (
            <button
              key="send"
              class="nc-send"
              disabled={speaking || !text.trim() || !ready}
              aria-label="Спросить"
            >
              <Icon name="arrow-right" size={23} />
            </button>
          )}
        </form>
      </footer>
      {dialog === 'name' && (
        <Sheet
          title="Как меня называть?"
          close={() => {
            if (!saving) open(null);
          }}
        >
          <form
            class="nc-identity"
            onSubmit={(e) => {
              e.preventDefault();
              void persist(draft.trim());
            }}
          >
            <label>
              Имя ассистента
              <input
                value={draft}
                placeholder="Ассистент"
                maxLength={32}
                required
                onInput={(e) => rename(e.currentTarget.value)}
              />
            </label>
            <p>
              Имя сохранится только в твоём аккаунте и будет передаваться модели
              вместе с вопросом.
            </p>
            {problem && <p role="alert">{problem}</p>}
            <button class="primary" disabled={saving || !draft.trim()}>
              Сохранить имя
            </button>
            {profile && (
              <button
                type="button"
                disabled={saving}
                onClick={() => persist(null)}
              >
                Вернуть стандартное имя
              </button>
            )}
          </form>
        </Sheet>
      )}
      {dialog === 'usage' && (
        <Sheet title="Использование ИИ" close={() => open(null)}>
          <AiUsage />
        </Sheet>
      )}
      {dialog === 'more' && (
        <Sheet title="Параметры чата" close={() => open(null)}>
          <section class="ny-ai-menu" aria-label="Быстрые переходы">
            <h3>Быстрые переходы</h3>
            <div class="menu-links">
              <button onClick={() => open('usage')}>
                <Icon name="trend-up" size={19} /><span>Использование ИИ</span><Icon name="caret-right" size={15} />
              </button>
              {navigate && <button onClick={() => { open(null); navigate('stats'); }}>
                <Icon name="check-square" size={19} /><span>Учебная аналитика</span><Icon name="caret-right" size={15} />
              </button>}
              {navigate && <button onClick={() => { open(null); navigate('desk'); }}>
                <Icon name="calendar" size={19} /><span>Расписание</span><Icon name="caret-right" size={15} />
              </button>}
            </div>
          </section>
          <label class="check">
            <input
              type="checkbox"
              checked={useHistory}
              onChange={(e) => setHistory(e.currentTarget.checked)}
            />
            Учитывать три последних вопроса и ответа
          </label>
          <button
            onClick={() => {
              open(null);
              edit('chat_settings', 'default');
            }}
          >
            Модель и стиль
          </button>
          <details class="ny-ai-data">
            <summary>Какие данные передаются</summary>
          <p>
            Модель получает вопрос, выбранный контекст, вложение и результаты
            инструментов. Можно прикрепить TXT, MD или CSV до 6000 символов.
          </p>
          <p>
            При диктовке браузер может передавать звук своему сервису
            распознавания. NYX не сохраняет аудио. Текст останется в черновике
            до отправки.
          </p>
          </details>
        </Sheet>
      )}
    </section>
  );
}
