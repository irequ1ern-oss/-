import { TimeField } from './TimeField';
import { Icon } from '../ui/Icon';
import {
  departures,
  travelSetup,
  inboundConnection,
  nextConnection,
} from './HomeJourney';
import { panel } from './Panel';
import { rideAdvice } from './rideAdvice';
import { dayTrips, type Way } from './railPlan';
import { timeLabel } from './daily';
import { Panorama, ShiftJourney } from './Journey';
import { duration } from './HomeJourney';
import { toMinutes } from '../core/time';
import { useClock } from './useClock';
import { RouteLine, stopsFor } from './RouteLine';
import { CommuteSettings, DirectJourney, commute, firstExam } from './Commute';
import { DatePicker } from '../ui/DatePicker';
import { useEffect, useState } from 'preact/hooks';
import { api, download, hm, titles, words, type Desk } from './client';
import { type Edit } from './Desk';
const RailPass = panel(() => import('./RailPass').then((m) => m.RailPass));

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
  const placement = d.semester?.status === 'practice';
  const [picked, choose] = useState<Way>();
  const first = firstExam(d)?.start ?? d.lessons[0]?.start;
  const way =
    picked ??
    (first &&
    (d.date > clock.date ||
      (d.date === clock.date && clock.minutes < toMinutes(first)))
      ? 'in'
      : 'out');
  const [pickedPlan, setPlan] = useState<{ day: string; value: string }>();
  const changePlan = (value: string) => setPlan({ day: d.date, value });
  const advice =
    d.personal_rail && route.scheduled && !placement
      ? rideAdvice(
          d,
          way,
          clock,
          pickedPlan?.day === d.date ? pickedPlan.value : 'end',
        )
      : undefined;
  const personal = d.personal_rail
    ? (direction: Way) => (
        <RailPass
          key={d.date + direction}
          d={d}
          way={direction}
          edit={edit}
          reload={reload}
          configure={practice}
          reminders={reminders}
          advice={advice}
          choose={changePlan}
        />
      )
    : undefined;
  const leaving =
    personal && route.scheduled
      ? way === 'in'
        ? toCollege
        : home
      : toCollege != null && toCollege >= clock.minutes
        ? toCollege
        : home;
  const { access, cushion } = travelSetup(d);
  const hasDayTrips = !!advice?.board.all.length;
  const ride = advice?.pick;
  const dayLabel = d.date.slice(5).split('-').reverse().join('.');
  const exit = advice?.leave;
  const timed = exit != null && clock.date === d.date && exit <= clock.minutes;
  const summary = ride
    ? {
        leave: exit,
        origin: way === 'in',
        title:
          exit == null
            ? 'Электричка в город'
            : timed
              ? 'Пора выходить'
              : way === 'in'
                ? 'Выход из дома'
                : 'Выход из колледжа',
        value: hm(exit ?? ride.dep),
        detail:
          exit == null
            ? '№ ' + ride.number + ' · прибытие в ' + hm(ride.arr)
            : 'Выход в ' + hm(exit) + ' · рейс в ' + hm(ride.dep),
      }
    : {
        title: 'Расписание на день',
        value: dayLabel,
        detail:
          d.date < clock.date
            ? 'Прошедшая дата'
            : advice?.board.next
              ? 'С учётом дороги не успеть'
              : 'Больше отправлений нет',
      };
  const preset =
    personal &&
    route.scheduled &&
    leaving == null &&
    way === 'out' &&
    access + cushion > 0;
  const setup = !route.scheduled && typeof route.outbound !== 'number';
  const [expanded, toggle] = useState(setup);
  return (
    <div class="nt-panel v7-transit">
      {placement ? (
        <ShiftJourney
          d={d}
          reload={reload}
          configure={practice}
          personal={personal}
          add={(way) =>
            edit('trip', undefined, { date: d.date, direction: way })
          }
        />
      ) : (
        <>
          {advice && hasDayTrips ? (
            <Panorama day={d.date} {...summary} />
          ) : (
            <Panorama
              day={d.date}
              leave={leaving}
              title={
                preset
                  ? 'Выход из колледжа'
                  : route.scheduled
                    ? personal
                      ? 'Мои электрички'
                      : 'Расписание транспорта'
                    : 'Дорога домой'
              }
              value={
                preset
                  ? 'За ' + (access + cushion) + ' мин'
                  : route.scheduled
                    ? dayLabel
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
                  : preset
                    ? 'до отправления электрички'
                    : route.scheduled
                      ? personal
                        ? hasDayTrips
                          ? 'По расписанию на день'
                          : 'Нет сохранённых рейсов'
                        : 'Подбор рейсов к занятиям'
                      : typeof route.inbound === 'number'
                        ? 'До учёбы · ' + duration(route.inbound)
                        : 'Выбери способ расчёта'
              }
            />
          )}
          {personal && (
            <>
              <div class="sp-switch" role="group" aria-label="Направление">
                {(['in', 'out'] as const).map((v) => (
                  <button
                    type="button"
                    aria-pressed={way === v}
                    key={v}
                    onClick={() => choose(v)}
                  >
                    <Icon
                      name={v === 'in' ? 'book-bookmark' : 'door-open'}
                      size={18}
                    />
                    {v === 'in' ? (first ? 'На учёбу' : 'В город') : 'Домой'}
                  </button>
                ))}
              </div>
              {personal(way)}
            </>
          )}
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
            <ScheduledTransit
              d={d}
              edit={edit}
              run={run}
              reload={reload}
              way={personal ? way : undefined}
              releaseAt={advice?.release}
              chooseTime={changePlan}
              missed={
                !!advice &&
                (!ride ||
                  !!advice.late ||
                  (way === 'in' && advice.deadline == null))
              }
            />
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
      {((placement && (d.semester?.plan.rail || personal)) ||
        (personal && !route.scheduled)) && (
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
  way,
  releaseAt,
  chooseTime,
  missed,
}: {
  way?: Way;
  releaseAt?: number;
  chooseTime: (t: string) => void;
  missed: boolean;
  d: Desk;
  edit: Edit;
  run: Runner;
  reload: () => Promise<void>;
}) {
  const now = useClock();
  const [manual, set] = useState<string>();
  const end = d.lessons.at(-1)?.end;
  const release =
    (releaseAt == null ? manual : hm(releaseAt)) ??
    (d.date === now.date
      ? hm(Math.max(end ? toMinutes(end) : 0, now.minutes))
      : (end ?? '00:00'));
  // The day snapshot already contains these trips. A minute tick or time
  // picker change should not require another round trip to the API.
  const hasTrips = dayTrips(d).some((r) => !way || way === r.data.direction);
  const start = firstExam(d)?.start ?? d.lessons[0]?.start;
  const inbound =
    start && way !== 'out' && !missed
      ? inboundConnection(d, toMinutes(start))
      : null;
  const train =
    way === 'in' ? undefined : nextConnection(d, toMinutes(release));
  const fallback = train ? nextConnection(d, train.latest + 1) : undefined;
  return (
    <>
      {way !== 'in' && (!way || hasTrips) && (
        <label class="nt-time">
          Выйти не раньше
          <TimeField
            aria-label="Выход с учёбы"
            value={release}
            onChange={(e) =>
              releaseAt == null
                ? set(e.currentTarget.value || undefined)
                : chooseTime(e.currentTarget.value || 'end')
            }
          />
        </label>
      )}
      {!hasTrips ? (
        way ? null : (
          <p>Пока нет рейсов на эту дату.</p>
        )
      ) : way === 'in' ? (
        start &&
        !inbound &&
        !missed && <p>К началу занятий нет подходящего рейса.</p>
      ) : train ? (
        <RouteLine day={d.date} stops={stopsFor(d, train, toMinutes(release))}>
          <p>
            Выйти не позднее <b>{timeLabel(d.date, train.latest)}</b>
            {train.tight ? ' · запас до посадки минимальный' : ''}
          </p>
          {fallback ? (
            <small>
              Следующий рейс в {timeLabel(d.date, fallback.dep)}, прибытие в{' '}
              {timeLabel(d.date, fallback.arr)}.
            </small>
          ) : (
            <small>Это последний подходящий рейс в расписании.</small>
          )}
        </RouteLine>
      ) : (
        <p>В сохранённом расписании нет подходящих рейсов на это время.</p>
      )}
      {hasTrips && inbound && way !== 'out' && (
        <details class="nt-disclosure" open={way === 'in'}>
          <summary>
            {firstExam(d) ? 'На экзамен' : 'К первому уроку'} · рейс в{' '}
            {timeLabel(d.date, inbound.dep)}
          </summary>
          <p>
            {inbound.leave === null
              ? 'Укажи время от дома до станции, чтобы узнать время выхода.'
              : 'Из дома в ' +
                timeLabel(d.date, inbound.leave) +
                '.' +
                (commute(d).ready
                  ? ' Подъём в ' +
                    timeLabel(d.date, inbound.leave - commute(d).ready) +
                    '.'
                  : '')}{' '}
            Рейс № {inbound.number}, прибытие в {timeLabel(d.date, inbound.arr)}
            . На учёбе в {timeLabel(d.date, inbound.college)}.
          </p>
        </details>
      )}
      <button
        class="nt-action"
        onClick={() =>
          edit(
            'travel',
            'default',
            d.personal_rail?.defaults ?? {
              metro: 0,
              walk: 0,
              cushion: 0,
              boarding: 0,
              station: 'Остановка у места учёбы',
              destination: 'Остановка у дома',
            },
          )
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
    if (!d.transit_feed) return;
    const c = new AbortController();
    api<{ enabled: boolean; updated: string | null }>(
      'transit/source',
      undefined,
      c.signal,
    )
      .then((v) => {
        if (!c.signal.aborted) setSource(v);
      })
      .catch(() => {
        if (!c.signal.aborted) setSource(null);
      });
    return () => c.abort();
  }, [d.transit_feed, d.username, d.records]);
  return (
    <details class="nt-disclosure">
      <summary>
        {d.personal_rail ? 'Мои правки и импорт' : 'Рейсы и импорт'}
      </summary>
      <section class="rq-card">
        <h2>Импорт рейсов</h2>
        {source?.enabled && (
          <button
            onClick={() =>
              run(async () => {
                await api('transit/refresh', { username: d.username });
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
            : d.personal_rail?.timetable
              ? 'В файл попадут только твои правки и добавленные рейсы.'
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
                    await api('trips/import', {
                      ...batch,
                      username: d.username,
                    });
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
