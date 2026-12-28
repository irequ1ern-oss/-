import type { JSX } from 'preact';
import { Icon } from '../ui/Icon';

// Use 24-hour time even on devices set to AM/PM. Editing, keyboard support,
// validity and the touch picker belong to the native control.
export function TimeField(props: JSX.IntrinsicElements['input']) {
  return (
    <span class="time-field">
      <input {...props} type="time" />
      <span aria-hidden="true" data-display={String(props.value || '—:—')}>
        <Icon name="clock" size={17} />
      </span>
    </span>
  );
}
