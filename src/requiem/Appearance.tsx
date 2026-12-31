import { useSwipe } from '../ui/swipe';
import { showJourney } from './Commute';
import { haptic, setTouch, touchEnabled } from '../ui/haptics';
import { useState, useLayoutEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, type Entry, type Desk, type Identity } from './client';
import { Offline } from './Offline';
import { ToolArt } from './ToolArt';

export type SettingsDraft = {
  user: string;
  version: number;
  hints: boolean;
  smart: boolean;
  tasks: boolean;
  motion: boolean;
  days: number;
};

function PracticeArt() {
  return (
    <svg class="nt-etching" viewBox="0 0 160 96" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="nx-factory" x1="0" x2=".28" y1="0" y2="1">
          <stop stop-color="#ffe2c4" />
          <stop offset=".52" stop-color="#e5998b" />
          <stop offset="1" stop-color="#884464" />
        </linearGradient>
      </defs>
      <g
        transform="rotate(-22 82 48)"
        stroke="#ffcebd"
        stroke-width=".6"
        opacity=".37"
      >
        <ellipse cx="82" cy="48" rx="78" ry="25" />
        <ellipse cx="82" cy="48" rx="88" ry="32" />
      </g>
      <g
        transform="translate(40 14)"
        fill="url(#nx-factory)"
        stroke="#ffdfc7"
        stroke-width="1.5"
        stroke-linejoin="round"
      >
        <path d="M56 48 59 9h12l2 39Z" />
        <path d="M57 9V5h16v4Z" />
        <path d="M5 67V37l23-15v15l23-15v15h26v30Z" />
        <path
          d="M11 45h11v10H11zM29 45h11v10H29zM48 45h11v10H48zM65 45h6v10h-6z"
          fill="#733450"
        />
        <path d="M3 67h76M60 17h11M60 22h11" />
      </g>
      <path
        d="M52 13q1 10 9 10-8 1-9 10-1-9-9-10 8 0 9-10M130 32q1 6 6 6-5 1-6 7-1-6-6-7 5 0 6-6"
        fill="#ffefdb"
        class="nt-glint"
      />
    </svg>
  );
}

