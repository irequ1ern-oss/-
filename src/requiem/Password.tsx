import { useState } from 'preact/hooks';
import { api } from './client';
export function Password({ changed }: { changed?: () => void }) {
  const [old, set] = useState(''),
    [newPwd, change] = useState(''),
    [msg, say] = useState('');
  return (
    <form
      class="rq-card"
      onSubmit={async (e) => {
        e.preventDefault();
        try {
          await api('password', { current: old, replacement: newPwd });
          changed?.();
          set('');
          change('');
          say('Пароль изменён. Остальные сессии закрыты.');
        } catch (e) {
          say((e as Error).message);
        }
      }}
    >
      <h2>Сменить пароль</h2>
      <label>
        Текущий пароль
        <input
          type="password"
          autoComplete="current-password"
          required
          value={old}
          onInput={(e) => set(e.currentTarget.value)}
        />
      </label>
      <label>
        Новый пароль
        <input
          type="password"
          required
          minLength={12}
          maxLength={128}
          autoComplete="new-password"
          value={newPwd}
          onInput={(e) => change(e.currentTarget.value)}
        />
      </label>
      <button>Сменить пароль</button>
      <p>{msg}</p>
    </form>
  );
}
