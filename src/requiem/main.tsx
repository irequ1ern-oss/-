import { render } from 'preact';
import { lazy, Suspense } from 'preact/compat';
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'preact/hooks';
import { moscowClock } from '../core/time';
import {
  api,
  ApiError,
  type Identity,
  type InitialRead,
  type WorkspaceRead,
} from './client';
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
import './conversation.css';
import { Silk } from './Silk';
import { LoadError } from './Panel';

const Account = lazy(() =>
  import('./Account').catch(() => ({ default: LoadError })),
);
function Loading() {
  return (
    <div class="gate-loading" role="status">
      <Core />
      <span>Открываем NYX…</span>
    </div>
  );
}
function Root() {
  const [user, change] = useState<Identity | null | undefined>(undefined);
  const [unavailable, setUnavailable] = useState(false);
  const [entering, setEntering] = useState(false);
  const animateNext = useRef(false);
  useEffect(() => {
    if (!entering) return;
    const id = window.setTimeout(() => setEntering(false), 1100);
    return () => clearTimeout(id);
  }, [entering]);
  const seq = useRef(0);
  const accept = (u: Identity | null) => {
    ++seq.current;
    if (!u || opened()?.user !== u.username) lock();
    setUnavailable(false);
    if (!u) {
      animateNext.current = false;
      setEntering(false);
    } else if (animateNext.current && !u.must_change) {
      animateNext.current = false;
      setEntering(
        !document.hidden &&
          !document.documentElement.classList.contains('quiet-motion') &&
          !matchMedia('(prefers-reduced-motion: reduce)').matches,
      );
    }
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
  // Start the authenticated day read while the account view downloads.
  // Never run ahead of offline draft reconciliation or a password change.
  const first: InitialRead = useRef(null);
  const owner = user && !user.must_change ? user.username : null;
  useLayoutEffect(() => {
    if (!owner || opened()?.drafts.length) return;
    const c = new AbortController();
    const day = moscowClock().date;
    first.current = {
      user: owner,
      day,
      data: api<WorkspaceRead>(
        'workspace?day=' + day,
        undefined,
        c.signal,
      ).catch(() => null),
    };
    return () => {
      c.abort();
      first.current = null;
    };
  }, [owner]);
  if (user === undefined)
    return (
      <div class="gate-loading" role="status">
        <Core />
        <span>Проверка сессии…</span>
      </div>
    );
  if (!user)
    return (
      <Gateway
        onLogin={(u) => {
          animateNext.current = true;
          accept(u);
        }}
        unavailable={unavailable}
        retry={restore}
      />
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
    <>
      {entering && (
        <div class="ny-reveal" aria-hidden="true">
          <Silk mode="reveal" />
          <span>NYX</span>
        </div>
      )}
      <Suspense fallback={<Loading />}>
        <Account key={user.username} u={user} logout={logout} first={first} />
      </Suspense>
    </>
  );
}
setDeviceLook();
render(<Root />, document.getElementById('account')!);
