export function Core({
  state = 'idle',
}: {
  state?: 'idle' | 'thinking' | 'generating' | 'tool' | 'error' | 'offline';
}) {
  return (
    <span aria-hidden="true" class="rq-core" data-state={state}>
      <i />
      <b />
    </span>
  );
}
