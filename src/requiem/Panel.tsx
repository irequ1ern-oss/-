import type { ComponentType } from 'preact';
import { lazy, Suspense } from 'preact/compat';

export function Pending() {
  return (
    <div class="ny-pending" role="status" aria-label="Загружаю данные">
      <i />
      <i />
      <i />
      <i />
    </div>
  );
}

export function LoadError() {
  return (
    <aside class="rq-error sv-failed" role="alert">
      <strong>Раздел не загрузился</strong>
      <span>Проверь соединение и обнови приложение.</span>
      <button onClick={() => location.reload()}>Обновить</button>
    </aside>
  );
}

// Suspend only this screen. The dock, clock and open workspace stay mounted.
export function panel<P extends object>(load: () => Promise<ComponentType<P>>) {
  const View = lazy(() => load().catch(() => LoadError as ComponentType<P>));
  return function Screen(props: P) {
    return (
      <Suspense fallback={<Pending />}>
        <View {...props} />
      </Suspense>
    );
  };
}
