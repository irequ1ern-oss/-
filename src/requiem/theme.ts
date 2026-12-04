import type { Fields } from './client';
export const themes = {
  classic: ['Requiem', '#a4133c', '#181418'],
  ocean: ['Abyss', '#548bc4', '#121a25'],
  amethyst: ['Amethyst', '#8461b3', '#18131f'],
  forest: ['Eden', '#479d83', '#101b18'],
  graphite: ['Eclipse', '#9794a8', '#19191d'],
  ember: ['Ember', '#ba803f', '#201911'],
} as const;
export function themeKey(value: unknown): keyof typeof themes {
  return typeof value === 'string' && Object.hasOwn(themes, value)
    ? (value as keyof typeof themes)
    : 'classic';
}
function amount(v: unknown, fallback: number) {
  return typeof v === 'number' && Number.isFinite(v)
    ? Math.max(0, Math.min(100, Math.round(v)))
    : fallback;
}
export function visualSettings(data: Fields = {}) {
  return {
    theme: themeKey(data.theme),
    accent:
      typeof data.accent === 'string' && /^#[\da-f]{6}$/i.test(data.accent)
        ? data.accent
        : '',
    light: amount(data.light, 65),
    glass: amount(data.glass, 55),
    amoled: data.amoled === true,
    reduced_motion: data.reduced_motion === true,
  };
}
export function colors(data?: Fields) {
  const prefs = visualSettings(data),
    [, accent, ground] = themes[prefs.theme];
  return {
    '--user-accent': prefs.accent || accent,
    '--user-ground': ground,
    '--aurora-strength': String(prefs.light / 100),
    '--glass-alpha': String(0.98 - (0.32 * prefs.glass) / 100),
    '--canvas': prefs.amoled ? '#000000' : '#09090b',
  };
}
const key = 'requiem.device.visual.v1';
export function setDeviceLook(data?: Fields) {
  try {
    const prefs = visualSettings(
      data ?? JSON.parse(localStorage.getItem(key) ?? '{}') ?? {},
    );
    if (data) localStorage.setItem(key, JSON.stringify(prefs));
    for (const [name, value] of Object.entries(colors(prefs)))
      document.documentElement.style.setProperty(name, value);
    document.documentElement.classList.toggle(
      'quiet-motion',
      prefs.reduced_motion,
    );
  } catch {
    /* Device persistence is optional. */
  }
}
