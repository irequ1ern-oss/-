import { ShiftBoard } from './ShiftBoard';
import { ShiftLog } from './ShiftLog';
import { Nightscape, type Light, type Sky } from './Nightscape';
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

export function DaySky({
  light,
  sky,
  live,
}: {
  light: Light;
  sky: Sky;
  live: boolean;
}) {
  return (
    <div class="ny-sky" aria-hidden="true">
      <Nightscape feature={live ? 'live' : 'day'} light={light} sky={sky} />
      {!live && <span class="ny-comet" />}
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
  const upcoming =
    holiday || practice || (!!term.upcoming?.length && d.date === d.today);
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
      {practice && <ShiftLog d={d} reload={reload} />}
      {upcoming ? (
        <ShiftBoard
          d={d}
          term={term}
          select={select}
          summary={summary}
          edit={() => show(true)}
        />
      ) : (
        <p>Пока расписание не опубликовано, пропуски не начисляются.</p>
      )}
      {!practice && (
        <button
          class="ny-change-shift"
          aria-haspopup="dialog"
          onClick={() => show(true)}
        >
          <Icon name="factory" size={17} />
          {plan.shift ? 'Настроить смену' : 'Выбрать смену'}
        </button>
      )}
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
