import { commute, showJourney } from './Commute';
import { TimeField } from './TimeField';
import { useEffect, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { haptic } from '../ui/haptics';
import { api, ApiError, download, type Desk } from './client';
import { addDays } from '../core/time';
import { Sheet } from './Sheet';
import { ToolArt } from './ToolArt';

type Options = {
  changes: boolean;
  classes: boolean;
  departures: boolean;
  quiet: boolean;
  lead: number;
  start: string;
  end: string;
};
type Settings = { username: string; version: number; options: Options };
type Device = { username: string; public_key: string | null; bound: boolean };
const topics = [
  ['changes', 'swap', 'Замены и отмены', 'При изменении расписания'],
  ['classes', 'calendar-dots', 'Занятия', 'Пары, экзамены и практика'],
  [
    'departures',
    'map-pin',
    'Время выхода',
    'Сборы, выход и отправление электрички',
  ],
] as const;

async function deviceInfo(signal: AbortSignal) {
  const [config, sub] = await Promise.all([
    api<Device>('push/config', undefined, signal),
    'serviceWorker' in navigator
      ? navigator.serviceWorker
          .getRegistration('/account/')
          .then((r) => r?.pushManager?.getSubscription())
          .catch(() => null)
      : null,
  ]);
  return { config, sub: config.bound ? (sub ?? null) : null };
}

function DeviceAlerts({ username }: { username: string }) {
  const [device, set] = useState<Device>();
  const [sub, link] = useState<PushSubscription | null>(null);
  const [busy, work] = useState(false),
    [msg, say] = useState(''),
    [error, fail] = useState('');
  const [count, again] = useState(0);
  const supported =
    'PushManager' in window &&
    'Notification' in window &&
    'serviceWorker' in navigator &&
    window.isSecureContext;
  useEffect(() => {
    const c = new AbortController();
    deviceInfo(c.signal)
      .then((result) => {
        if (c.signal.aborted) return;
        if (result.config.username !== username)
          throw Error('Аккаунт изменился. Обнови страницу.');
        set(result.config);
        link(result.sub);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [username, count]);
  async function act(test = false) {
    if (!device || busy) return;
    work(true);
    fail('');
    say('');
    try {
      if (sub) {
        if (test) {
          await api('push/test', { endpoint: sub.endpoint, username });
          say('Проверка в очереди. Жди уведомление от NYX на этом устройстве.');
        } else {
          await api('push/unsubscribe', { endpoint: sub.endpoint });
          link(null);
          await sub.unsubscribe().catch(() => false);
          say('События останутся в NYX.');
        }
      } else {
        if (!device.public_key || !supported) return;
        // The permission prompt must stay inside the user's tap.
        if ((await Notification.requestPermission()) !== 'granted')
          throw Error('Разреши уведомления для NYX в настройках браузера.');
        const reg = await navigator.serviceWorker.register(
          '/account/worker.js',
          { scope: '/account/' },
        );
        await navigator.serviceWorker.ready;
        const existing = await reg.pushManager.getSubscription();
        const next =
          existing ??
          (await reg.pushManager.subscribe({
            userVisibleOnly: true,
            applicationServerKey: device.public_key,
          }));
        try {
          await api('push/subscribe', {
            username,
            endpoint: next.endpoint,
            keys: next.toJSON().keys,
          });
        } catch (e) {
          if (!existing) await next.unsubscribe().catch(() => false);
          throw e;
        }
        link(next);
        say('Устройство подключено до выхода из аккаунта.');
      }
      haptic('medium');
    } catch (e) {
      fail(
        e instanceof DOMException
          ? 'Не удалось подключить устройство. Проверь разрешения браузера и доступ к сети.'
          : (e as Error).message,
      );
    } finally {
      work(false);
    }
  }
  return (
    <section class="nx-device" data-on={!!sub}>
      <div class="nx-banner">
        <ToolArt id="oracle" />
        <small>На устройстве</small>
        <h2>{sub ? 'Подключено' : !device ? 'Уведомления' : 'Только в NYX'}</h2>
        {device?.public_key && supported && (
          <button onClick={() => act()} disabled={busy}>
            {busy ? 'Подожди…' : sub ? 'Отключить' : 'Включить push'}
          </button>
        )}
        {!device && !error && <span role="status">Проверяю…</span>}
      </div>
      {device && !device.public_key && (
        <p>
          Доставка на устройство пока недоступна. Напоминания появятся во
          вкладке «Получено».
        </p>
      )}
      {device?.public_key && !supported && (
        <p>
          Этот браузер не поддерживает push. На iPhone открой NYX с домашнего
          экрана.
        </p>
      )}
      {sub && (
        <button class="nx-test" onClick={() => act(true)} disabled={busy}>
          <Icon name="bell" size={18} />
          Проверить доставку
        </button>
      )}
      {error && (
        <p role="alert">
          {error}{' '}
          {!device && (
            <button
              onClick={() => {
                fail('');
                again((n) => n + 1);
              }}
            >
              Повторить
            </button>
          )}
        </p>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
function CalendarCopy({
  d,
  saved,
  disabled,
}: {
  d: Desk;
  saved: Settings;
  disabled: boolean;
}) {
  const [pending, wait] = useState(false),
    [note, say] = useState(''),
    [error, fail] = useState('');
  const from = d.date < d.today ? d.today : d.date;
  const start =
    d.semester && from > d.semester.last && from < d.semester.first
      ? d.semester.first
      : from;
  const short = (value: string) =>
    value.slice(5).split('-').reverse().join('.');
  async function save() {
    if (pending || disabled) return;
    wait(true);
    say('');
    fail('');
    try {
      const { username, version } = saved;
      const result = await api<{
        data: string | null;
        events: number;
        alarms: number;
      }>('oracle/calendar', { username, version, start });
      if (!result.data)
        return say(
          'На эти даты нет событий с известным временем. Проверь расписание и время смены.',
        );
      download(
        'NYX-' + start + '.ics',
        result.data,
        'text/calendar;charset=utf-8',
      );
      say(
        'Событий в файле · ' +
          result.events +
          '. Напоминаний · ' +
          result.alarms +
          '. Открой файл в календаре и проверь оповещения.',
      );
    } catch (e) {
      fail((e as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section class="nx-copy">
      <button disabled={pending || disabled} onClick={save}>
        <Icon name="calendar-plus" size={22} />
        <span>
          {pending ? 'Готовлю файл…' : 'Скачать для календаря'}
          <small>
            {short(start)} – {short(addDays(start, 6))} · .ics
          </small>
        </span>
        <Icon name="caret-right" size={15} />
      </button>
      <p class="nx-note">
        Если сервер спит, push может опоздать. Календарь напомнит без связи с
        NYX. Замены после скачивания в файл не попадут.
      </p>
      {note && <p role="status">{note}</p>}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}
export function PushControl({ d, refresh }: { d: Desk; refresh?: () => Promise<void> }) {
  const username = d.username;
  const [saved, set] = useState<Settings>();
  const [busy, work] = useState(false),
    [err, fail] = useState('');
  const [count, retry] = useState(0);
  const [edit, show] = useState<{ start: string; end: string }>();
  useEffect(() => {
    const c = new AbortController();
    api<Settings>('oracle/settings', undefined, c.signal)
      .then((data) => {
        if (c.signal.aborted) return;
        if (data.username !== username)
          throw Error('Аккаунт изменился. Обнови страницу.');
        set(data);
      })
      .catch((e) => {
        if (!c.signal.aborted) fail(e.message);
      });
    return () => c.abort();
  }, [username, count]);
  async function save(change: Partial<Options>) {
    if (!saved || busy) return;
    work(true);
    fail('');
    try {
      const next = await api<Settings>('oracle/settings', {
        ...saved,
        options: { ...saved.options, ...change },
      });
      set(next);
      if (refresh) void refresh().catch(() => fail('Настройки сохранены. Обнови страницу для пересчёта маршрута.'));
      show(undefined);
      haptic();
    } catch (e) {
      fail((e as Error).message);
      if (e instanceof ApiError && e.status === 409) {
        show(undefined);
        set(undefined);
      }
    } finally {
      work(false);
    }
  }
  const o = saved?.options;
  const road = showJourney(d);
  const rail = !!d.semester?.plan.rail || commute(d).scheduled;
  return (
    <div class="nx-preferences">
      <DeviceAlerts username={username} />
      <div>
        <h3>О чём напомнить</h3>
        {!o && !err && <p role="status">Загружаю настройки…</p>}
        {o && (
          <div class="pf-list">
            {topics
              .filter(([id]) => id !== 'departures' || road)
              .map(([id, icon, label, detail]) => (
                <label key={id}>
                  <Icon name={icon} size={20} />
                  <span>
                    {label}
                    <small>
                      {id === 'departures' && !d.personal_rail
                        ? rail
                          ? 'Сборы, выход и отправление рейса'
                          : 'Сборы и время выхода'
                        : detail}
                    </small>
                  </span>
                  <input
                    type="checkbox"
                    role="switch"
                    aria-label={label}
                    disabled={busy}
                    checked={o[id]}
                    onChange={(e) => {
                      const state = e.currentTarget.checked;
                      e.currentTarget.checked = o[id];
                      void save({ [id]: state });
                    }}
                  />
                </label>
              ))}
            {((road && o.departures) || o.classes) && (
              <label>
                <Icon name="clock-countdown" size={20} />
                <span>Заранее</span>
                <select
                  disabled={busy}
                  value={o.lead}
                  aria-label="За сколько напомнить"
                  onChange={(e) => {
                    const lead = Number(e.currentTarget.value);
                    e.currentTarget.value = String(o.lead);
                    void save({ lead });
                  }}
                >
                  {[5, 10, 15, 30, 60].map((n) => (
                    <option key={n} value={n}>
                      За {n} мин
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              <Icon name="moon-stars" size={20} />
              <span>Тихие часы</span>
              <input
                type="checkbox"
                role="switch"
                aria-label="Тихие часы"
                disabled={busy}
                checked={o.quiet}
                onChange={(e) => {
                  const quiet = e.currentTarget.checked;
                  e.currentTarget.checked = o.quiet;
                  void save({ quiet });
                }}
              />
            </label>
            {o.quiet && (
              <button
                disabled={busy}
                onClick={() => show({ start: o.start, end: o.end })}
              >
                <span>Не беспокоить</span>
                <b>
                  {o.start} – {o.end}
                </b>
                <Icon name="caret-right" size={14} />
              </button>
            )}
          </div>
        )}
        {err && !edit && (
          <p role="alert">
            {err}{' '}
            <button
              onClick={() => {
                fail('');
                retry((n) => n + 1);
              }}
            >
              Обновить
            </button>
          </p>
        )}
        <p class="nx-note">
          {road && o?.departures && (
            <>
              Напомню о подъёме, если сборы занимают больше {o.lead} мин.{' '}
              {rail && <>Об отправлении — за {Math.min(o.lead, 10)} мин. </>}
            </>
          )}
          По московскому времени. Эти параметры действуют на всех твоих
          устройствах. Свои напоминания настраиваются отдельно.
        </p>
        {saved && (o?.classes || (road && o?.departures)) && (
          <CalendarCopy
            key={saved.version}
            d={d}
            saved={saved}
            disabled={busy}
          />
        )}
      </div>
      {edit && (
        <Sheet
          title="Тихие часы"
          close={() => {
            show(undefined);
            fail('');
          }}
        >
          <form
            class="nx-editor"
            onSubmit={(e) => {
              e.preventDefault();
              void save(edit);
            }}
          >
            <label>
              С
              <TimeField
                required
                value={edit.start}
                onInput={(e) => show({ ...edit, start: e.currentTarget.value })}
              />
            </label>
            <label>
              До
              <TimeField
                required
                value={edit.end}
                onInput={(e) => show({ ...edit, end: e.currentTarget.value })}
              />
            </label>
            {err && <p role="alert">{err}</p>}
            <button class="primary" disabled={busy}>
              Сохранить
            </button>
          </form>
        </Sheet>
      )}
    </div>
  );
}
