import { haptic, setTouch, touchEnabled } from '../ui/haptics';
import { useState } from 'preact/hooks';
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
}: {
  u: Identity;
  d: Desk;
  entry?: Entry;
  reload: () => Promise<void>;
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
  async function save() {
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
      say('Настройки сохранены');
    } catch (e) {
      say((e as Error).message);
    } finally {
      work(false);
    }
  }
  return (
    <section class="pf-page">
      <div class="pf-title">
        <button
          class="ny-up"
          aria-label="К инструментам"
          onClick={() => navigate('tools')}
        >
          <Icon name="caret-left" size={19} />
        </button>
        <h1>Настройки</h1>
      </div>
      <div class="pf-list">
        <button onClick={() => navigate('profile')}>
          <Icon name="user" />
          Мой профиль
          <Icon name="caret-right" />
        </button>
      </div>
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
            Период аналитики
            <select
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
              Подсказки на главной
              <input
                type="checkbox"
                role="switch"
                checked={hints}
                onChange={(e) => toggle(e.currentTarget.checked)}
              />
            </label>
          )}
          {u.permissions.ai && hints && (
            <label>
              Выбор подсказки моделью чата · до одного запроса в день
              <input
                type="checkbox"
                role="switch"
                checked={smart}
                onChange={(e) => enable(e.currentTarget.checked)}
              />
            </label>
          )}
          <label>
            Сравнивать задачи со свободными окнами
            <input
              type="checkbox"
              role="switch"
              checked={tasks}
              onChange={(e) => compare(e.currentTarget.checked)}
            />
          </label>
        </div>
        <h3>Доступность</h3>
        <div class="pf-list">
          <label>
            Уменьшить движение
            <input
              type="checkbox"
              role="switch"
              checked={motion}
              onChange={(e) => reduce(e.currentTarget.checked)}
            />
          </label>
        </div>
        <button type="submit" class="primary" disabled={busy}>
          {busy ? 'Сохраняю…' : 'Сохранить настройки'}
        </button>
        {message && <p role="status">{message}</p>}
      </form>
      <div class="ny-device">
        <h3>На устройстве</h3>
        <div class="pf-list">
          {typeof navigator.vibrate === 'function' && (
            <label>
              Тактильный отклик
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
