import { memo } from 'preact/compat';

// A single moving train over a static riverside skyline. No drawing loop.
const windows = Array.from(
  { length: 54 },
  (_, i) =>
    'M' +
    (92 + ((131 * i) % 342)) +
    ' ' +
    (152 + (i % 3) * 3) +
    'h' +
    (0.9 + (i % 4)),
).join('');
const water = Array.from(
  { length: 53 },
  (_, i) =>
    'M' +
    (220 + ((123 * i) % 215)) +
    ' ' +
    (183 + ((i * 29) % 40)) +
    'h' +
    (2 + ((i * 41) % 27)),
).join('');
const shimmer = Array.from(
  { length: 23 },
  (_, i) =>
    'M' +
    (321 + Math.cos(i * 83) * i * 1.1) +
    ' ' +
    (183 + i * 1.8) +
    'h' +
    (3 + ((i * 7) % 19)),
).join('');
const lights = Array.from(
  { length: 22 },
  (_, i) => 'M' + i * 5.9 + ' 0h3.8',
).join('');
export const RailSky = memo(function RailSky() {
  return (
    <svg
      class="sv-railsky"
      viewBox="0 0 440 224"
      preserveAspectRatio="xMaxYMid slice"
      aria-hidden="true"
    >
      <defs>
        <radialGradient id="sv-evening" cx=".75" cy=".65" r=".7">
          <stop stop-color="var(--sv-near)" />
          <stop offset=".46" stop-color="var(--sv-far)" stop-opacity=".85" />
          <stop offset="1" stop-color="var(--sv-far)" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="sv-solar" x2=".28" y2="1">
          <stop stop-color="#fff5df" />
          <stop offset=".56" stop-color="var(--sv-sun)" />
          <stop offset="1" stop-color="var(--sv-near)" />
        </linearGradient>
        <linearGradient id="sv-river" x1="0" x2="0" y2="1">
          <stop stop-color="var(--sv-near)" />
          <stop offset="1" stop-color="#241221" />
        </linearGradient>
        <linearGradient id="sv-headlight">
          <stop stop-color="#ffdea6" stop-opacity=".75" />
          <stop offset="1" stop-color="#ffb28e" stop-opacity="0" />
        </linearGradient>
        <g id="sv-tower" fill="currentColor">
          <path d="M-17 0V-8L-11-12V-22H-9V-27Q-7-39-2-41V-45H2V-41Q7-39 9-27V-22H11V-12L17-8V0Z" />
          <path
            d="M0-45V-52M-3-50H3M-12-22H12"
            fill="none"
            stroke="currentColor"
            stroke-width="1.25"
          />
          <path
            d="M-7-19V-13M-4-19V-13M-1-19V-13M2-19V-13M5-19V-13"
            stroke="#ffbf9d"
            stroke-width=".8"
            opacity=".56"
          />
        </g>
      </defs>
      <path d="M0 0H440V224H0Z" fill="url(#sv-evening)" />
      <g class="sv-orbit">
        <circle cx="330" cy="127" r="44" fill="#ffdeb4" opacity=".09" />
        <circle cx="330" cy="127" r="39" fill="url(#sv-solar)" />
        <g stroke="var(--sv-sun)" stroke-width=".55" fill="none" opacity=".72">
          <circle cx="330" cy="127" r="48" stroke-dasharray="1 3" />
          <ellipse
            cx="330"
            cy="127"
            rx="88"
            ry="17"
            transform="rotate(-25 330 127)"
          />
        </g>
        <path
          fill="#fff3cd"
          d="M380 81Q380 94 390 95Q380 96 380 107Q379 96 370 95Q379 94 380 81M287 64Q287 70 292 70Q287 70 287 77Q287 71 282 70Q287 70 287 64"
        />
      </g>
      <path
        opacity=".42"
        fill="#ffdecb"
        d="M236 111L311 108L344 111H282ZM311 128L406 122L448 127H367ZM270 136L338 133L352 136Z"
      />
      <path
        fill="var(--sv-far)"
        d="M0 161L133 142L197 150L240 137L247 141L285 132L302 139L332 146L362 139L387 135L426 118L440 120V184H0Z"
      />
      <path
        fill="#492039"
        d="M202 169V149H212V140H225V144H237V132H252V149H268V144H289V151H305V145H315V151H329V142H334V148H362V135H374V149H397V130H410V151H426V128H440V167Z"
      />
      <use
        href="#sv-tower"
        transform="translate(358 155) scale(.8)"
        style={{ color: '#442038' }}
      />
      <g fill="#2a172c">
        <path d="M271 148V135H277V119H280L282 110L284 119H287V135H293V149ZM281 115L282 79L283 115Z" />
        <path d="M103 148H230V144H246V151H262V141H275V145H299V149H316V155H344V149H354V146H383V136H405V147H429V139H442V182H103Z" />
        <path d="M383 136L394 124L405 136Z" />
      </g>
      <use
        href="#sv-tower"
        transform="translate(420 154) scale(1.34)"
        style={{ color: '#291729' }}
      />
      <path d={windows} stroke="#ffc598" stroke-width="1.3" opacity=".78" />
      <path d="M0 176H440V224H0Z" fill="url(#sv-river)" opacity=".55" />
      <path d={water} stroke="#fdd6cb" stroke-width=".74" opacity=".25" />
      <path d={shimmer} stroke="#ffd99b" stroke-width="1.1" opacity=".66" />
      <g fill="#160f1c">
        <path d="M0 170H440V176H0Z" />
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <path
            key={i}
            transform={'translate(' + i * 82 + ' 175)'}
            d="M0 0H82V15H78Q41-12 4 15H0Z"
          />
        ))}
        <path
          d="M189 170V145M268 170V145M347 170V145M426 170V145M180 144H436"
          stroke="#24111f"
          stroke-width="1.1"
        />
        <path
          d="M189 145q39 9 79 0q39 9 79 0q39 9 79 0"
          stroke="#291423"
          stroke-width=".65"
          fill="none"
        />
      </g>
      <g class="sv-train">
        <g transform="translate(208 162)">
          <path
            d="M-5-5H125Q133-5 138 5H-5Z"
            fill="#71364c"
            stroke="#ffb796"
            stroke-width=".8"
          />
          <path
            d="M-3 4H136M35 5V-5M75 5V-5M115 5V-5"
            stroke="#160e1b"
            stroke-width="1.7"
          />
          <path d={lights} stroke="#ffe0a6" stroke-width="3" />
          <path d="M136 2L173-1L174 8L136 4Z" fill="url(#sv-headlight)" />
          <circle cx="136" cy="3" r="1.6" fill="#fff4cc" />
        </g>
      </g>
    </svg>
  );
});
