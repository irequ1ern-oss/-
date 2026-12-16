import { useState } from 'preact/hooks';
import { api, download, type Entry, type Fields } from './client';

import {
  themes,
  themeKey,
  colors,
  visualSettings,
  setDeviceLook,
} from './theme';
export function Appearance({
  username,
  entry,
  reload,
}: {
  username: string;
  entry?: Entry;
  reload: () => Promise<void>;
}) {
  const [version, advance] = useState(entry?.version ?? 0);
  const [draft, set] = useState<Fields>(() => ({ ...entry?.data }));
  const [busy, wait] = useState(false),
    [msg, say] = useState('');
  function change(patch: Fields) {
    set((v) => ({ ...v, ...patch }));
    say('');
  }
  async function save() {
    wait(true);
    try {
      await api('changes', {
        username,
        changes: [
          {
            kind: 'workshop',
            id: 'default',
            version,
            data: draft,
          },
        ],
      });
      advance(version + 1);
      await reload();
      setDeviceLook(draft);
      say('Настройки сохранены');
    } catch (error) {
      say((error as Error).message);
    } finally {
      wait(false);
    }
  }
  return (
    <section class="rq-card appearance">
      <h2>Моё пространство</h2>
      <p>Оформление и предпочтения сохраняются в твоём аккаунте.</p>
      <fieldset disabled={busy}>
        <legend>Цветовая тема</legend>
        <div class="theme-grid">
          {Object.entries(themes).map(([key, [name, accent]]) => (
            <button
              key={key}
              type="button"
              aria-pressed={themeKey(draft.theme) === key}
              onClick={() => change({ theme: key, accent: '' })}
            >
              <i style={{ background: accent }} />
              {name}
            </button>
          ))}
        </div>
        <label>
          Свой акцент
          <input
            type="color"
            value={colors(draft)['--user-accent']}
            onInput={(e) => change({ accent: e.currentTarget.value })}
          />
        </label>
        <div class="theme-preview" style={colors(draft)}>
          Предпросмотр <strong>Учебный день</strong>
        </div>
        <label>
          Освещение · {String(draft.light ?? 65)}%
          <input
            type="range"
            min="0"
            max="100"
            value={Number(draft.light ?? 65)}
            onInput={(e) => change({ light: Number(e.currentTarget.value) })}
          />
        </label>
        <label>
          Прозрачность стекла · {String(draft.glass ?? 55)}%
          <input
            type="range"
            min="0"
            max="100"
            value={Number(draft.glass ?? 55)}
            onInput={(e) => change({ glass: Number(e.currentTarget.value) })}
          />
        </label>
        <div class="inline">
          <button
            onClick={() =>
              download(
                'requiem-theme.json',
                JSON.stringify(
                  { format: 1, visual: visualSettings(draft) },
                  null,
                  2,
                ),
              )
            }
          >
            Экспорт темы
          </button>
          <label class="file">
            Импорт темы
            <input
              type="file"
              accept=".json"
              onChange={async (e) => {
                const input = e.currentTarget;
                try {
                  const f = input.files?.[0];
                  if (!f) return;
                  if (f.size > 5000) throw Error('Файл темы слишком большой');
                  const item = JSON.parse(await f.text());
                  if (
                    item?.format !== 1 ||
                    !item.visual ||
                    typeof item.visual !== 'object' ||
                    !Object.hasOwn(themes, item.visual.theme)
                  )
                    throw Error('Неверный формат темы');
                  change(visualSettings(item.visual));
                  say('Проверь предпросмотр и сохрани настройки');
                } catch (err) {
                  say((err as Error).message);
                } finally {
                  input.value = '';
                }
              }}
            />
          </label>
          <button onClick={() => change(visualSettings())}>
            Стандартное оформление
          </button>
        </div>
        <label>
          Размер текста
          <select
            value={String(draft.text_size ?? 'normal')}
            onChange={(e) => change({ text_size: e.currentTarget.value })}
          >
            <option value="normal">Обычный</option>
            <option value="large">Крупный</option>
          </select>
        </label>
        <label>
          Период статистики по умолчанию
          <select
            value={Number(draft.stats_days ?? 28)}
            onChange={(e) =>
              change({ stats_days: Number(e.currentTarget.value) })
            }
          >
            {[7, 28, 90].map((n) => (
              <option value={n}>{n} дней</option>
            ))}
          </select>
        </label>
        {(
          [
            ['amoled', 'Чёрный фон AMOLED'],
            ['compact', 'Компактные карточки'],
            ['reduced_motion', 'Уменьшить движение'],
            ['workload_lab', 'Сравнивать задачи со свободными окнами'],
          ] as const
        ).map(([key, name]) => (
          <label class="check" key={key}>
            <input
              type="checkbox"
              checked={Boolean(draft[key])}
              onChange={(e) => change({ [key]: e.currentTarget.checked })}
            />
            {name}
          </label>
        ))}
      </fieldset>
      <button class="primary" disabled={busy} onClick={save}>
        {busy ? 'Сохранение…' : 'Сохранить настройки'}
      </button>
      <span role="status">{msg}</span>
    </section>
  );
}
