import { toMinutes, type Clock } from '../core/time';

export type Reading = {
  time: string;
  temp: number;
  feels: number;
  wind: number;
  code: number;
  day: boolean;
  chance?: number | null;
};
export type Forecast = {
  place?: string;
  current: Reading;
  hours: Reading[];
  updated: string;
};

export function outlook(
  data: Forecast,
  clock: Clock,
  end?: string,
  day = clock.date,
) {
  const age = Date.now() - Date.parse(data.updated);
  if (age >= 3 * 3600000) return null;
  const start = data.hours.findIndex(
    (h) =>
      h.time.startsWith(clock.date + 'T') &&
      toMinutes(h.time.slice(11)) === clock.minutes - (clock.minutes % 60),
  );
  if (start < 0) return null;
  const hours = data.hours.slice(start);
  // Open-Meteo reports precipitation probability for the preceding hour.
  const current = age < 3600000 ? data.current : hours[0];
  const now = { ...current, chance: hours[1]?.chance };
  let exit: Reading | undefined;
  if (
    end &&
    (day > clock.date || (day === clock.date && toMinutes(end) > clock.minutes))
  ) {
    const index = hours.findIndex(
      (h) => h.time.slice(0, 13) === day + 'T' + end.slice(0, 2),
    );
    if (index >= 0) {
      const nearest = hours[index + Math.round((toMinutes(end) % 60) / 60)];
      if (nearest) exit = { ...nearest, chance: hours[index + 1]?.chance };
    }
  }
  const future = hours
    .slice(1, 6)
    .map((h, i) => ({ ...h, chance: hours[i + 2]?.chance }));
  return { now, exit, strip: [now, ...future] };
}

export function condition(code: number) {
  if (code === 0) return 'Ясно';
  if (code === 1) return 'Малооблачно';
  if (code === 2) return 'Переменная облачность';
  if (code === 3) return 'Пасмурно';
  if (code === 45 || code === 48) return 'Туман';
  if (code === 56 || code === 57 || code === 66 || code === 67)
    return 'Ледяной дождь';
  if (code >= 51 && code <= 55) return 'Морось';
  if (code >= 61 && code <= 65) return code === 65 ? 'Сильный дождь' : 'Дождь';
  if (code >= 80 && code <= 82) return 'Ливень';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86)
    return code === 75 || code === 86 ? 'Сильный снег' : 'Снег';
  if (code >= 95) return 'Гроза';
  return 'Облачно';
}
