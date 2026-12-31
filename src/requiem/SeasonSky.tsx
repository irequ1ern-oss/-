import { memo } from 'preact/compat';
import { useId } from 'preact/hooks';
import type { Season } from './terms';
import './seasonSky.css';

const spring = [
  '#191632',
  '#625495',
  '#db94be',
  '#ffd7ae',
  '#ffeafc',
  '#413263',
  '#211933',
];
const autumn = [
  '#250f26',
  '#80264f',
  '#fa836e',
  '#ffca8c',
  '#fff0d6',
  '#6d2644',
  '#30142a',
];
const scatter = (n: number, point: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => point(i)).join('');
const sky = scatter(
  113,
  (i) =>
    'M' +
    ((i * 131) % 421) +
    ' ' +
    ((i * 61) % 104) +
    'h' +
    (0.32 + (i % 3) * 0.35),
);
const stars = scatter(
  14,
  (i) =>
    'M' +
    (150 + ((i * 97) % 267)) +
    ' ' +
    (7 + ((i * 19) % 81)) +
    'q0 3 2 3q-2 0 -2 3q0 -3 -2 -3q2 0 2 -3Z',
);
const waves = scatter(
  110,
  (i) =>
    'M' +
    ((i * 137) % 416) +
    ' ' +
    (134 + ((i * 29) % 51)) +
    'h' +
    (1 + (i % 19)),
);
const reflection = scatter(
  37,
  (i) =>
    'M' +
    (319 + Math.round(Math.cos(i * 25.4) * (i + 1) * 0.62) - (i % 10)) +
    ' ' +
    (134 + i * 1.4) +
    'h' +
    (2 + ((i * 3) % 14)),
);
const trees = scatter(95, (i) => {
  const x = 170 + i * 2.7;
  const h = Math.round(
    (5 + Math.abs(x - 310) * 0.11) * (0.6 + ((i * 13) % 17) / 20),
  );
  return 'M' + x.toFixed(1) + ' 137l3 -' + (h + 2) + 'l3 ' + (h + 2) + 'Z';
});

// A single illustrated horizon changes with the selected term. Orbit, water
// and starlight move independently without a per-frame script.
export const SeasonSky = memo(function SeasonSky({
  season,
}: {
  season: Season;
}) {
  const id = 'season' + useId().replace(/[^a-z0-9]/gi, '');
  const fill = (s: string) => 'url(#' + id + s + ')';
  const [top, mid, edge, light, sun, ridge, bank] =
    season === 'spring' ? spring : autumn;
  return (
    <div class="se-sky" data-season={season} aria-hidden="true">
      <svg viewBox="0 0 420 184" preserveAspectRatio="xMaxYMid slice">
        <defs>
          <linearGradient id={id + 'sky'} x2="0" y2="1">
            <stop stop-color={top} />
            <stop offset=".45" stop-color={mid} />
            <stop offset=".72" stop-color={edge} />
            <stop offset="1" stop-color={light} />
          </linearGradient>
          <linearGradient id={id + 'water'} x2="0" y2="1">
            <stop stop-color={edge} />
            <stop offset=".28" stop-color={mid} />
            <stop offset="1" stop-color={top} />
          </linearGradient>
          <linearGradient id={id + 'moon'} x1=".2" y1="0" x2=".8" y2="1">
            <stop stop-color={sun} />
            <stop offset=".53" stop-color={light} />
            <stop offset="1" stop-color={edge} />
          </linearGradient>
          <radialGradient id={id + 'halo'}>
            <stop stop-color={sun} />
            <stop offset=".38" stop-color={edge} stop-opacity=".85" />
            <stop offset="1" stop-color={light} stop-opacity="0" />
          </radialGradient>
          <linearGradient id={id + 'shade'}>
            <stop stop-color={top} />
            <stop offset=".35" stop-color={top} stop-opacity=".88" />
            <stop offset=".78" stop-color={top} stop-opacity="0" />
          </linearGradient>
        </defs>
        <rect width="420" height="136" fill={fill('sky')} />
        <circle cx="320" cy="79" r="115" fill={fill('halo')} />
        <path d={sky} stroke={sun} stroke-linecap="round" opacity=".8" />
        <path class="se-stars" d={stars} fill={sun} />
        <g stroke={sun} fill="none" stroke-width=".65">
          <circle cx="320" cy="79" r="66" opacity=".28" />
          <circle
            cx="320"
            cy="79"
            r="61"
            stroke-dasharray=".8 4.5"
            opacity=".75"
          />
          <circle cx="320" cy="79" r="49" opacity=".48" />
          <path
            d="M206 113Q296 40 410 42M208 109Q292 46 416 44"
            opacity=".44"
          />
        </g>
        <circle
          cx="320"
          cy="79"
          r="39"
          fill={fill('moon')}
          stroke={sun}
          stroke-width=".8"
        />
        <path
          fill={sun}
          opacity=".35"
          d="M272 86q27 -6 49 -6l40 -3q-20 1 -47 1zm26 8 70 -8 -34 6zM305 101l88 -4 -38 -1z"
        />
        <g class="se-orbit" fill={sun}>
          <circle cx="320" cy="13" r="14" fill={fill('halo')} />
          <path d="M320 4Q320 13 328 13Q320 13 320 22Q320 13 312 13Q320 13 320 4" />
          <circle cx="259" cy="54" r="2" />
          <circle cx="382" cy="56" r="1.7" />
        </g>
        <path
          fill={ridge}
          opacity=".58"
          d="M0 102L179 64 218 96 233 92 252 105 273 95 290 107 299 106 321 117 333 112 344 114 367 102 380 107 400 91 420 98V135H0Z"
        />
        <path
          fill={light}
          opacity=".6"
          d="M262 102l11 -7 17 12 -14 -6 -3 2 -1 -4zM346 113l21 -11 8 4 -8 -1 -4 5 -3 -1z"
        />
        <path
          fill={ridge}
          d="M0 95L173 76Q206 106 225 103T287 119L313 131 347 119Q367 121 393 98L420 74V135H0Z"
        />
        <path
          fill={bank}
          d="M0 96L175 105 222 114 275 128 318 134H0ZM420 99L391 106 366 123 331 134H420Z"
        />
        <path fill={bank} d={trees} />
        <rect y="134" width="420" height="50" fill={fill('water')} />
        <path
          d={waves}
          fill="none"
          stroke={sun}
          stroke-width=".68"
          opacity=".36"
        />
        <path
          class="se-shimmer"
          d={reflection}
          fill="none"
          stroke={sun}
          stroke-width="1.2"
          stroke-linecap="round"
        />
        <path
          fill={top}
          d="M420 113L392 132 366 139 387 141 365 149 414 146 389 159 358 172 337 184H420ZM0 115L237 126 277 139 243 144 287 148 254 154 294 175 324 184H0Z"
        />
        <rect width="420" height="184" fill={fill('shade')} />
        <g fill={light} opacity=".9">
          <path d="M220 70Q226 69 230 74Q235 69 242 70Q234 71 230 77Q226 71 220 70M242 58Q245 57 249 60Q253 55 259 57Q253 57 249 63Q245 59 242 58" />
        </g>
      </svg>
    </div>
  );
});
