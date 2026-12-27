// Fixed coordinates keep the skyline still across changes of day and viewport.
const distant =
  'M0 65 34 85 51 84 78 98 116 106 151 94 166 82 175 85 205 66 213 71 221 68 244 88 252 88 279 102 300 106 338 126 365 123 403 132 450 123 490 108 508 110 536 92 550 95 596 70 606 74 623 62 643 73 672 79 705 90 743 70 753 73 800 59V168H0Z';
const shore =
  'M0 62 40 77 48 73 90 97 120 102 140 114 157 113 184 122 217 126 260 145 368 155 422 159 500 144 534 145 611 123 666 111 683 98 702 96 745 73 756 76 800 48V167H0Z';
const pines = Array.from({ length: 120 }, (_, i) => {
  const x = (i * 137 + 5) % 800;
  const edge = Math.abs(x - 400) / 400;
  const height = (4 + ((i * 113) % 27)) * edge ** 3;
  const y = 185 - 68 * edge ** 5;
  return (
    'M' +
    x +
    ' ' +
    y +
    'l' +
    -height / 5 +
    ' 0 ' +
    height / 5 +
    ' ' +
    -height +
    ' ' +
    height / 5 +
    ' ' +
    height +
    'Z'
  );
}).join('');
const windows = Array.from({ length: 64 }, (_, i) => {
  const x = (i % 2 ? 576 : 82) + ((i * 53) % 138);
  const y = 152 - ((i * 7) % 6) - Math.sin(i * 0.3) * 2;
  return 'M' + x + ' ' + y + 'h' + ((i % 3) + 0.7);
}).join('');
const ripples = Array.from({ length: 90 }, (_, i) => {
  const x = 33 + ((i * 211) % 700);
  return 'M' + x + ' ' + (162 + ((i * 47) % 40)) + 'h' + (((i * 11) % 38) + 2);
}).join('');

export function Nightscape() {
  return (
    <svg
      class="ny-horizon"
      viewBox="0 0 800 220"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="ny-dusk" x2="0" y2="1">
          <stop stop-color="#ad436d" stop-opacity="0" />
          <stop offset=".35" stop-color="#a43761" stop-opacity=".45" />
          <stop offset=".68" stop-color="#ffac94" />
          <stop offset="1" stop-color="#2c1429" />
        </linearGradient>
        <linearGradient id="ny-fog" x2="0" y2="1">
          <stop stop-color="#53203b" />
          <stop offset="1" stop-color="#c86277" />
        </linearGradient>
        <linearGradient id="ny-lake" x2="0" y2="1">
          <stop stop-color="#ad536e" />
          <stop offset=".23" stop-color="#6c304b" />
          <stop offset=".77" stop-color="#271325" />
          <stop offset="1" stop-color="#170f18" />
        </linearGradient>
        <linearGradient id="ny-shadow">
          <stop stop-color="#150e18" stop-opacity="0" />
          <stop offset=".38" stop-color="#190e19" stop-opacity=".92" />
          <stop offset=".64" stop-color="#190e19" stop-opacity=".92" />
          <stop offset="1" stop-color="#150e18" stop-opacity="0" />
        </linearGradient>
      </defs>
      <path fill="url(#ny-dusk)" d="M0 0H800V170H0Z" />
      <path
        fill="#fcb7b5"
        opacity=".23"
        d="M0 82Q180 80 258 104L152 92 189 99 0 88M510 91Q653 66 800 72L647 75 735 76Z"
      />
      <path fill="url(#ny-fog)" d={distant} />
      <path
        fill="#eb93a0"
        opacity=".4"
        d="M151 94 166 82 175 85 205 66 194 82 195 76 178 88 169 87 160 93M205 66 213 71 221 68 244 88 220 75 222 80M560 89 596 70 606 74 623 62 643 73 625 68 616 78 618 70 607 79 596 74 578 85"
      />
      <path fill="#441d36" d={shore} />
      <path
        fill="#2b1428"
        d="M0 93 70 122 165 136 211 140 238 150 359 158 559 152 595 139 651 136 704 113 763 109 800 92V164H0Z"
      />
      <path
        fill="#180f1e"
        d="M0 126Q81 148 152 145T307 158H0ZM601 154L652 139 726 129 800 137V164H572Z"
      />
      <g fill="#241327">
        <path d="M663 139V117H668V107A10 10 0 0 1 688 107V118H698V140ZM661 118L666 112 672 118M687 118L692 113 700 118Z" />
        <path d="M678 106L662 96 664 93 681 102Z" />
        <path
          stroke="#e8a7a4"
          stroke-width=".8"
          fill="none"
          d="M668 107A10 10 0 0 1 678 97M668 108H688"
        />
        <path
          fill="#ffc899"
          d="M671 114h2v5h-2zM677 114h2v5h-2zM683 114h2v5h-2z"
        />
      </g>
      <path stroke="#ffc490" stroke-width="1.25" d={windows} opacity=".93" />
      <path fill="url(#ny-lake)" d="M0 157H800V220H0Z" />
      <g stroke="#ffcdba" stroke-width=".9" opacity=".48" class="ny-reflection">
        <path d={ripples} />
        <path
          stroke-width="1.7"
          d="M124 159h59M162 164h19M184 171h22M622 166h19M671 161h16M687 171h12M615 173h29M109 175h26"
        />
      </g>
      <path
        fill="#150e19"
        d={pines + 'M0 113Q117 182 304 179L569 185Q700 188 800 113V220H0Z'}
      />
      <path fill="url(#ny-shadow)" d="M0 0H800V220H0Z" />
    </svg>
  );
}
