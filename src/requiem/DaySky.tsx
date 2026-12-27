import { Nightscape } from './Nightscape';
import { useState } from 'preact/hooks';
import { addDays } from '../core/time';
import { Icon } from '../ui/Icon';
import type { Desk } from './client';
import { Plan } from './Semester';
import { Sheet } from './Sheet';

function dayName(day: string) {
  return new Date(day + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });
}

export const untilBreakEnds = (first: string) =>
  'До ' + dayName(addDays(first, -1)) + ' включительно';

// Fixed positions keep the sky still when a lesson or selection changes.
const stars = Array.from({ length: 76 }, (_, i) => ({
  x: (i * 127 + 14) % 400,
  y: (i * 87 + i * i * 5 + 13) % 173,
  r: 0.32 + (i % 5) * 0.126,
  opacity: 0.18 + (i % 8) * 0.072,
}));

export function DaySky({ moon }: { moon: boolean }) {
  return (
    <div class="ny-sky" aria-hidden="true">
      <svg
        class="ny-dust"
        viewBox="0 0 400 180"
        preserveAspectRatio="xMidYMid slice"
      >
        {stars.map(({ x, y, r, opacity }) => (
          <circle key={x} cx={x} cy={y} r={r} opacity={opacity} />
        ))}
        {[
          [49, 71],
          [115, 35],
          [315, 102],
          [354, 52],
          [254, 17],
        ].map(([x, y]) => (
          <path
            key={x}
            transform={'translate(' + x + ' ' + y + ')'}
            d="M0 -4 Q.25 -.25 3 0 Q.25 .25 0 4 Q-.25 .25 -3 0 Q-.25 -.25 0 -4"
          />
        ))}
      </svg>
      {moon && <Nightscape />}
      {moon && <span class="ny-comet" />}
      {moon && (
        <svg class="ny-moon" viewBox="0 0 144 76">
          <defs>
            <linearGradient id="lunar-edge" x2=".8" y2="1">
              <stop stop-color="#fff3da" />
              <stop offset=".54" stop-color="#ffdfce" />
              <stop offset="1" stop-color="#f888a4" />
            </linearGradient>
          </defs>
          <circle
            cx="72"
            cy="38"
            r="30"
            fill="none"
            stroke="#ffbad3"
            opacity=".23"
            stroke-width=".65"
          />
          <path
            d="M75 15A23 23 0 1 0 94 46A22 22 0 0 1 75 15Z"
            fill="url(#lunar-edge)"
          />
          <ellipse
            cx="72"
            cy="38"
            rx="56"
            ry="12"
            transform="rotate(-17 72 38)"
            stroke="#ffb5c5"
            opacity=".49"
            stroke-width=".68"
            fill="none"
          />
          <circle cx="112" cy="17" r="1.45" fill="#ffe1ce" />
          <circle cx="30" cy="58.7" r="1.15" fill="#ffb5c5" />
          <path
            class="ny-lunar-star"
            fill="#fff3d9"
            d="M84 21Q84.8 28 90 29Q84.8 30 84 37Q83 30 78 29Q83 28 84 21M98 11Q98 15 101 15Q98 15 98 19Q98 15 95 15Q98 15 98 11"
          />
        </svg>
      )}
    </div>
  );
}

export function TermPanel({
  d,
  term,
  reload,
  summary,
  select,
}: {
  d: Desk;
  term: NonNullable<Desk['semester']>;
  reload: () => Promise<void>;
  summary: boolean;
  select: (date: string) => void;
}) {
  const [editing, show] = useState(false);
  const holiday = term.status === 'break';
  const practice = term.status === 'practice';
  const { plan, first } = term;
  const [date, month] = dayName(first).split(' ');
  const shift = plan.shift ? 'Смена ' + plan.shift : 'Смена не выбрана';
  const time = plan.start
    ? plan.start + (plan.end ? '–' + plan.end : '')
    : 'Время уточняется';
  const title = plan.title?.trim() || 'Практика на заводе';
  return (
    <section
      class={
        'rq-journal ny-term ' +
        (practice ? 'ny-events ' : '') +
        (summary ? 'ny-summary' : 'rq-card')
      }
    >
      {!summary && <h2>{holiday ? 'Каникулы' : dayName(d.date)}</h2>}
      {!summary && holiday && <p>{untilBreakEnds(first)}</p>}
      {holiday ? (
        <button class="ny-practice" onClick={() => select(first)}>
          <span class="ny-practice-date">
            <b>{date}</b>
            {month}
          </span>
          <span class="ny-practice-text">
            <strong>{title}</strong>
            <small>
              {shift}
              {plan.shift && ' · ' + time}
            </small>
          </span>
          <Icon name="caret-right" size={17} />
        </button>
      ) : practice ? (
        <article class="ny-event">
          <div class="ny-event-symbol">
            <Icon name="factory" size={23} />
          </div>
          <div>
            {!summary && (
              <small>
                {shift}
                {plan.shift && ' · ' + time}
              </small>
            )}
            <h3>{title}</h3>
            <p>Пока расписание не опубликовано, пропуски не начисляются.</p>
          </div>
        </article>
      ) : (
        <p>Пока расписание не опубликовано, пропуски не начисляются.</p>
      )}
      <button
        class="ny-change-shift"
        aria-haspopup="dialog"
        onClick={() => show(true)}
      >
        <Icon name="factory" size={17} />
        {plan.shift ? 'Настроить смену' : 'Выбрать смену'}
      </button>
      {editing && (
        <Sheet title="Практика на заводе" close={() => show(false)}>
          <Plan
            d={d}
            initial={plan}
            saved={async () => {
              await reload();
              show(false);
            }}
          />
        </Sheet>
      )}
    </section>
  );
}
