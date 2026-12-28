import { TimeField } from './TimeField';
import { Icon } from '../ui/Icon';
import { departures } from './HomeJourney';
import { timeLabel } from './daily';
import { Panorama, ShiftJourney } from './Journey';
import { duration } from './HomeJourney';
import { toMinutes } from '../core/time';
import { useClock } from './useClock';
import { RouteLine, stopsFor } from './RouteLine';
import { CommuteSettings, DirectJourney, commute } from './Commute';
import { DatePicker } from '../ui/DatePicker';
import { useEffect, useState } from 'preact/hooks';
import {
  api,
  download,
  hm,
  titles,
  words,
  type Desk,
  type Plan,
} from './client';
import { type Edit } from './Desk';
export type Runner = (fn: () => Promise<void>) => void;
export function ArchiveList({
  d,
  kinds,
  edit,
  run,
  reload,
}: {
  d: Desk;
  kinds: string[];
  edit: Edit;
  run: Runner;
  reload: () => Promise<void>;
}) {
  const [query, set] = useState(''),
    [pending, ask] = useState('');
  const rows = d.records.filter(
    (r) =>
      kinds.includes(r.kind) &&
      Object.values(r.data)
        .join(' ')
        .toLowerCase()
        .includes(query.trim().toLowerCase()),
  );
  return (
    <section class="rq-card">
      <div class="inline">
        {kinds
          .filter((k) => !['decision', 'layout'].includes(k))
          .map((k) => (
            <button
              onClick={() =>
                edit(
                  k,
                  ['travel', 'chat_settings'].includes(k)
                    ? 'default'
                    : undefined,
                )
              }
            >
              + {k === 'rule' ? 'Новое правило' : titles[k]}
            </button>
          ))}
      </div>
      {(rows.length > 4 || query) && (
        <input
          class="search"
          aria-label="Поиск записей"
          placeholder="Найти запись…"
          value={query}
          onInput={(e) => set(e.currentTarget.value)}
        />
      )}
      {rows.map((r) => (
        <div class="rq-record" key={r.kind + r.id}>
          <button class="text-btn" onClick={() => edit(r.kind, r.id)}>
            <small>
              {titles[r.kind]} · {String(r.data.date ?? r.updated.slice(0, 10))}
            </small>
            <b>
              {String(
                r.data.title ??
                  r.data.number ??
                  r.data.teacher ??
                  r.data.station ??
                  words[String(r.data.category)] ??
                  r.data.subject ??
                  r.kind,
              )}
            </b>
            <span>
              {[
                d.subjects[String(r.data.subject)]?.short,
                r.data.grade,
                r.data.departure &&
                  String(r.data.departure) + ' – ' + r.data.arrival,
                r.data.text,
                r.data.note,
                r.data.due,
                r.data.outcome && words[String(r.data.outcome)],
              ]
                .filter(Boolean)
                .join(' · ')
                .slice(0, 170)}
            </span>
          </button>
          {r.kind === 'note' && (
            <button
              onClick={() =>
                download(
                  'note.md',
                  '# ' + r.data.title + '\n\n' + r.data.text,
                  'text/markdown',
                )
              }
            >
              .md
            </button>
          )}
          {r.kind === 'task' && (
            <button
              onClick={() =>
                run(async () => {
                  await api('changes', {
                    username: d.username,
                    changes: [
                      {
                        kind: r.kind,
                        id: r.id,
                        version: r.version,
                        data: { ...r.data, done: !r.data.done },
                      },
                    ],
                  });
                  await reload();
                })
              }
            >
              {r.data.done ? 'Открыть' : 'Готово'}
            </button>
          )}
          <button
            aria-label="Удалить запись"
            onClick={() => {
              if (pending !== r.id) {
                ask(r.id);
                return;
              }
              run(async () => {
                await api('changes', {
                  username: d.username,
                  changes: [
                    { kind: r.kind, id: r.id, version: r.version, data: null },
                  ],
                });
                ask('');
                await reload();
              });
            }}
          >
            {pending === r.id ? 'Подтвердить удаление' : '×'}
          </button>
        </div>
      ))}
      {rows.length === 0 && (
        <p>
          {query
            ? 'Ничего не найдено'
            : kinds[0] === 'rule'
              ? 'Выбери, когда напоминать о выходе, сроках или занятиях.'
              : 'Записей пока нет.'}
        </p>
      )}
    </section>
  );
}
export function Transit({
  select,
  practice,
  reminders,
  d,
  edit,
  run,
  reload,
}: {
  select: (date: string) => void;
  practice: () => void;
  reminders: () => void;
  d: Desk;
  edit: Edit;
  run: Runner;
  reload: () => Promise<void>;
}) {
  const route = commute(d);
  const clock = useClock();
  const { toCollege, home } = departures(d, clock);
  const leaving =
    toCollege != null && toCollege >= clock.minutes ? toCollege : home;
  const placement = d.semester?.status === 'practice';
  const setup = !route.scheduled && typeof route.outbound !== 'number';
  const [expanded, toggle] = useState(setup);
  return (
    <div class="nt-panel v7-transit">
      {placement ? (
        <ShiftJourney
          d={d}
          reload={reload}
          configure={practice}
          add={(way) =>
            edit('trip', undefined, { date: d.date, direction: way })
          }
        />
      ) : (
        <>
          <Panorama
            day={d.date}
            leave={leaving}
            title={route.scheduled ? 'Расписание транспорта' : 'Дорога домой'}
            value={
              route.scheduled
                ? d.date.slice(5).split('-').reverse().join('.')
                : typeof route.outbound === 'number'
                  ? duration(route.outbound)
                  : 'Твой маршрут'
            }
            detail={
              leaving != null &&
              d.date === clock.date &&
              leaving >= clock.minutes
                ? (leaving === toCollege ? 'Из дома в ' : 'Домой в ') +
                  timeLabel(d.date, leaving)
                : route.scheduled
                  ? 'Подбор рейсов к занятиям'
                  : typeof route.inbound === 'number'
                    ? 'До учёбы · ' + duration(route.inbound)
                    : 'Выбери способ расчёта'
            }
          />
          {d.semester?.upcoming?.[0] && (
            <button
              class="v7-cross sp-next"
              onClick={() => select(d.semester!.upcoming![0])}
            >
              <Icon name="factory" size={20} />
              На практику ·{' '}
              {d.semester.upcoming[0].slice(5).split('-').reverse().join('.')}
              <Icon name="caret-right" size={15} />
            </button>
          )}
          {route.scheduled ? (
            <ScheduledTransit d={d} edit={edit} run={run} reload={reload} />
          ) : (
            <DirectJourney d={d} />
          )}
          <details
            class="nt-disclosure"
            open={expanded}
            onToggle={(e) => toggle(e.currentTarget.open)}
          >
            <summary>{setup ? 'Настроить маршрут' : 'Способ расчёта'}</summary>
            <CommuteSettings d={d} reload={reload} />
          </details>
        </>
      )}
      {placement && d.semester?.plan.rail && (
        <TripLibrary d={d} edit={edit} run={run} reload={reload} />
      )}
      {placement && (
        <button class="v7-cross" onClick={practice}>
          <Icon name="factory" size={20} />
          Настроить практику
          <Icon name="caret-right" size={15} />
        </button>
      )}
      <button class="v7-cross" onClick={reminders}>
        <Icon name="bell" size={20} />
        Напоминания о выходе
        <Icon name="caret-right" size={15} />
      </button>
    </div>
  );
}
function ScheduledTransit({
  d,
  edit,
  run,
  reload,
}: {
  d: Desk;
  edit: Edit;
  run: Runner;
  reload: () => Promise<void>;
}) {
  const now = useClock();
  const [manual, set] = useState<string>();
  const end = d.lessons.at(-1)?.end;
  const release =
    manual ??
    (d.date === now.date
      ? hm(Math.max(end ? toMinutes(end) : 0, now.minutes))
      : (end ?? '00:00'));
  const [failed, fail] = useState(false),
    [retry, again] = useState(0);
  const [result, show] = useState<{
    train: Plan['train'];
    later: Plan['train'];
    delta: number | null;
    cutoff: number | null;
    fallback: Plan['train'];
    after_cutoff: number | null;
    inbound: {
      number: string;
      dep: number;
      arr: number;
      college: number;
      leave: number | null;
    } | null;
  } | null>(null);
  useEffect(() => {
    const c = new AbortController();
    show(null);
    fail(false);
    api<typeof result>(
      'transit?day=' + d.date + '&release=' + release,
      undefined,
      c.signal,
    )
      .then((v) => {
        if (!c.signal.aborted) show(v);
      })
      .catch(() => {
        if (!c.signal.aborted) fail(true);
      });
    return () => c.abort();
  }, [release, d, retry]);
  const train = result?.train;
  return (
    <>
      <label class="nt-time">
        Выйти не раньше
        <TimeField
          aria-label="Выход с учёбы"
          value={release}
          onChange={(e) => set(e.currentTarget.value || undefined)}
        />
      </label>
      {failed ? (
        <p role="alert">
          Не удалось загрузить рейсы.{' '}
          <button onClick={() => again(retry + 1)}>Повторить</button>
        </p>
      ) : !result ? (
        <p role="status">Подбираю рейс…</p>
      ) : train ? (
        <RouteLine day={d.date} stops={stopsFor(d, train, toMinutes(release))}>
          <p>
            Выйти не позднее <b>{timeLabel(d.date, train.latest)}</b>
            {train.tight ? ' · запас до посадки минимальный' : ''}
          </p>
          {result.fallback ? (
            <small>
              Следующий рейс в {timeLabel(d.date, result.fallback.dep)},
              прибытие в {timeLabel(d.date, result.fallback.arr)}.
            </small>
          ) : (
            <small>Это последний подходящий рейс в расписании.</small>
          )}
        </RouteLine>
      ) : (
        <p>В сохранённом расписании нет подходящих рейсов на это время.</p>
      )}
      {result?.inbound && (
        <details class="nt-disclosure">
          <summary>К первому уроку · рейс в {hm(result.inbound.dep)}</summary>
          <p>
            {result.inbound.leave === null
              ? 'Укажи время до посадки, чтобы узнать время выхода.'
              : 'Из дома в ' +
                timeLabel(d.date, result.inbound.leave) +
                '.' +
                (commute(d).ready
                  ? ' Подъём в ' +
                    timeLabel(d.date, result.inbound.leave - commute(d).ready) +
                    '.'
                  : '')}{' '}
            Рейс № {result.inbound.number}, прибытие в {hm(result.inbound.arr)}.
            На учёбе в {hm(result.inbound.college)}.
          </p>
        </details>
      )}
      <button
        class="nt-action"
        onClick={() =>
          edit('travel', 'default', {
            metro: 0,
            walk: 0,
            cushion: 0,
            boarding: 0,
            station: 'Остановка у места учёбы',
            destination: 'Остановка у дома',
          })
        }
      >
        Настроить пересадки
      </button>
      <TripLibrary d={d} edit={edit} run={run} reload={reload} />
    </>
  );
}
export function Journal({ run }: { run: Runner }) {
  const [items, set] = useState<
    { id: number; at: string; action: string; detail: unknown }[]
  >([]);
  useEffect(() => {
    run(async () => set(await api('audit')));
  }, []);
  return (
    <section class="rq-card">
      <h2>Журнал решений и действий</h2>
      <button
        onClick={() =>
          download('blackbox.json', JSON.stringify(items, null, 2))
        }
      >
        Скачать JSON
      </button>
      {items.map((i) => (
        <details>
          <summary>
            {i.at.slice(0, 16).replace('T', ' ')} UTC · {i.action}
          </summary>
          <pre>{JSON.stringify(i.detail, null, 2)}</pre>
        </details>
      ))}
    </section>
  );
}
export function RulePreview({ d, run }: { d: Desk; run: Runner }) {
  const [at, time] = useState(d.date + 'T05:40'),
    [msg, say] = useState('');
  return (
    <section class="rq-card">
      <h2>Проверить правило</h2>
      <div class="inline">
        <DatePicker
          label="Дата проверки правила"
          value={at.slice(0, 10)}
          onChange={(v) => time(v + 'T' + (at.slice(11) || '05:40'))}
        />
        <label>
          Время МСК
          <TimeField
            aria-label="Тестовое время МСК"
            value={at.slice(11)}
            onChange={(e) =>
              time(at.slice(0, 10) + 'T' + e.currentTarget.value)
            }
          />
        </label>
      </div>
      {d.records
        .filter((r) => r.kind === 'rule')
        .map((r) => (
          <button
            onClick={() =>
              run(async () => {
                const v = await api<{ message: string | null }>('oracle/test', {
                  id: r.id,
                  at,
                });
                say(v.message ?? 'В это время условия не выполнены');
              })
            }
          >
            {String(r.data.title)}
          </button>
        ))}
      {msg && <p>{msg}</p>}
    </section>
  );
}

