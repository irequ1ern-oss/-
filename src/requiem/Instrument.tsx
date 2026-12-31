// Compass and construction lines on the lesson cover. No external assets.
export function Instrument() {
  return (
    <svg
      class="lh-compass"
      viewBox="0 0 170 150"
      fill="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="lh-steel" x1="0%" y1="0%" x2="95%" y2="30%">
          <stop stop-color="#fffadf" />
          <stop offset=".22" stop-color="#ffd1bc" />
          <stop offset=".56" stop-color="#aa5b7a" />
          <stop offset="1" stop-color="#542d59" />
        </linearGradient>
        <linearGradient id="lh-rose" x2="100%" y2="100%">
          <stop stop-color="#fff5ce" />
          <stop offset=".45" stop-color="#ffbf9b" />
          <stop offset="1" stop-color="#d56795" />
        </linearGradient>
        <radialGradient id="lh-sunset" cy=".35">
          <stop stop-color="#ffdeab" />
          <stop offset=".56" stop-color="#fba18d" />
          <stop offset="1" stop-color="#ba426f" />
        </radialGradient>
        <pattern
          id="lh-grid"
          width="12"
          height="12"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(-16)"
        >
          <path
            d="M12 0H0V12"
            stroke="#ffe2c8"
            stroke-opacity=".23"
            stroke-width=".7"
          />
        </pattern>
      </defs>
      <path d="M11 0h159v150H11z" fill="url(#lh-grid)" />
      <g transform="rotate(-16 94 77)">
        <circle
          cx="94"
          cy="77"
          r="52"
          stroke="#ffc2be"
          stroke-opacity=".4"
          stroke-dasharray="2 4"
        />
        <circle
          cx="94"
          cy="77"
          r="45"
          stroke="#fff1d2"
          stroke-opacity=".58"
          stroke-width=".65"
        />
        <ellipse
          cx="93"
          cy="78"
          rx="88"
          ry="25"
          stroke="#ffe0b6"
          stroke-width=".75"
          stroke-opacity=".72"
        />
        <circle
          cx="94"
          cy="77"
          r="36"
          fill="url(#lh-sunset)"
          fill-opacity=".72"
        />
        <path
          d="M10 80Q17 100 89 103Q170 103 180 81"
          stroke="#fff1ce"
          stroke-width=".92"
        />
        <path
          d="M93 8v136M9 78h163"
          stroke="#ffdbbb"
          stroke-opacity=".43"
          stroke-width=".7"
        />
      </g>
      <g transform="rotate(12 92 72)" stroke-linejoin="round">
        <g fill="#4d213e" opacity=".67">
          <path d="M94 41 66 137 87 101 96 65 139 133 129 90z" />
        </g>
        <rect
          x="88"
          y="12"
          width="9"
          height="25"
          rx="3"
          fill="url(#lh-steel)"
          stroke="#ffdbcc"
        />
        <g stroke="#713150" stroke-width="2.4">
          <path d="M91 38 62 105l3 13 9-9 23-63Z" fill="url(#lh-steel)" />
          <path d="M94 37 125 105l-2 12-10-9-24-63z" fill="url(#lh-rose)" />
        </g>
        <path
          d="M92 37 62 105l3 13-7 16 6-24 9-1 24-64"
          stroke="#fff3df"
          stroke-width="1.25"
        />
        <path
          d="M94 39 124 105l-2 11 7 15-15-23-24-64"
          stroke="#fff1d9"
          stroke-width="1.25"
        />
        <path d="m93 45 26 61-5 1-24-63" fill="#792d58" stroke="#ffcdba" />
        <path d="M93 55v30M61 84h63" stroke="#612a53" stroke-width="3.5" />
        <path d="M93 55v30M60 83h65" stroke="#ffe7ce" stroke-width="1.4" />
        <rect
          x="88.5"
          y="74"
          width="9"
          height="19"
          rx="3"
          fill="url(#lh-steel)"
          stroke="#643155"
        />
        <circle
          cx="93"
          cy="40"
          r="14"
          fill="#723254"
          stroke="url(#lh-rose)"
          stroke-width="3"
        />
        <circle cx="93" cy="40" r="8.5" fill="url(#lh-rose)" stroke="#fff0d4" />
        <circle cx="93" cy="40" r="3.5" fill="#683650" />
        <path d="m63 105 8 3m46-1 8-3" stroke="#ffefdf" stroke-width="3" />
        <path d="M35 128q46 25 109 1" stroke="#ffe4c5" stroke-dasharray="1 3" />
      </g>
      <path
        d="M37 33q1 10 8 11-7 1-8 11-1-10-8-11 7-1 8-11m105-14q1 7 6 8-5 1-6 8-1-7-6-8 5-1 6-8"
        fill="#fff5df"
      />
      <g fill="#ffe1ce">
        <circle cx="22" cy="82" r="2" />
        <circle cx="51" cy="16" r="1" />
        <circle cx="141" cy="106" r="2" />
        <circle cx="126" cy="43" r="1.5" />
        <circle cx="30" cy="126" r="1.2" />
      </g>
    </svg>
  );
}
