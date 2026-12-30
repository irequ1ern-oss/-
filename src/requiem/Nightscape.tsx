import { memo } from 'preact/compat';
import { useId } from 'preact/hooks';

export type Light = 'night' | 'dawn' | 'day' | 'dusk';
export type Sky = 'clear' | 'rain' | 'snow';
export function precipitation(code?: number): Sky {
  if (code === undefined) return 'clear';
  if ((code >= 71 && code <= 77) || code === 85 || code === 86) return 'snow';
  if (code >= 51) return 'rain';
  return 'clear';
}
const colors = {
  night: ['#121020', '#302455', '#7e5d9c', '#ffabb1', '#f9e3ff'],
  dawn: ['#21152d', '#7c3e6e', '#fa8d80', '#ffb888', '#fff6cb'],
  day: ['#19152e', '#554576', '#a476a5', '#ffc0bb', '#ffeec8'],
  dusk: ['#1b1020', '#5b2246', '#bf5575', '#ffad8b', '#ffe4cd'],
};
const stars = Array.from({ length: 67 }, (_, i) => ({
  x: (i * 1931) % 466,
  y: (i * 4217) % 114,
  r: i % 10 === 0 ? 1.14 : 0.36 + (i % 5) * 0.1,
}));
const lights = Array.from({ length: 89 }, (_, i) => ({
  x: (i * 891) % 462,
  y: 120 + (i % 4) * 2,
}));
const ripples = Array.from({ length: 57 }, (_, i) => ({
  x: (i * 4187) % 447,
  y: 139 + ((i * 131) % 46),
  w: 2 + ((i * 229) % 32),
}));
const drops = Array.from({ length: 64 }, (_, i) => ({
  x: (i * 757) % 486,
  y: (i * 881) % 260,
}));
const roofs = Array.from({ length: 42 }, (_, i) => {
  const x = i * 12,
    y = 112 + ((i * 127) % 14);
  return 'M' + x + ' 135V' + y + 'h2v-3h7v3h4V135Z';
}).join('');
const star = 'M0 -5Q.7 -.35 4 0Q.55 .35 0 5Q-.55 .35 -4 0Q-.7 -.35 0 -5';
/** The bridge, spire and dome share one waterline. Instance-local paint IDs also work in dialogs. */
export const Nightscape = memo(function Nightscape({
  light,
  sky = 'clear',
  feature = 'day',
  mini = false,
}: {
  light: Light;
  sky?: Sky;
  feature?: 'day' | 'cover' | 'live';
  mini?: boolean;
}) {
  const uid = useId().replace(/:/g, '');
  const fill = (k: string) => 'url(#' + uid + k + ')';
  const [top, skyline, air, amber, glow] = colors[light];
  const cover = feature === 'cover',
    midnight = light === 'night';
  const x = cover ? 321 : feature === 'live' ? 346 : 230;
  const y = cover ? 64 : feature === 'live' ? 58 : 61;
  const radius = cover ? 33 : 23;
  return (
    <svg
      class="v7-neva"
      aria-hidden="true"
      data-feature={feature}
      data-sky={sky}
      viewBox="0 0 460 196"
      preserveAspectRatio="xMidYMid slice"
    >
      <defs>
        <mask
          id={uid + 'phase'}
          maskUnits="userSpaceOnUse"
          x="-35"
          y="-35"
          width="70"
          height="70"
        >
          <rect x="-35" y="-35" width="70" height="70" fill="white" />
          <circle
            cx={radius * 0.44}
            cy={-radius * 0.29}
            r={radius * 0.85}
            fill="black"
          />
        </mask>
        <linearGradient id={uid + 'sky'} x2="0" y2="1">
          <stop stop-color={top} />
          <stop offset=".35" stop-color={skyline} />
          <stop offset=".6" stop-color={air} />
          <stop offset=".7" stop-color={amber} />
          <stop offset=".71" stop-color={skyline} />
          <stop offset="1" stop-color="#110c14" />
        </linearGradient>
        <radialGradient id={uid + 'glow'}>
          <stop stop-color={glow} stop-opacity=".85" />
          <stop offset=".34" stop-color={amber} stop-opacity=".38" />
          <stop offset="1" stop-color={amber} stop-opacity="0" />
        </radialGradient>
        <linearGradient id={uid + 'orb'} x1=".2" y1="0" x2=".8" y2="1">
          <stop stop-color="#fff5db" />
          <stop offset=".43" stop-color={glow} />
          <stop offset=".84" stop-color={amber} />
          <stop offset="1" stop-color={air} />
        </linearGradient>
        <linearGradient id={uid + 'mist'} x2="0" y2="1">
          <stop stop-color={midnight ? '#58ffd7' : glow} stop-opacity="0" />
          <stop
            offset="1"
            stop-color={midnight ? '#87ffe1' : air}
            stop-opacity=".65"
          />
        </linearGradient>
        <linearGradient id={uid + 'shade'} x2="0" y2="1">
          <stop offset=".33" stop-color="#120c18" stop-opacity="0" />
          <stop offset="1" stop-color="#100c14" />
        </linearGradient>
      </defs>
      <path fill={fill('sky')} d="M0 0H460V196H0Z" />
      <ellipse cx={x} cy={y + 14} rx="154" ry="92" fill={fill('glow')} />
      {!mini && (
        <g fill={glow} opacity={light === 'day' ? '.42' : '.9'}>
          {stars.map(({ x, y, r }) => (
            <circle key={x} cx={x} cy={y} r={r} />
          ))}
          <path d={star} transform="translate(132 42)" />
          <path d={star} transform="translate(280 31) scale(.8)" />
        </g>
      )}
      <g
        class="v7-clouds"
        fill={fill('mist')}
        opacity={midnight ? '.82' : '.56'}
      >
        <path d="M-50 -7H490V72Q403 90 298 47T79 67Q1 87 -50 61Z" />
        <path d="M-70 3H472V92Q413 63 327 68T89 47Q-30 20 -70 82Z" />
      </g>
      <g transform={'translate(' + x + ' ' + y + ')'}>
        <g class="v7-orb">
          {cover && (
            <ellipse
              rx="72"
              ry="13"
              transform="rotate(-23)"
              stroke={glow}
              fill="none"
              stroke-opacity=".68"
              stroke-width=".8"
            />
          )}
          <circle
            mask={midnight ? fill('phase') : undefined}
            r={radius}
            fill={fill('orb')}
          />
          {!cover && (
            <g
              transform="rotate(-17)"
              stroke={glow}
              fill="none"
              stroke-width=".58"
            >
              <ellipse rx="47" ry="10" opacity=".8" />
              <circle cx="-38" cy="6" r="1.7" fill={glow} />
              <circle r={radius + 6} opacity=".22" />
            </g>
          )}
          {cover ? (
            <g transform="rotate(-23)" stroke={glow} fill="none">
              <path
                d="M-72 0A72 13 0 0 0 72 0"
                stroke-width="2.4"
                opacity=".8"
              />
              <path d="M-81 0A81 16 0 0 0 81 0" stroke-width=".45" />
              <circle cx="-55" cy="8" r="2" fill={glow} />
            </g>
          ) : (
            <g fill={glow}>
              <path d={star} transform="translate(32 -14)" />
              <path d={star} transform="translate(-36 12) scale(.75)" />
            </g>
          )}
        </g>
      </g>
      <g class="v7-mist" fill={glow} opacity=".22">
        <path d="M-50 79Q18 89 83 78T241 83Q81 78 46 92ZM230 58Q289 65 347 55T522 55Q430 53 375 61T230 58Z" />
        <path d="M52 96Q184 86 264 90T526 72L506 81Q347 100 252 94T52 96Z" />
      </g>
      <path d={roofs} fill="#311932" opacity=".58" />
      <g fill="#24152a">
        <g transform="translate(24 -9)">
          <rect x="36" y="130" width="40" height="14" />
          <path d="M-15 135V115H30V111H43V93H47V85Q49 75 54 74V66H57V74Q62 75 64 85V93H68V111H80V122H105V128H146V132H200V135ZM42 107H69L56 98Z" />
          <path d="M23 111H86V115H23ZM42 93H69V96H42ZM45 84H66V86H45ZM55 59H56V71H55Z" />
        </g>
        <g transform="translate(-18 -4)">
          <path d="M324 132V121H338V114H347V109H368V98H373V87L376 68V59L378 30L380 59V69L383 87V98H388V113H396V119H403V111H414V122H442V109H465V135Z" />
          <path d="M371 86H385V89H371ZM373 69H383V72H373Z" />
        </g>
      </g>
      <g fill={amber} opacity=".9">
        <circle transform="translate(-18 -4)" cx="378" cy="32" r="1.25" />
        <circle transform="translate(-18 -4)" cx="378" cy="94" r="2.7" />
        <path
          transform="translate(24 -9)"
          d="M47 88H48V92H47ZM52 87H53V92H52ZM57 87H58V92H57ZM62 88H63V92H62Z"
        />
        {!mini &&
          lights.map(({ x, y }) => (
            <rect key={x} x={x} y={y} width={x % 4 ? 1.6 : 3} height="1.4" />
          ))}
      </g>
      <path
        fill="#170f20"
        d="M-2 129H79V132H128V136H327V130H426V124H466V139H-2Z"
      />
      <g opacity=".8">
        <ellipse cx={x} cy="148" rx="66" ry="30" fill={fill('glow')} />
        <g class="v7-water" stroke={amber} stroke-linecap="round">
          {ripples.slice(0, mini ? 17 : 57).map(({ x, y, w }) => (
            <path
              key={x}
              d={'M' + x + ' ' + y + 'h' + w}
              opacity={y % 2 ? '.44' : '.25'}
              stroke-width={y % 3 ? '.63' : '1.4'}
            />
          ))}
          {[43, 63, 378, 401, x].map((x) => (
            <path
              key={x}
              transform={'translate(' + x + ' 0)'}
              d="M-5 141h12m-10 3h7m-11 3h10m-3 4h6m-13 5h12m-4 5h2"
              opacity=".65"
            />
          ))}
        </g>
      </g>
      <path
        fill="#180f1e"
        fill-rule="evenodd"
        d="M-5 119Q230 97 465 119V144H449Q425 107 397 144H382Q342 96 301 144H288Q230 91 172 144H159Q118 96 78 144H63Q35 107 11 144H-5Z"
      />
      <path
        stroke={amber}
        fill="none"
        stroke-width=".95"
        d="M-5 116Q230 93 465 116"
      />
      {!mini && (
        <g>
          {[20, 70, 115, 165, 230, 295, 345, 390, 440].map((x) => (
            <g
              key={x}
              transform={
                'translate(' + x + ' ' + (105 + (x - 230) ** 2 / 4800) + ')'
              }
            >
              <path stroke="#160e1c" d="M0 2V-10m-3 2q3 4 6 0" />
              <circle r="8" cy="-9" fill={fill('glow')} class="v7-lamp" />
              <circle r="1.35" cy="-10" fill={glow} />
            </g>
          ))}
        </g>
      )}
      <path
        fill={fill('shade')}
        d="M0 0H460V196H0Z"
        opacity={cover ? '.36' : '.77'}
      />
      {!mini && sky !== 'clear' && (
        <g class="v7-precip" fill="#fff3ef" stroke="#fef6ff" opacity=".72">
          {drops.map(({ x, y }, i) =>
            sky === 'snow' ? (
              <circle
                key={i}
                cx={x}
                cy={y - 65}
                r={(i % 3) * 0.38 + 0.45}
                stroke="none"
              />
            ) : (
              <path
                key={i}
                d={'M' + x + ' ' + (y - 65) + 'l-2 9'}
                stroke-width=".62"
                opacity=".67"
              />
            ),
          )}
        </g>
      )}
    </svg>
  );
});
