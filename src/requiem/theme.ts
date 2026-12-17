import type { Fields } from './client';

// Older accounts may carry a custom palette. Use the same NYX theme on every device.
export function colors() {
  return {
    '--user-accent': '#a4133c',
    '--user-ground': '#181418',
    '--aurora-strength': '0.65',
    '--glass-alpha': '0.804',
    '--canvas': '#09090b',
  };
}
const key = 'requiem.device.visual.v1';
export function setDeviceLook(data?: Fields) {
  for (const [name, value] of Object.entries(colors()))
    document.documentElement.style.setProperty(name, value);
  try {
    const reduced =
      (data ?? JSON.parse(localStorage.getItem(key) ?? '{}'))
        ?.reduced_motion === true;
    document.documentElement.classList.toggle('quiet-motion', reduced);
    if (data)
      localStorage.setItem(key, JSON.stringify({ reduced_motion: reduced }));
  } catch {
    /* Device persistence is optional. */
  }
}