export function AdminCatalog({
  run,
  owner,
  reload,
}: {
  run: Runner;
  owner: boolean;
  reload: () => Promise<void>;
}) {
  type Item = {
    id: string;
    short: string;
    full: string;
    teacher: string;
    version: number;
  };
  const empty: Item = { id: '', short: '', full: '', teacher: '', version: 0 };
  const [items, list] = useState<Item[]>([]),
    [form, set] = useState<Item>(empty),
    [confirm, ask] = useState(false),
    [msg, say] = useState('');
  async function load() {
    list(await api('catalog'));
  }
  useEffect(() => {
    run(load);
  }, []);
  return (
    <section class="rq-card">
      <h2>Дисциплины и преподаватели группы</h2>
      <select
        aria-label="Дисциплина группы"
        value={items.some((i) => i.id === form.id) ? form.id : ''}
        onChange={(e) => {
          set(items.find((i) => i.id === e.currentTarget.value) ?? empty);
          ask(false);
        }}
      >
        <option value="">Новый предмет</option>
        {items.map((i) => (
          <option value={i.id}>{i.short}</option>
        ))}
      </select>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!confirm) {
            ask(true);
            return;
          }
          run(async () => {
            await api('catalog', form);
            await load();
            set({ ...form, version: form.version + 1 });
            ask(false);
            say('Карточка сохранена для группы');
            await reload();
          });
        }}
      >
        {(['id', 'short', 'full', 'teacher'] as const).map((k) => (
          <label>
            {
              {
                id: 'Идентификатор',
                short: 'Кратко',
                full: 'Полное название',
                teacher: 'Преподаватель',
              }[k]
            }
            <input
              readOnly={k === 'teacher' && !owner}
              required={k !== 'teacher'}
              disabled={k === 'id' && items.some((i) => i.id === form.id)}
              value={form[k]}
              onInput={(e) => {
                set({ ...form, [k]: e.currentTarget.value });
                ask(false);
              }}
            />
          </label>
        ))}
        <button>
          {confirm
            ? 'Подтвердить изменение для группы'
            : 'Сохранить для группы'}
        </button>
      </form>
      {msg && <p>{msg}</p>}
    </section>
  );
}

