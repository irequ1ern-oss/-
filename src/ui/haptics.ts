// Тактильный отклик: короткая вибрация. Отключается в настройках.
// На устройствах без поддержки (iPhone, большинство ПК) просто ничего не происходит.

import { getSettings } from '../state/settings';

const localKey = 'nyx.touch';
let feedback = true;
try {
  feedback = localStorage.getItem(localKey) !== 'off';
} catch {
  /* optional storage */
}
export function touchEnabled() {
  return feedback;
}
export function setTouch(value: boolean) {
  feedback = value;
  try {
    localStorage.setItem(localKey, value ? 'on' : 'off');
  } catch {
    /* session only */
  }
}

let lastPulse = -Infinity;
export function haptic(kind: 'light' | 'medium' = 'light') {
  if (
    !feedback ||
    typeof navigator === 'undefined' ||
    !navigator.vibrate ||
    document.hidden
  )
    return;
  if (!document.getElementById('account') && !getSettings().haptics) return;
  const now = performance.now();
  if (now - lastPulse < 46) return;
  lastPulse = now;
  try {
    navigator.vibrate?.(kind === 'light' ? 8 : 18);
  } catch {
    // vibrate может быть запрещён политикой страницы — это не ошибка.
  }
}
