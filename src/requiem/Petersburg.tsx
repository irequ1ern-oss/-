import { memo } from 'preact/compat';
import { useId } from 'preact/hooks';
import type { Light, Sky } from './Nightscape';

const palette = {
  dawn: ['#211127', '#693760', '#dc7584', '#ffc18e', '#ffe7ba'],
  day: ['#21162e', '#584471', '#bc7798', '#ffc6ac', '#fff0ca'],
  dusk: ['#230f24', '#652143', '#ce5367', '#ffab82', '#ffdea0'],
  night: ['#100f22', '#272347', '#614683', '#c081a4', '#eee1ff'],
};
const path = (n: number, point: (i: number) => string) =>
  Array.from({ length: n }, (_, i) => point(i)).join('');
const windows = path(52, (i) => 'M' + (i * 10 - 10) + ' 169h4m-4 4h4');
const ripples = path(
  134,
  (i) =>
    'M' +
    (((i * 131) % 706) - 110) +
    ' ' +
    (202 + ((i * 31) % 44)) +
    'h' +
    (2 + (i % 20)),
);
const glints = path(
  42,
  (i) =>
    'M' +
    (350 + Math.round(Math.cos(i * 125) * i * 0.83)) +
    ' ' +
    (202 + i) +
    'h' +
    (3 + ((i * 7) % 25)),
);
const stars = path(
  81,
  (i) =>
    'M' +
    ((i * 71) % 480) +
    ' ' +
    ((i * 53) % 117) +
    'h' +
    (i % 3 === 0 ? 1.4 : 0.6),
);
const particles = (rain: boolean, n: number) =>
  path(
    n,
    (i) =>
      'M' +
      (((i * 313) % 744) - 128) +
      ' ' +
      (((i * 173) % 464) - 168) +
      (rain ? 'l-2 7' : 'h.3'),
  );

