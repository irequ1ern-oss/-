// A ring-bound notebook, drawn once inside the open work sheet.
export function Folio() {
  return (
    <svg class="wk-art" viewBox="0 0 170 150" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="wk-leather" x1="20%" y1="0%" x2="95%" y2="100%">
          <stop stop-color="#ffbbbc" />
          <stop offset=".18" stop-color="#c55877" />
          <stop offset=".55" stop-color="#843358" />
          <stop offset="1" stop-color="#481d45" />
        </linearGradient>
        <linearGradient id="wk-metal">
          <stop stop-color="#915457" />
          <stop offset=".34" stop-color="#ffe4c5" />
          <stop offset=".53" stop-color="#fff5c3" />
          <stop offset=".96" stop-color="#ac6571" />
        </linearGradient>
        <linearGradient id="wk-silver" x1="30%" y1="5%" x2="80%" y2="100%">
          <stop stop-color="#ffcdbc" />
          <stop offset=".38" stop-color="#fee7ca" />
          <stop offset=".8" stop-color="#c4879f" />
          <stop offset="1" stop-color="#996688" />
        </linearGradient>
        <radialGradient id="wk-aura">
          <stop stop-color="#ee7e97" stop-opacity=".85" />
          <stop offset="1" stop-color="#df7398" stop-opacity="0" />
        </radialGradient>
      </defs>
      <circle cx="87" cy="73" r="73" fill="url(#wk-aura)" />
      <g stroke="#ffdfbd" stroke-width=".75">
        <circle cx="92" cy="74" r="60" opacity=".37" />
        <circle cx="92" cy="74" r="65" opacity=".55" stroke-dasharray="1 4" />
        <path opacity=".6" d="M37 110C4 119 11 95 78 55S184 6 152 51" />
      </g>
      <g transform="translate(63 14) rotate(15) skewX(-5)">
        <rect
          x="3"
          y="6"
          width="77"
          height="96"
          rx="8"
          fill="#501c39"
          stroke="#f59da4"
          stroke-width="1.2"
        />
        <rect
          x="3"
          y="3"
          width="76"
          height="95"
          rx="7"
          fill="url(#wk-silver)"
          stroke="#ffdab6"
        />
        <path
          d="M9 96H72Q77 96 77 91V12M4 94H71Q75 94 75 90V8"
          stroke="#975869"
          stroke-width=".7"
        />
        <path d="M51 88v22l5-5 5 5V88" fill="#e84e72" stroke="#fdabab" />
        <rect
          width="74"
          height="92"
          rx="7"
          fill="url(#wk-leather)"
          stroke="#ffdcc1"
          stroke-width="1.3"
        />
        <path d="M12 1V91" stroke="#5b1d3d" stroke-width="2" opacity=".45" />
        <rect
          x="17"
          y="5"
          width="52"
          height="82"
          rx="4"
          stroke="#ffdaa2"
          stroke-width=".7"
          opacity=".83"
        />
        <g stroke="url(#wk-metal)" stroke-width="1.15">
          <circle cx="43" cy="45" r="16" />
          <circle cx="43" cy="45" r="20" stroke-dasharray="1 4" />
          <path d="M23 45H63M43 20V70M33 35L53 55M33 55L53 35" />
          <path d="M36 13H50M36 78H50" />
        </g>
        <path
          d="M43 26Q44 44 58 45Q44 46 43 64Q42 47 28 45Q42 44 43 26"
          fill="#fff3cd"
        />
        {[13, 26, 39, 52, 65, 78].map((y) => (
          <g key={y} transform={'translate(0 ' + y + ')'}>
            <circle cx="6" cy="2" r="2.7" fill="#55152f" />
            <path
              d="M-1 6C-13 4 -8 -9 6 2"
              stroke="url(#wk-metal)"
              stroke-width="3.3"
              stroke-linecap="round"
            />
          </g>
        ))}
      </g>
      <path
        d="M37 110C89 97 144 64 152 51"
        stroke="#ffe0bf"
        stroke-width=".95"
        opacity=".75"
      />
      {[
        [31, 45, 1],
        [142, 26, 0.77],
        [115, 118, 0.57],
        [23, 85, 0.43],
        [145, 87, 0.43],
        [59, 132, 0.34],
      ].map(([x, y, k]) => (
        <path
          key={x}
          transform={'translate(' + x + ' ' + y + ') scale(' + k + ')'}
          fill="#fff2d6"
          d="M0-11Q.8-1 7 0Q1 1 0 11Q-1 1-7 0Q-1 -1 0 -11"
        />
      ))}
    </svg>
  );
}
