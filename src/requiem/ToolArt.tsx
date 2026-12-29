// Decorative artwork stays behind the labels. Paths share a single 160×96 artboard.
const sparkle = 'M0-6Q.6-.6 5 0Q.6.6 0 6Q-.6.6-5 0Q-.6-.6 0-6';
export function NightRail() {
  return (
    <svg
      class="nt-night"
      aria-hidden="true"
      viewBox="0 0 400 150"
      preserveAspectRatio="xMaxYMid slice"
    >
      <defs>
        <linearGradient id="nt-dusk" x1="0" x2="0" y1="0" y2="1">
          <stop stop-color="#240f23" />
          <stop offset=".38" stop-color="#742745" />
          <stop offset=".66" stop-color="#fb9185" />
          <stop offset=".94" stop-color="#321424" />
        </linearGradient>
        <radialGradient id="nt-corona">
          <stop stop-color="#ffd59f" stop-opacity=".85" />
          <stop offset=".36" stop-color="#ff9072" stop-opacity=".5" />
          <stop offset="1" stop-color="#fb627e" stop-opacity="0" />
        </radialGradient>
        <linearGradient id="nt-shade">
          <stop stop-color="#231520" />
          <stop offset=".32" stop-color="#2a1523" stop-opacity=".97" />
          <stop offset=".70" stop-color="#26111b" stop-opacity="0" />
        </linearGradient>
        <linearGradient id="nt-disc" x2=".25" y2="1">
          <stop stop-color="#fff5ce" />
          <stop offset="1" stop-color="#ffa78f" />
        </linearGradient>
        <path
          id="nt-fir"
          d="M0 0l-2 7 1-1-3 6 2-1-4 7 4-2-5 8 6-2v5h2v-5l6 2-5-8 4 2-4-7 2 1-3-6 1 1z"
        />
      </defs>
      <path fill="url(#nt-dusk)" d="M0 0h400v150H0z" />
      <circle cx="305" cy="59" r="115" fill="url(#nt-corona)" />
      {Array.from({ length: 64 }, (_, i) => (
        <circle
          key={i}
          cx={115 + ((i * 137) % 281)}
          cy={4 + ((i * i * 31 + 7 * i) % 76)}
          r={i % 4 === 0 ? 0.85 : 0.45}
          fill="#ffefdb"
          opacity={0.48 + (i % 6) / 12}
        />
      ))}
      <g class="nt-orbit">
        <circle
          cx="305"
          cy="59"
          r="36"
          fill="none"
          stroke="#ffe0bf"
          stroke-width=".45"
          opacity=".65"
        />
        <path
          d="M315 31a30 30 0 1 0 18 39 28 28 0 0 1-18-39"
          fill="url(#nt-disc)"
        />
        <ellipse
          rx="65"
          ry="11"
          cx="305"
          cy="59"
          transform="rotate(-20 305 59)"
          stroke="#ffdfcf"
          stroke-width=".56"
          fill="none"
        />
        <g fill="#fff5d5" class="nt-glint">
          <path d={sparkle} transform="translate(317 52) scale(1.7)" />
          <path d={sparkle} transform="translate(341 19) scale(.8)" />
          <path d={sparkle} transform="translate(258 43) scale(.66)" />
          <circle cx="355" cy="34" r="1.8" />
          <circle cx="256" cy="84" r="1.8" />
        </g>
      </g>
      <path
        fill="#9e4251"
        d="M0 117 204 55 223 73 248 62 291 96 320 88 365 61 385 70 400 65V150H0"
      />
      <path
        fill="#562139"
        d="M0 88 171 50 201 78 244 48 260 65 270 69 294 93 318 99 352 72 364 75 400 45V150H0"
      />
      <path
        fill="#ffa598"
        opacity=".42"
        d="m210 73 34-25 16 17 10 4 24 24-31-21-3 3-16-21-3 10-2-4zm108 26 34-27-4 9-4-1zm46-24 36-30-10 14-7 2-1 6-5-2z"
      />
      <path
        fill="#34152a"
        d="M0 80 192 55 227 91 250 83 283 102 315 111 345 92 378 84 400 58V150H0"
      />
      <path
        fill="#220f20"
        d="M0 96 204 77 259 108 292 115 320 118 360 99 400 80V150H0"
      />
      <path fill="#753343" d="M239 111h103l-9 4 27 3-51 8 51 9-91 4z" />
      {Array.from({ length: 17 }, (_, i) => (
        <path
          key={i}
          d={
            'M' +
            (302 + ((i * 17) % 19) - 13 - i / 2) +
            ' ' +
            (111 + i * 1.35) +
            'h' +
            (4 + ((i * 13) % 27))
          }
          stroke="#fba385"
          stroke-width=".85"
          opacity={0.68 - i * 0.036}
        />
      ))}
      <g fill="#190f1c">
        <path d="M0 98 216 89 255 118 288 123 310 134 400 99V150H0" />
        {Array.from({ length: 28 }, (_, i) => (
          <use
            key={i}
            href="#nt-fir"
            transform={
              'translate(' +
              (336 + i * 2.5) +
              ' ' +
              (124 - i * 1.49 - (i % 4) * 3) +
              ') scale(' +
              (0.34 + i * 0.027 + (i % 4) * 0.12) +
              ')'
            }
          />
        ))}
        <path d="M363 94V67H380V94M359 70H384V72H359M364 65v-4a7 7 0 0 1 15 0v4zM370 56l10-15 4 3-9 13M360 65H383V67H360" />
        <path stroke="#ffba7d" d="M367 74v5m4-5v5m4-5v5m-8 4v3m8-3v3" />
      </g>
      <path fill="#120b14" d="M0 116 190 96 267 122 345 143 400 117V150H0" />
      <path fill="url(#nt-shade)" d="M0 0h400v150H0z" />
    </svg>
  );
}