// The train and weather each move as a single layer. No canvas loop or per-particle timers.
export const Petersburg = memo(function Petersburg({
  light,
  sky,
  train = true,
}: {
  light: Light;
  sky: Sky;
  train?: boolean;
}) {
  const id = 'neva' + useId().replace(/[^a-z0-9]/gi, '');
  const paint = (x: string) => 'url(#' + id + x + ')';
  const [high, mid, haze, edge, sun] = palette[light];
  const night = light === 'night';
  const rain = sky === 'rain';
  return (
    <div
      class="sp-city"
      aria-hidden="true"
      data-sky={sky}
      style={{
        background:
          'linear-gradient(' +
          high +
          ',' +
          mid +
          ' 43%,' +
          haze +
          ' 61%,' +
          edge +
          ' 75%,#211328 90%)',
      }}
    >
      <svg viewBox="0 0 480 246" preserveAspectRatio="xMidYMax meet">
        <defs>
          <radialGradient id={id + 'halo'}>
            <stop stop-color={sun} stop-opacity=".85" />
            <stop offset="1" stop-color={edge} stop-opacity="0" />
          </radialGradient>
          <linearGradient id={id + 'water'} x2="0" y2="1">
            <stop stop-color={haze} />
            <stop offset="1" stop-color={high} />
          </linearGradient>
          <linearGradient id={id + 'orb'} x2=".2" y2="1">
            <stop stop-color={sun} />
            <stop offset="1" stop-color={edge} />
          </linearGradient>
          <linearGradient id={id + 'beam'}>
            <stop stop-color={sun} stop-opacity=".88" />
            <stop offset="1" stop-color={sun} stop-opacity="0" />
          </linearGradient>
          <pattern
            id={id + 'blocks'}
            width="112"
            height="53"
            patternUnits="userSpaceOnUse"
          >
            <path
              d="M0 54V5h12v-8h8V5h18V-6h13V8h17V0h19v12h17V4h8V54"
              fill="#2a182e"
            />
            <path
              d="M5 11h28m-28 4h28m10-5h7m8 2h30m-30 4h30m8 1h16"
              stroke={edge}
              stroke-width="1.6"
              stroke-dasharray="2 3"
              opacity=".68"
            />
          </pattern>
          <g id={id + 'car'}>
            <rect
              y="-15"
              width="59"
              height="13"
              rx="2.5"
              fill="#642c49"
              stroke="#ffb5ad"
              stroke-width=".65"
            />
            <path d="M1-4H58M2-14H57" stroke="#e99681" stroke-width="1.3" />
            <path
              d="M4-9H56"
              stroke="#fff2bd"
              stroke-width="5.2"
              stroke-dasharray="4.8 1.8"
            />
            <path d="M10-13V-3M49-13V-3" stroke="#1b1323" stroke-width="4" />
            <path d="M10-12v5M49-12v5" stroke="#ffc99e" stroke-width="1.8" />
            <path
              d="M6-1h9m29 0h9"
              stroke="#150f1e"
              stroke-width="3"
              stroke-linecap="round"
            />
          </g>
          <g id={id + 'lamp'}>
            <path
              d="M0 0v-22m-4 0h8M0-29v4"
              stroke="#211425"
              stroke-width="1.25"
            />
            <circle cy="-23" r="10" fill={paint('halo')} />
            <path d="M-2-26h4l-1 5h-2Z" fill="#fff1bc" />
          </g>
        </defs>
        <path
          d={stars}
          fill="none"
          stroke="#fff1eb"
          stroke-linecap="round"
          opacity={night ? 0.78 : 0.4}
        />
        <circle cx="356" cy="127" r="128" fill={paint('halo')} />
        <circle cx="356" cy="127" r="46" fill={paint('orb')} />
        {night && <circle cx="370" cy="118" r="38" fill={haze} opacity=".82" />}
        <g fill="none" stroke={sun} opacity=".58" stroke-width=".55">
          <circle cx="356" cy="127" r="51" stroke-dasharray="145 6 1 4" />
          <path d="M175 153Q325 145 480 70M269 157L480 86" />
        </g>
        <g fill={sun}>
          <path d="M286 76q1 7 6 8-5 1-6 8-1-7-6-8 5-1 6-8M409 96q1 5 4 6-3 1-4 6-1-5-4-6 3-1 4-6" />
        </g>
        <path
          class="sp-cloud"
          fill="#f3b4be"
          opacity=".28"
          d="M130 125q43-6 60-5t17-5q25-12 44-1 40 4 89 4Zm177 12q26-7 76-5 15-7 30-7 18 2 37-3l80 8Zm-50-39 26-3-7-3 42 5Z"
        />
        <g fill={mid}>
          <path
            opacity=".6"
            d="M-200 164h402v-7h27v-8h7v3h18v-7h6v-7h2v7h7v9h22v-4h30v6h23v-7h17v6h27v-16h4v-8h4v10h6v10h40v-4h75v8h213v35h-930Z"
          />
          <path d="M240 181v-21h13v-10h8v-10h3v-14h2l2-11 2 11h2v14h3v16h20v25Zm83 0v-25h9v-8h4v-6h2v6h4v5h19v5h5v23Z" />
        </g>
        <g fill="#301c36">
          <path d="M281 174v-13h9v-17h4v-19h2v-8h2l4-45 3 45h2v8h2v19h4v17h12v13Z" />
          <path
            d="M302 75V62m-3 6 6-3m-6-3 5 2"
            stroke="#3b263d"
            stroke-width="1.5"
          />
          <path
            d="M291 147h22m-19-20h15m-12-10h10m-9 22v-7m7 7v-7m-10 18v10m5-10v10m6-10v10"
            stroke={edge}
            stroke-width=".8"
            opacity=".92"
          />
          <circle cx="302" cy="142" r="2" fill={sun} />
          <path d="M373 166v-8h6v-12h5q1-22 15-25v-6h4v6q14 3 15 25h5v12h7v8Zm53 0v-20h6v-4h3v4h5v17Z" />
          <path
            d="M401 117v-11m-3 4h6m-22 36h38m-39 4h40m-41 7h44"
            fill="none"
            stroke="#342036"
            stroke-width="1.4"
          />
          <path
            d="M384 153h35"
            stroke={edge}
            stroke-width="5.5"
            stroke-dasharray="2 3"
            opacity=".87"
          />
          <path
            d="M400 122q-9 7-9 22m11-22q10 8 10 22"
            fill="none"
            stroke={edge}
            opacity=".46"
          />
        </g>
        <path d="M-200 159H730v22H-200Z" fill={paint('blocks')} />
        <path
          d={windows}
          stroke="#ffc986"
          opacity={night ? 0.95 : 0.53}
          stroke-width="1.55"
        />
        <path d="M-200 179H730v68H-200Z" fill={paint('water')} />
        <path d={ripples} stroke={sun} stroke-width=".75" opacity=".33" />
        <path
          class="sp-glints"
          d={glints}
          stroke={sun}
          stroke-width="1.1"
          opacity=".78"
        />
        <g fill="none">
          <path d="M-200 197H730" stroke="#1b1122" stroke-width="8" />
          <path d="M-200 195H730" stroke="#faac96" stroke-width=".8" />
          <path
            d="M-200 191H730"
            stroke="#221427"
            stroke-width="3"
            stroke-dasharray="1 3"
          />
          <path d="M-200 190H730" stroke="#391e31" />
          <path
            d={path(9, (i) => 'M' + (i * 115 - 230) + ' 239q47-81 115 0')}
            stroke="#180f20"
            stroke-width="8"
          />
          <path
            d={path(9, (i) => 'M' + (i * 115 - 230) + ' 239q47-81 115 0')}
            stroke="#f49a93"
            opacity=".45"
          />
        </g>
        <path
          d={path(9, (i) => 'M' + (i * 115 - 247) + ' 200h29l-4 25h-21Z')}
          fill="#190f21"
        />
        {train && (
          <g class="sp-train">
            <use href={'#' + id + 'car'} x="-122" />
            <use href={'#' + id + 'car'} x="-61" />
            <use href={'#' + id + 'car'} />
            <path
              d="M58-15h8q3 0 11 11l-2 2H58"
              fill="#752c47"
              stroke="#ffa891"
            />
            <path d="M61-13h5l4 5h-9Z" fill="#ffdda5" />
            <path d="M75-5l56-10V1H75Z" fill={paint('beam')} />
            <circle cx="75" cy="-5" r="1.8" fill="#fff5c3" />
            <path
              d="M-29-15l-7-5 7-5h11m-13-1h19"
              stroke="#31172c"
              stroke-width="1.5"
              fill="none"
            />
          </g>
        )}
        {[-119, -4, 111, 226, 341, 456, 571].map((x) => (
          <use key={x} href={'#' + id + 'lamp'} x={x} y="193" />
        ))}
        <path d="M-200 188H730" stroke="#201626" stroke-width="1.1" />
        {sky !== 'clear' && (
          <g stroke="#fff5fb" stroke-linecap="round">
            <path
              class="sp-fall"
              d={particles(rain, 194)}
              stroke-width={rain ? 0.7 : 1.55}
              opacity=".45"
            />
            <path
              class="sp-fall sp-near"
              d={particles(rain, 60)}
              stroke-width={rain ? 1 : 2.5}
              opacity=".73"
            />
          </g>
        )}
      </svg>
    </div>
  );
});
