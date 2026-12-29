import { useEffect, useState } from 'preact/hooks';
import type { Clock } from '../core/time';
import { Icon } from '../ui/Icon';
import { api } from './client';
import { Sheet } from './Sheet';
import { condition, outlook, type Reading, type Forecast } from './weather';
import './weather.css';

function Sky({ value: { code, day } }: { value: Reading }) {
  const clear = code === 0;
  const snow = (code >= 71 && code <= 77) || code === 85 || code === 86;
  return (
    <svg
      class="wx-sky"
      viewBox="0 0 48 48"
      fill="none"
      stroke="currentColor"
      stroke-width="2.1"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      {code < 3 && (
        <g
          transform={clear ? 'translate(24 24)' : 'translate(30 16) scale(.74)'}
        >
          {day ? (
            <g stroke="#ffcd9d">
              <circle r="10" fill="#ffb57140" />
              <path d="M0 -19v4M0 15v4M-19 0h4M15 0h4M-13 -13l2.8 2.8M10.2 10.2l2.8 2.8M-13 13l2.8 -2.8M10.2 -10.2l2.8 -2.8" />
            </g>
          ) : (
            <path
              stroke="#e0d3ff"
              fill="#af9de455"
              d="M-3 -15A15 15 0 1 0 15 3A14 14 0 0 1 -3 -15Z"
            />
          )}
        </g>
      )}
      {code === 3 && (
        <path d="M15 13a11 11 0 0 1 19 3 8 8 0 0 1 6 13" stroke="#e7acbe" />
      )}
      {!clear && (
        <path
          class="wx-cloud"
          fill="#573242"
          d="M13 32a8 8 0 0 1-1-16 11 11 0 0 1 21 3 6.5 6.5 0 1 1 1 13Z"
        />
      )}
      {snow ? (
        <g stroke="#cae8ff">
          <path d="M13 38v4m-2-2h4m9-4v4m-2-2h4m9 0v4m-2-2h4" />
        </g>
      ) : code >= 95 ? (
        <path stroke="#ffd394" d="M25 29l-5 8h7l-4 7" />
      ) : code >= 51 ? (
        <path stroke="#abd7fc" d="M16 37l-2 4m11-4-3 6m12-6-2 4" />
      ) : code >= 45 ? (
        <path stroke="#dbc8de" d="M10 37h24m-17 5h20" />
      ) : null}
    </svg>
  );
}

function degrees(n: number) {
  const v = Math.round(n);
  return (v < 0 ? '−' : v > 0 ? '+' : '') + Math.abs(v) + '°';
}
function chance(value: Reading) {
  return value.chance == null ? '' : ' · Осадки ' + value.chance + '%';
}

export function useOutlook(enabled: boolean, origin = false) {
  const [data, setData] = useState<Forecast | null>(null);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let next = 0;
    async function load() {
      if (document.hidden || Date.now() < next) return;
      next = Date.now() + 300000;
      try {
        const result = await api<Forecast | null>(
          origin ? 'weather/origin' : 'weather',
          undefined,
          controller.signal,
        );
        if (result && !controller.signal.aborted) {
          setData(result);
          next = Math.max(next, Date.parse(result.updated) + 1800000);
        }
      } catch {
        /* Keep the timer usable offline. */
      }
    }
    load();
    const timer = window.setInterval(load, 60000);
    document.addEventListener('visibilitychange', load);
    return () => {
      controller.abort();
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', load);
    };
  }, [enabled, origin]);
  return enabled && !!data?.place === origin ? data : null;
}
export function Weather({
  data,
  clock,
  end,
  departure = false,
  day = clock.date,
}: {
  data: Forecast | null;
  clock: Clock;
  end?: string;
  departure?: boolean;
  day?: string;
}) {
  const [open, show] = useState(false);
  const [selected, select] = useState('');
  const view = data && outlook(data, clock, end, day);
  if (!view || !data) return null;
  const { now, exit, strip } = view;
  const shown = departure && exit ? exit : now;
  const place = data.place ?? 'Санкт-Петербург';
  const dateText =
    day !== clock.date
      ? day.slice(5).split('-').reverse().join('.') + ' · '
      : '';
  if (day !== clock.date && !exit) return null;
  const active = strip.find((h) => h.time === selected) ?? now;
  const label = (h: Reading) => (h === now ? 'Сейчас' : h.time.slice(11));
  return (
    <>
      <button
        class="wx-button"
        aria-label={
          'Погода, ' +
          place +
          ', ' +
          degrees(shown.temp) +
          ', ' +
          condition(shown.code) +
          (shown === exit ? ' к выходу в ' + end : '') +
          '. Открыть прогноз'
        }
        aria-haspopup="dialog"
        onClick={() => {
          select('');
          show(true);
        }}
      >
        <span>
          <Sky value={shown} />
          {degrees(shown.temp)}
        </span>
        <small>
          {shown === exit ? 'К выходу' : data.place ? 'У дома' : 'Петербург'}{' '}
          <Icon name="caret-right" size={12} />
        </small>
      </button>
      {open && (
        <Sheet title={place} close={() => show(false)}>
          <div class="wx-panel">
            <div aria-live="polite" aria-atomic="true">
              <div class="wx-focus">
                <Sky value={active} />
                <b>{degrees(active.temp)}</b>
                <div>
                  <small>{label(active)}</small>
                  <strong>{condition(active.code)}</strong>
                </div>
              </div>
              <div class="wx-stats">
                <span>
                  Ощущается<b>{degrees(active.feels)}</b>
                </span>
                <span>
                  Ветер<b>{active.wind.toLocaleString('ru-RU')} м/с</b>
                </span>
                <span>
                  Осадки
                  <b>{active.chance == null ? '—' : active.chance + '%'}</b>
                </span>
              </div>
            </div>
            {exit && (
              <div class="wx-exit">
                <Sky value={exit} />
                <div>
                  <strong>
                    {departure ? 'К выходу' : 'После пар'} · {dateText}
                    {end}
                  </strong>
                  <small>
                    {condition(exit.code)}
                    {chance(exit)}
                  </small>
                </div>
                <b>{degrees(exit.temp)}</b>
              </div>
            )}
            <div class="wx-hours" role="group" aria-label="Прогноз по часам">
              {strip.map((h) => (
                <button
                  key={h.time}
                  aria-pressed={active === h}
                  aria-label={
                    label(h) +
                    ', ' +
                    condition(h.code) +
                    ', ' +
                    degrees(h.temp) +
                    chance(h)
                  }
                  onClick={() => select(h === now ? '' : h.time)}
                >
                  <small>{label(h)}</small>
                  <Sky value={h} />
                  {degrees(h.temp)}
                </button>
              ))}
            </div>
            <div class="wx-source">
              Обновлено в {data.updated.slice(11, 16)}
              <a
                href="https://open-meteo.com/"
                target="_blank"
                rel="noopener noreferrer"
              >
                Open-Meteo <Icon name="arrow-square-out" size={13} />
              </a>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}
