import { haptic, setTouch, touchEnabled } from '../ui/haptics';
import { useState, useLayoutEffect } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { api, type Entry, type Desk, type Identity } from './client';
import { Offline } from './Offline';

export function Settings({
  u,
  d,
  entry,
  reload,
  navigate,
  canAdmin,
  back,
  backLabel,
}: {
  u: Identity;
  d: Desk;
  entry?: Entry;
  reload: () => Promise<void>;
  back: () => void;
  backLabel: string;
  navigate: (k: string) => void;
  canAdmin: boolean;
}) {
  const [smart, enable] = useState(
    Boolean(entry?.data.model_hints ?? d.model_hints_default),
  );
  const [hints, toggle] = useState(entry?.data.daily_hints !== false);
  const [days, period] = useState(Number(entry?.data.stats_days ?? 28));
  const [tasks, compare] = useState(!!entry?.data.workload_lab);
  const [touch, toggleTouch] = useState(touchEnabled);
  const [motion, reduce] = useState(!!entry?.data.reduced_motion);
  const [busy, work] = useState(false),
    [message, say] = useState('');
  const dirty =
    days !== Number(entry?.data.stats_days ?? 28) ||
    motion !== !!entry?.data.reduced_motion ||
    hints !== (entry?.data.daily_hints !== false) ||
    smart !== Boolean(entry?.data.model_hints ?? d.model_hints_default) ||
    tasks !== !!entry?.data.workload_lab;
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
      <div class="pf-title">
        <button class="ny-up" aria-label={backLabel} onClick={back}>
          <Icon name="caret-left" size={19} />
        </button>
        <h1>Настройки</h1>
      </div>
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
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
        onInput={() => say('')}
      >
        <h3>Учёба</h3>
        <div class="pf-list">
          <label>
            <Icon name="trend-up" size={20} />
            <span>Период аналитики</span>
            <select
              disabled={busy}
              aria-label="Период статистики по умолчанию"
              value={days}
              onChange={(e) => period(Number(e.currentTarget.value))}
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
                onChange={(e) => toggle(e.currentTarget.checked)}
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
                onChange={(e) => enable(e.currentTarget.checked)}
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
              onChange={(e) => compare(e.currentTarget.checked)}
            />
          </label>
        </div>
        <h3>Доступность</h3>
        <div class="pf-list">
          <label>
            <Icon name="hand-tap" size={20} />
            <span>
              Уменьшить движение
              <small>Отключить анимации, сохранить жесты</small>
            </span>
            <input
              type="checkbox"
              disabled={busy}
              role="switch"
              checked={motion}
              onChange={(e) => reduce(e.currentTarget.checked)}
            />
          </label>
        </div>
        <button
          type="submit"
          class="primary"
          disabled={busy}
          hidden={!dirty && !busy}
        >
          {busy ? 'Сохраняю…' : 'Сохранить настройки'}
        </button>
        {message && (
          <p role="status" class="nx-save">
            {message}
          </p>
        )}
      </form>
      <div class="ny-device">
        <h3>На устройстве</h3>
        <div class="pf-list">
          {typeof navigator.vibrate === 'function' && (
            <label>
              <Icon name="vibrate" size={20} />
              <span>Тактильный отклик</span>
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
          <button onClick={() => navigate('oracle')}>
            <Icon name="bell" />
            Уведомления
            <Icon name="caret-right" />
          </button>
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
