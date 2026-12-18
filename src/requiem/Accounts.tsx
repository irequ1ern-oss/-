import { useEffect, useState } from 'preact/hooks';
import { api, type Identity } from './client';

interface AccountRow extends Identity {
  id: number;
  revision: number;
  sessions: number;
  last_login: string | null;
  blocked: boolean;
  ai_unlimited?: boolean;
  token_limit: number | null;
}
export function Accounts() {
  const [rows, set] = useState<AccountRow[]>([]),
    [selected, select] = useState<AccountRow | null>(null);
  const [msg, say] = useState(''),
    [busy, wait] = useState(false);
  async function refresh() {
    set(await api<AccountRow[]>('admin/accounts'));
  }
  useEffect(() => {
    void refresh().catch((e) => say(e.message));
  }, []);
  async function save(fn: () => Promise<unknown>, message: string) {
    if (busy) return;
    wait(true);
    say('');
    try {
      await fn();
      select(null);
      await refresh();
      say(message);
    } catch (e) {
      say((e as Error).message);
      await refresh().catch(() => {});
    } finally {
      wait(false);
    }
  }
  return (
    <section class="rq-card">
      <h2>Аккаунты</h2>
      <details>
        <summary>Добавить участника</summary>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const f = e.currentTarget;
            const data = new FormData(f);
            void save(async () => {
              await api('admin/accounts', {
                username: data.get('username'),
                password: data.get('password'),
                temporary: true,
              });
              f.reset();
            }, 'Аккаунт создан. При входе участник задаст свой пароль.');
          }}
        >
          <label>
            Новый логин
            <input name="username" maxLength={80} required autoComplete="off" />
          </label>
          <label>
            Временный пароль
            <input
              name="password"
              type="password"
              minLength={12}
              maxLength={128}
              required
              autoComplete="new-password"
            />
          </label>
          <button disabled={busy}>Создать аккаунт</button>
        </form>
      </details>
      {rows.map((r) => (
        <button
          key={r.id}
          class="line"
          disabled={r.role === 'Owner' || busy}
          onClick={() => select(r)}
        >
          {r.username}
          <small>
            {r.blocked
              ? 'Заблокирован'
              : r.role === 'Owner'
                ? 'Владелец'
                : r.role === 'Admin'
                  ? 'Администратор'
                  : 'Участник'}{' '}
            · сессий {r.sessions}
          </small>
        </button>
      ))}
      {selected && (
        <details key={selected.id + ':' + selected.revision} open>
          <summary>{selected.username}</summary>
          <p>
            Последний вход ·{' '}
            {selected.last_login
              ? new Date(selected.last_login).toLocaleString('ru-RU')
              : 'ещё не входил'}
          </p>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const f = new FormData(e.currentTarget);
              void save(
                () =>
                  api('admin/accounts/' + selected.id + '/policy', {
                    revision: selected.revision,
                    role: f.get('role'),
                    ai: f.has('ai'),
                    schedule: f.has('schedule'),
                    catalog: f.has('catalog'),
                    blocked: f.has('blocked'),
                    ...(!selected.ai_unlimited && {
                      token_limit: f.get('limit') === '' ? null : Number(f.get('limit')),
                    }),
                  }),
                'Доступ обновлён. Предыдущие сессии закрыты.',
              );
            }}
          >
            <label>
              Роль
              <select name="role" defaultValue={selected.role}>
                <option value="Member">Участник</option>
                <option value="Admin">Администратор</option>
              </select>
            </label>
            {(
              [
                ['ai', 'Доступ к ИИ'],
                ['schedule', 'Администратор может менять расписание'],
                ['catalog', 'Администратор может менять дисциплины'],
              ] as const
            ).map(([key, label]) => (
              <label class="check" key={key}>
                <input
                  type="checkbox"
                  name={key}
                  defaultChecked={selected.permissions[key]}
                />
                {label}
              </label>
            ))}
            {selected.ai_unlimited ? (
              <small>Личные лимиты ИИ отключены для всех</small>
            ) : (
              <label>
                Лимит токенов в месяц
                <input
                  name="limit"
                  type="number"
                  min="0"
                  max="100000000"
                  defaultValue={selected.token_limit ?? ''}
                  placeholder="Серверный лимит"
                />
              </label>
            )}
            <label class="check">
              <input
                type="checkbox"
                name="blocked"
                defaultChecked={selected.blocked}
              />
              Заблокировать вход
            </label>
            <button disabled={busy}>Сохранить права и закрыть сессии</button>
          </form>
          <button
            disabled={busy}
            onClick={() =>
              save(
                () =>
                  api('admin/accounts/' + selected.id + '/revoke', {
                    revision: selected.revision,
                  }),
                'Сессии закрыты',
              )
            }
          >
            Отозвать сессии
          </button>
          <details>
            <summary>Сброс пароля</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const password = new FormData(e.currentTarget).get('password');
                void save(
                  () =>
                    api('admin/accounts/' + selected.id + '/password', {
                      revision: selected.revision,
                      password,
                    }),
                  'Временный пароль установлен',
                );
              }}
            >
              <label>
                Временный пароль
                <input
                  name="password"
                  type="password"
                  autoComplete="new-password"
                  minLength={12}
                  maxLength={128}
                  required
                />
              </label>
              <button disabled={busy}>Сбросить пароль</button>
            </form>
          </details>
          <details>
            <summary>Удалить аккаунт</summary>
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const login = new FormData(e.currentTarget).get('confirm');
                void save(
                  () =>
                    api('admin/accounts/' + selected.id + '/remove', {
                      revision: selected.revision,
                      confirm_username: login,
                    }),
                  'Аккаунт удалён',
                );
              }}
            >
              <label>
                Для удаления данных введи логин {selected.username}
                <input name="confirm" required autoComplete="off" />
              </label>
              <button disabled={busy}>Подтвердить удаление</button>
            </form>
          </details>
          <button onClick={() => select(null)}>Закрыть</button>
        </details>
      )}
      {msg && <p role="status">{msg}</p>}
    </section>
  );
}
