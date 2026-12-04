import { useState } from 'preact/hooks';
import { api, type Identity } from './client';
import { Offline } from './Offline';
import { Core } from './Core';

export function Gateway({
  onLogin,
  unavailable,
  retry,
}: {
  onLogin: (u: Identity) => void;
  unavailable: boolean;
  retry: () => void;
}) {
  const [visible, reveal] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  return (
    <div class="gateway">
      <div class="aurora" aria-hidden="true">
        <i />
        <b />
      </div>
      <div class="gate-stack">
        <form
          class="gate-glass"
          onSubmit={async (e) => {
            e.preventDefault();
            if (busy) return;
            const data = new FormData(e.currentTarget);
            wait(true);
            fail('');
            try {
              onLogin(
                await api<Identity>('login', {
                  username: data.get('username'),
                  password: data.get('password'),
                }),
              );
            } catch (err) {
              fail((err as Error).message);
            } finally {
              wait(false);
            }
          }}
        >
          <Core state={unavailable ? 'offline' : busy ? 'thinking' : 'idle'} />
          <h1>Requiem</h1>
          {unavailable ? (
            <>
              <p role="status">
                Нет связи с сервером. Сохранённую копию можно открыть на этом
                устройстве.
              </p>
              <button type="button" onClick={retry}>
                Проверить соединение
              </button>
            </>
          ) : (
            <>
              <label>
                Логин
                <input
                  name="username"
                  autoComplete="username"
                  autoCapitalize="none"
                  spellcheck={false}
                  maxLength={80}
                  required
                />
              </label>
              <label htmlFor="gateway-password">Пароль</label>
              <div class="gate-password">
                <input
                  id="gateway-password"
                  name="password"
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  maxLength={128}
                />
                <button
                  type="button"
                  aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                  aria-pressed={visible}
                  onClick={() => reveal(!visible)}
                >
                  {visible ? 'Скрыть' : 'Показать'}
                </button>
              </div>
              {error && <p role="alert">{error}</p>}
              <button class="primary" disabled={busy}>
                {busy ? 'Входим…' : 'Войти'}
              </button>
              <small>Доступ выдаёт администратор.</small>
            </>
          )}
        </form>
        <Offline />
      </div>
    </div>
  );
}
