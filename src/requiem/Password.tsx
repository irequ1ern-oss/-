import { useState } from 'preact/hooks';
import { api } from './client';
export function Password({ changed }: { changed?: () => void }) {
  const [old, set] = useState(''),
    [newPwd, change] = useState(''),
    [msg, say] = useState(''),
    [busy, wait] = useState(false);
  return (
    <form
      class="rq-card"
      aria-busy={busy}
      onSubmit={async (e) => {
        e.preventDefault();
        if (busy) return;
        if (changed && old === newPwd) {
          say('Новый пароль должен отличаться от временного.');
          return;
        }
        wait(true);
        say('');
        try {
          await api('password', { current: old, replacement: newPwd });
          set('');
          change('');
          say('Пароль изменён. Остальные сессии закрыты.');
          changed?.();
        } catch (e) {
          say((e as Error).message);
        } finally {
          wait(false);
        }
      }}
    >
      {changed ? (
        <p>Введи временный пароль, с которым ты вошёл, и придумай новый длиной от 12 до 128 символов.</p>
      ) : <h2>Сменить пароль</h2>}
      <label>
        {changed ? 'Временный пароль' : 'Текущий пароль'}
        <input
          type="password"
          autoComplete="current-password"
          required
          value={old}
          disabled={busy}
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
          disabled={busy}
          onInput={(e) => change(e.currentTarget.value)}
        />
      </label>
      <button type="submit" disabled={busy}>
        {busy ? 'Сохраняем…' : 'Сменить пароль'}
      </button>
      <p role="status">{msg}</p>
    </form>
  );
}