function TripLibrary({
  d,
  edit,
  run,
  reload,
}: {
  d: Desk;
  edit: Edit;
  run: Runner;
  reload: () => Promise<void>;
}) {
  const [source, setSource] = useState<{
    enabled: boolean;
    updated: string | null;
  } | null>(null);
  useEffect(() => {
    run(async () => setSource(await api('transit/source')));
  }, [d]);
  return (
    <details class="nt-disclosure">
      <summary>Рейсы и импорт</summary>
      <section class="rq-card">
        <h2>Импорт рейсов</h2>
        {source?.enabled && (
          <button
            onClick={() =>
              run(async () => {
                await api('transit/refresh', {});
                await reload();
              })
            }
          >
            Обновить из источника
          </button>
        )}
        <small>
          {source?.updated
            ? 'Последнее обновление источника · ' + source.updated
            : 'Подключено ручное расписание'}
        </small>
        <p>
          Файл JSON с массивом рейсов. Дата и направление указываются для
          каждого рейса.
        </p>
        <div class="inline">
          <button
            onClick={() =>
              download(
                'trips.json',
                JSON.stringify(
                  d.records.filter((r) => r.kind === 'trip').map((r) => r.data),
                  null,
                  2,
                ),
              )
            }
          >
            Экспорт рейсов
          </button>
          <label class="file">
            Выбрать JSON
            <input
              type="file"
              accept=".json"
              onChange={(e) => {
                const f = e.currentTarget.files?.[0];
                if (f)
                  run(async () => {
                    if (f.size > 500000) throw Error('Слишком большой файл');
                    const data = JSON.parse(await f.text());
                    const batch = Array.isArray(data) ? { trips: data } : data;
                    if (!Array.isArray(batch?.trips) || !batch.trips.length)
                      throw Error('Нужен непустой список рейсов');
                    await api('trips/import', batch);
                    await reload();
                  });
              }}
            />
          </label>
        </div>
        <small>
          Поля файла — date, direction (out / in), number, departure, arrival,
          overnight. Импорт обновляет совпадающий номер на ту же дату и
          направление.
        </small>
      </section>
      <ArchiveList
        d={d}
        kinds={['trip']}
        edit={edit}
        run={run}
        reload={reload}
      />
    </details>
  );
}
