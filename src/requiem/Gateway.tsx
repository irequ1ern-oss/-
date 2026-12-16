import { Silk } from './Silk';
import { useEffect, useRef, useState } from 'preact/hooks';
import { flushSync } from 'preact/compat';
import { api, type Identity } from './client';
import { Offline } from './Offline';

export function Gateway({
  onLogin,
  unavailable,
  retry,
}: {
  onLogin: (u: Identity) => void;
  unavailable: boolean;
  retry: () => void;
}) {
  const [focus, light] = useState(0);
  const [visible, reveal] = useState(false);
  const [busy, wait] = useState(false);
  const [error, fail] = useState('');
  const sending = useRef(false);
  const screen = useRef<HTMLDivElement>(null);
  const password = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const viewport = window.visualViewport;
    const fit = () => {
      if (viewport?.scale === 1)
        screen.current?.style.setProperty(
          '--gate-height',
          viewport.height + 'px',
        );
    };
    fit();
    viewport?.addEventListener('resize', fit);
    return () => viewport?.removeEventListener('resize', fit);
  }, []);

  function togglePassword() {
    const input = password.current;
    const selection =
      input && document.activeElement === input
        ? ([
            input.selectionStart,
            input.selectionEnd,
            input.selectionDirection,
          ] as const)
        : null;
    flushSync(() => reveal(!visible));
    if (input && selection)
      input.setSelectionRange(
        selection[0],
        selection[1],
        selection[2] ?? undefined,
      );
  }

  return (
    <div class="gateway" ref={screen}>
      <Silk mode="gate" focus={focus} />
      <div class="gate-stack">
        <form
          class="gate-glass"
          aria-busy={busy}
          onSubmit={async (event) => {
            event.preventDefault();
            if (sending.current || unavailable) return;
            sending.current = true;
            const data = new FormData(event.currentTarget);
            wait(true);
            fail('');
            try {
              const user = await api<Identity>('login', {
                username: data.get('username'),
                password: data.get('password'),
              });
              onLogin(user);
            } catch (err) {
              fail((err as Error).message);
              sending.current = false;
              wait(false);
            }
          }}
        >
          <h1>NYX</h1>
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
              <div class="gate-field">
                <input
                  id="gateway-username"
                  name="username"
                  onFocus={() => light(0.5)}
                  onBlur={() => light(0)}
                  autoComplete="username"
                  autoCapitalize="none"
                  spellcheck={false}
                  maxLength={80}
                  required
                  placeholder=" "
                />
                <label htmlFor="gateway-username">Логин</label>
              </div>
              <div class="gate-field gate-secret">
                <input
                  ref={password}
                  id="gateway-password"
                  name="password"
                  onFocus={() => light(1)}
                  onBlur={() => light(0)}
                  type={visible ? 'text' : 'password'}
                  autoComplete="current-password"
                  required
                  maxLength={128}
                  placeholder=" "
                />
                <label htmlFor="gateway-password">Пароль</label>
                <button
                  class="gate-eye"
                  type="button"
                  aria-label={visible ? 'Скрыть пароль' : 'Показать пароль'}
                  aria-pressed={visible}
                  onPointerDown={(e) => {
                    if (document.activeElement === password.current)
                      e.preventDefault();
                  }}
                  onClick={togglePassword}
                >
                  {visible ? 'Скрыть' : 'Показать'}
                </button>
              </div>
              <button type="submit" class="gate-submit" disabled={busy}>
                {busy && <i aria-hidden="true" />}
                {busy ? 'Входим…' : 'Войти'}
              </button>
              <div class="gate-notice">
                <p role="alert">{error}</p>
              </div>
            </>
          )}
        </form>
        <Offline />
      </div>
    </div>
  );
}