export function Settings({
  u,
  d,
  entry,
  draft,
  feature,
  reload,
  navigate,
  canAdmin,
  back,
  backLabel,
}: {
  u: Identity;
  d: Desk;
  entry?: Entry;
  draft: { current: SettingsDraft | null };
  feature: (key: 'route' | 'practice') => void;
  reload: () => Promise<void>;
  back: () => void;
  backLabel: string;
  navigate: (k: string) => void;
  canAdmin: boolean;
}) {
  const swipeBack = useSwipe(back, true);
  const defaults: SettingsDraft = {
    user: u.username,
    version: entry?.version ?? 0,
    smart: Boolean(entry?.data.model_hints ?? d.model_hints_default),
    hints: entry?.data.daily_hints !== false,
    days: Number(entry?.data.stats_days ?? 28),
    tasks: !!entry?.data.workload_lab,
    motion: !!entry?.data.reduced_motion,
  };
  // Only keep an unsaved draft while this account is mounted, never across sessions.
  const [prefs, setPrefs] = useState<SettingsDraft | null>(() =>
    draft.current?.user === u.username &&
    draft.current.version === defaults.version
      ? draft.current
      : null,
  );
  const { smart, hints, days, tasks, motion } = prefs ?? defaults;
  const [touch, toggleTouch] = useState(touchEnabled);
  const [busy, work] = useState(false),
    [message, say] = useState('');
  const dirty =
    days !== defaults.days ||
    motion !== defaults.motion ||
    hints !== defaults.hints ||
    smart !== defaults.smart ||
    tasks !== defaults.tasks;
  function change(patch: Partial<SettingsDraft>) {
    const updated = { ...(prefs ?? defaults), ...patch };
    setPrefs(updated);
    say('');
  }
  useLayoutEffect(() => {
    draft.current = dirty ? prefs : null;
  }, [dirty, prefs]);
  useLayoutEffect(() => {
    const root = document.documentElement;
    root.classList.toggle('nx-preview-still', motion);
    return () => root.classList.remove('nx-preview-still');
  }, [motion]);
  async function save() {
    if (busy || !dirty) return;
    work(true);
    say('');
    try {
      await api('changes', {
        username: u.username,
        changes: [
          {
            kind: 'workshop',
            id: 'default',
            version: entry?.version ?? 0,
            data: {
              ...entry?.data,
              daily_hints: hints,
              model_hints: smart,
              stats_days: days,
              workload_lab: tasks,
              reduced_motion: motion,
            },
          },
        ],
      });
      await reload();
      draft.current = null;
      setPrefs(null);
      haptic('medium');
      say('Настройки сохранены');
    } catch (e) {
      say((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <section class="pf-page nx-settings">
      <div class="pf-title" {...swipeBack}>
        <button class="ny-up" aria-label={backLabel} onClick={back}>
          <Icon name="caret-left" size={19} />
        </button>
        <h1>Настройки</h1>
      </div>
      <div class="settings-top">
        <button
          class="nx-identity"
          aria-label="Мой профиль"
          onClick={() => navigate('profile')}
        >
          <span>
            <small>@{u.username}</small>
            <b>
              Мой профиль <Icon name="caret-right" size={16} />
            </b>
          </span>
          <svg viewBox="0 0 170 100" aria-hidden="true">
            <defs>
              <linearGradient id="nx-orb" x1="0" x2=".28" y1="0" y2="1">
                <stop stop-color="#fff5e3" />
                <stop offset=".42" stop-color="#ffaabe" />
                <stop offset="1" stop-color="#aa416f" />
              </linearGradient>
              <radialGradient id="nx-glow">
                <stop stop-color="#fe729e" stop-opacity=".73" />
                <stop offset="1" stop-color="#f954bf" stop-opacity="0" />
              </radialGradient>
            </defs>
            <circle cx="106" cy="50" r="65" fill="url(#nx-glow)" />
            <g
              transform="rotate(-23 106 50)"
              fill="none"
              stroke="#ffe0bf"
              stroke-width=".6"
            >
              <ellipse cx="106" cy="50" rx="72" ry="15" opacity=".38" />
              <ellipse
                cx="106"
                cy="50"
                rx="50"
                ry="35"
                stroke-dasharray="1 3"
                opacity=".82"
              />
              <circle cx="106" cy="50" r="25" fill="url(#nx-orb)" />
              <path d="M34 50a72 15 0 0 0 144 0" stroke-width="1.3" />
              <circle cx="56" cy="60.8" r="2" fill="#fff5de" />
            </g>
            <g class="nx-spark" fill="#fff2dc">
              <path d="M135 9Q135 21 146 22Q135 23 135 35Q134 23 124 22Q134 21 135 9 M68 21q0 7 6 7q-6 0-6 7q0-7-6-7q6 0 6-7M83 69q0 8 6 8q-6 0-6 8q0-8-6-8q6 0 6-8" />
              {Array.from({ length: 29 }, (_, i) => (
                <circle
                  cx={8 + ((i * 57) % 160)}
                  cy={(i * i * 31) % 97}
                  r={i % 4 ? 0.55 : 1}
                  key={i}
                />
              ))}
            </g>
          </svg>
        </button>
        <nav class="settings-links" aria-label="Быстрые настройки">
          {showJourney(d) && (
            <button onClick={() => feature('route')} aria-haspopup="dialog">
              <ToolArt id="transit" prefix="settings-" />
              Маршрут
            </button>
          )}
          {d.semester && (
            <button onClick={() => feature('practice')} aria-haspopup="dialog">
              <PracticeArt />
              Практика
            </button>
          )}
          <button onClick={() => navigate('oracle')}>
            <ToolArt id="oracle" prefix="settings-" />
            Уведомления
          </button>
        </nav>
      </div>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        onInput={() => say('')}
      >
        <h3>Главная и аналитика</h3>
        <div class="pf-list">
          <label>
            <Icon name="trend-up" size={20} />
            <span>Период аналитики</span>
            <select
              disabled={busy}
              aria-label="Период статистики по умолчанию"
              value={days}
              onChange={(e) => change({ days: Number(e.currentTarget.value) })}
            >
              {[7, 28, 90].map((n) => (
                <option key={n} value={n}>
                  {n} дней
                </option>
              ))}
            </select>
          </label>
          {u.permissions.ai && (
            <label>
              <Icon name="sparkle" size={20} />
              <span>Подсказки на главной</span>
              <input
                type="checkbox"
                disabled={busy}
                role="switch"
                checked={hints}
                onChange={(e) => change({ hints: e.currentTarget.checked })}
              />
            </label>
          )}
          {u.permissions.ai && hints && (
            <label>
              <Icon name="moon-stars" size={20} />
              <span>
                Выбор подсказки ИИ<small>Один запрос в день или реже</small>
              </span>
              <input
                type="checkbox"
                disabled={busy}
                role="switch"
                checked={smart}
                onChange={(e) => change({ smart: e.currentTarget.checked })}
              />
            </label>
          )}
          <label>
            <Icon name="clock" size={20} />
            <span>
              Свободные окна
              <small>Сравнивать длительность задач и перерывов</small>
            </span>
            <input
              type="checkbox"
              disabled={busy}
              role="switch"
              checked={tasks}
              onChange={(e) => change({ tasks: e.currentTarget.checked })}
            />
          </label>
        </div>
        <h3>Анимации и отклик</h3>
        <div class="pf-list">
          <label>
            <Icon name="hand-tap" size={20} />
            <span>
              Уменьшить движение
              <small>Свайпы останутся доступны</small>
            </span>
            <input
              type="checkbox"
              disabled={busy}
              role="switch"
              checked={motion}
              onChange={(e) => change({ motion: e.currentTarget.checked })}
            />
          </label>
          {typeof navigator.vibrate === 'function' && (
            <label>
              <Icon name="vibrate" size={20} />
              <span>
                <span>
                  Тактильный отклик<small>Только на этом устройстве</small>
                </span>
              </span>
              <input
                type="checkbox"
                role="switch"
                checked={touch}
                onChange={(e) => {
                  const on = e.currentTarget.checked;
                  setTouch(on);
                  toggleTouch(on);
                  if (on) haptic();
                }}
              />
            </label>
          )}
        </div>
        <details class="ny-gestures">
          <summary>
            <Icon name="hand-tap" size={20} /> Жесты
            <Icon name="caret-down" size={16} />
          </summary>
          <dl>
            <dt>Удержание занятия или инструмента</dt>
            <dd>Открой быстрые действия. На компьютере нажми правой кнопкой мыши или Shift + F10.</dd>
            <dt>Вверх от нижней панели</dt>
            <dd>
              Открыть все действия. Веди вдоль панели, чтобы выбрать раздел.
            </dd>
            <dt>Влево или вправо</dt>
            <dd>
              На обложке листай дни, на полоске дат — недели, в календаре —
              месяцы. На полоске вкладок переключай разделы.
            </dd>
            <dt>Вправо по заголовку со стрелкой</dt>
            <dd>Вернуться назад.</dd>
            <dt>В списке задач</dt>
            <dd>Смахни работу вправо, чтобы выбрать статус. Смахни влево или удерживай название для остальных действий.</dd>
            <dt>Влево по сообщению</dt>
            <dd>Подготовить ответ в общем чате.</dd>
            <dt>Вниз за верхний край окна</dt>
            <dd>Закрыть окно. Чтобы отменить жест, верни палец назад.</dd>
          </dl>
        </details>
        {(dirty || busy) && (
          <div class="settings-save">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                setPrefs(null);
                say('');
              }}
            >
              Отменить
            </button>
            <button type="submit" class="primary" disabled={busy}>
              {busy ? 'Сохраняю…' : 'Сохранить настройки'}
            </button>
          </div>
        )}
        {message && (
          <p role="status" class="nx-save">
            {message}
          </p>
        )}
      </form>
      {!showJourney(d) && (
        <button
          class="v7-cross"
          onClick={() => feature('route')}
          aria-haspopup="dialog"
        >
          <Icon name="map-pin" size={18} />
          Добавить свой маршрут
          <Icon name="caret-right" size={15} />
        </button>
      )}
      <div class="ny-device">
        <h3>Данные</h3>
        <div class="pf-list">
          <details>
            <summary>
              <Icon name="wifi-slash" />
              Офлайн-доступ
              <Icon name="caret-down" />
            </summary>
            <Offline u={u} d={d} reload={reload} />
          </details>
        </div>
        {canAdmin && (
          <>
            <h3>Управление</h3>
            <div class="pf-list">
              <button onClick={() => navigate('admin')}>
                <Icon name="shield" />
                Управление доступом и расписанием
                <Icon name="caret-right" />
              </button>
            </div>
          </>
        )}
      </div>
    </section>
  );
}