export type ToolId = 'subjects' | 'tasks' | 'transit' | 'room' | 'oracle';
function Engraving({
  id,
  metal,
  edge,
}: {
  id: ToolId;
  metal: string;
  edge: string;
}) {
  if (id === 'subjects')
    return (
      <g transform="translate(75 9) rotate(-13 32 40)">
        <path
          fill="var(--nt-deep)"
          stroke={edge}
          d="M5 8Q5 3 12 3H58V72H11Q5 72 5 66Z"
        />
        <path fill={edge} d="M7 64Q7 60 12 60H55V69H12Q7 69 7 64" />
        <path
          stroke="var(--nt-deep)"
          stroke-width=".55"
          d="M14 63H53M19 66H55"
        />
        <path
          fill={metal}
          stroke={edge}
          d="M5 65V10Q5 3 12 3H58V60H12Q5 60 5 65"
        />
        <path d="M15 4V60M7 15H15M6 48H15M20 9H53V54H20Z" stroke={edge} />
        <circle cx="36" cy="31" r="12" stroke={edge} opacity=".7" />
        <ellipse
          cx="36"
          cy="31"
          rx="17"
          ry="4"
          stroke={edge}
          transform="rotate(-33 36 31)"
        />
        <path fill={edge} d={sparkle} transform="translate(36 31) scale(1.5)" />
        <path fill="var(--nt-bright)" d="M37 61H46V78L41.5 74 37 78Z" />
      </g>
    );
  if (id === 'tasks')
    return (
      <g transform="translate(75 14) rotate(13 31 30)">
        <rect
          x="1"
          y="6"
          width="51"
          height="62"
          rx="6"
          fill="var(--nt-deep)"
          stroke={edge}
          transform="rotate(-19 25 36)"
        />
        <rect width="51" height="62" rx="5" fill={metal} stroke={edge} />
        <path
          stroke={edge}
          stroke-width="2.7"
          d="M11-3V4M20-3V4M29-3V4M38-3V4"
        />
        <path
          d="M9 17 12 20 17 13M9 31 12 34 17 27M9 43H16V50H9Z"
          stroke={edge}
          stroke-width="1.6"
        />
        <path
          stroke={edge}
          stroke-width="1.4"
          d="M23 17H41M23 31H39M23 46H32"
        />
        <g transform="rotate(22 51 40)">
          <path
            d="M47 13Q52 10 57 13V60L52 71 47 60Z"
            fill="var(--nt-deep)"
            stroke={edge}
          />
          <path d="M48 20H56V58H48Z" fill={edge} />
          <path d="M52 20V58" stroke="var(--nt-bright)" stroke-width="2.2" />
          <path d="M49 61H55L52 68Z" fill={edge} />
        </g>
      </g>
    );
  if (id === 'room')
    return (
      <g
        transform="translate(103 45) rotate(-8)"
        stroke={edge}
        stroke-width="1.25"
      >
        <path
          d="M-1 -16H23Q41 -16 41 2V7Q41 17 34 22L37 35L20 26H-1Q-19 26 -19 8V2Q-19 -16 -1 -16Z"
          fill={metal}
        />
        <path
          d="M-24 -31H2Q22 -31 22 -11V-6Q22 13 2 13H-21L-38 24L-35 10Q-44 4 -44 -7V-11Q-44 -31 -24 -31Z"
          fill={metal}
        />
        <path
          d="M-37 -13Q-35 -24 -24 -24H-7M26 -7Q36 -4 33 8Q32 12 28 15"
          opacity=".75"
        />
        {[-24, -11, 2].map((x) => (
          <circle key={x} cx={x} cy="-8" r="3" fill="#e1fffc" stroke="none" />
        ))}
        <path
          d={sparkle}
          transform="translate(32 -25) scale(1.35)"
          fill={edge}
          stroke="none"
          class="nt-glint"
        />
      </g>
    );
  if (id === 'transit')
    return (
      <g transform="translate(51 11)">
        <path
          d="M0 63 113 82M18 61 124 73M12 80 65 67M49 83 85 69M77 85 103 72"
          stroke={edge}
          opacity=".55"
        />
        <path d="M45 10 37 5 54 0 62 4 53 10M33 1H66" stroke={edge} />
        <path
          d="M-1 54V38L48 12Q58 7 80 12L90 20V60L78 69H54L46 61Z"
          fill={metal}
          stroke={edge}
        />
        <path
          d="M46 63V24Q46 10 57 10H80Q92 10 92 24V61L84 69H53Z"
          fill={metal}
          stroke={edge}
        />
        <path
          d="M49 43 53 23Q53 21 55 21H83L88 43ZM6 40 42 25V41L6 47Z"
          fill="var(--nt-deep)"
          stroke={edge}
        />
        <path
          d="M69 21V43M12 37V47M19 34V46M28 31V45M37 27V42M0 50L46 49M60 16H78"
          stroke={edge}
        />
        <path fill={edge} d="M49 49 69 54 89 49V54L69 59 49 54Z" />
        <path d="M59 64H79" stroke="var(--nt-deep)" stroke-width="3" />
        {[54, 84].map((x) => (
          <circle
            key={x}
            cx={x}
            cy="51"
            r="2.7"
            fill="#fffde6"
            class="nt-lamp"
          />
        ))}
      </g>
    );
  return (
    <g transform="translate(104 49) rotate(16)">
      <path
        d="M-5-25V-31A5 5 0 0 1 5-31V-25M-12 26Q0 42 12 26"
        stroke={edge}
        fill={metal}
      />
      <path
        d="M-30 20C-29 12-22 13-22-3C-22-32 19-36 22-4Q22 10 30 18Q34 25 0 25T-30 20Z"
        fill={metal}
        stroke={edge}
      />
      <path
        d="M-17-2Q-17-17-5-20M-22 11Q-8 15 22 11"
        stroke={edge}
        stroke-width="1.45"
      />
      <ellipse cy="21" rx="29" ry="4.3" stroke={edge} fill="var(--nt-deep)" />
      <circle cy="25" r="5" fill={edge} />
      <path
        d="M30-15Q34-10 34-4M36-20Q42-13 42-5M-31-15Q-34-10-34-4M-37-20Q-42-13-42-5"
        stroke={edge}
        stroke-width="1.6"
      />
    </g>
  );
}
export function ToolArt({ id, prefix = '' }: { id: ToolId; prefix?: string }) {
  const metal = prefix + 'nt-m-' + id,
    edge = prefix + 'nt-e-' + id;
  return (
    <svg
      class="nt-etching"
      viewBox="0 0 160 96"
      fill="none"
      aria-hidden="true"
      stroke-linejoin="round"
      stroke-linecap="round"
    >
      <defs>
        <linearGradient id={metal} x1=".13" y1=".04" x2=".72" y2="1">
          <stop stop-color="var(--nt-bright)" />
          <stop offset=".31" stop-color="var(--nt-mid)" />
          <stop offset=".7" stop-color="var(--nt-deep)" />
          <stop offset="1" stop-color="var(--nt-mid)" />
        </linearGradient>
        <linearGradient id={edge} x1=".3" y1="0" x2=".7" y2="1">
          <stop stop-color="#fff5dd" />
          <stop offset=".54" stop-color="var(--nt-tint)" />
          <stop offset="1" stop-color="var(--nt-bright)" />
        </linearGradient>
      </defs>
      <g
        stroke="var(--nt-tint)"
        stroke-width=".5"
        opacity=".29"
        transform="rotate(-22 103 51)"
      >
        <ellipse cx="103" cy="51" rx="81" ry="27" />
        <ellipse cx="103" cy="51" rx="95" ry="33" />
      </g>
      <g fill="var(--nt-tint)">
        {Array.from({ length: 17 }, (_, i) => (
          <circle
            key={i}
            cx={10 + ((i * 73 + id.length * 7) % 145)}
            cy={8 + ((i * i * 13 + i) % 69)}
            r={i % 3 === 0 ? 0.9 : 0.5}
          />
        ))}
        <path
          d={sparkle}
          transform="translate(47 36) scale(.88)"
          class="nt-glint"
        />
        <path d={sparkle} transform="translate(142 15) scale(.6)" />
      </g>
      <g class="nt-object">
        <Engraving
          id={id}
          metal={'url(#' + metal + ')'}
          edge={'url(#' + edge + ')'}
        />
      </g>
    </svg>
  );
}
