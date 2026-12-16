import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import { useCallback, useEffect, useRef, useState } from 'preact/hooks';
import { api, ApiError, type Identity } from './client';
import { Gateway } from './Gateway';
import { Core } from './Core';
import { Password } from './Password';
import { lock, opened } from './vault';
import { setDeviceLook } from './theme';
import './fonts.css';
import './requiem.css';
import './mobile.css';
import './glass.css';
import './gateway.css';
import './silk.css';

const Account = lazy(() => import('./Account'));
function Loading() {
  return (
    <div class="gate-loading" role="status">
      <Core />
      <span>Открываем Requiem…</span>
    </div>
  );
}
function Root() {
  const [user, change] = useState<Identity | null | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);
  const seq = useRef(0);
  const accept = (u: Identity | null) => {
    ++seq.current;
    if (!u || opened()?.user !== u.username) lock();
    setUnavailable(false);
    change(u);
  };
  const restore = useCallback(async () => {
    const id = ++seq.current;
    try {
      const u = await api<Identity>('session');
      if (id === seq.current) accept(u);
    } catch (e) {
      if (id !== seq.current) return;
      if (e instanceof ApiError && e.status === 401) accept(null);
      else {
        setUnavailable(true);
        change((v) => (v === undefined ? null : v));
      }
    }
  }, []);
  useEffect(() => {
    void restore();
    const ended = () => accept(null);
    const returned = (e: PageTransitionEvent) => {
      if (e.persisted) {
        change(undefined);
        void restore();
      }
    };
    const visibility = () =>
      document.documentElement.classList.toggle('suspended', document.hidden);
    addEventListener('online', restore);
    addEventListener('pageshow', returned);
    addEventListener('session-ended', ended);
    document.addEventListener('visibilitychange', visibility);
    return () => {
      ++seq.current;
      removeEventListener('online', restore);
      removeEventListener('pageshow', returned);
      removeEventListener('session-ended', ended);
      document.removeEventListener('visibilitychange', visibility);
    };
  }, [restore]);
  if (user === undefined)
    return (
      <div class="gate-loading" role="status">
        <Core />
        <span>Проверка сессии…</span>
      </div>
    );
  if (!user)
    return (
      <Gateway onLogin={accept} unavailable={unavailable} retry={restore} />
    );
  const logout = () => {
    accept(null);
    history.replaceState(null, '', location.pathname);
  };
  if (user.must_change)
    return (
      <div class="gate-stack password-change">
        <h1>Задай свой пароль</h1>
        <Password changed={restore} />
        <button
          onClick={async () => {
            try {
              await api('logout', {});
              logout();
            } catch {
              void restore();
            }
          }}
        >
          Выйти
        </button>
      </div>
    );
  return (
    <Suspense fallback={<Loading />}>
      <Account key={user.username} u={user} logout={logout} />
    </Suspense>
  );
}
setDeviceLook();
render(<Root />, document.getElementById('account')!);
