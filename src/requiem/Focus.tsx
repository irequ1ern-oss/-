import type { Forecast } from './weather';
import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { Weather } from './Weather';
import { useClock } from './useClock';
import { countdown } from './lessonClock';
import { timeLabel, type DayFocus } from './daily';
import { hm } from './client';
import type { Clock } from '../core/time';

function Dial({ focus, minute }: { focus: DayFocus; minute: Clock }) {
  const fast = focus.isCountdown && focus.target - minute.minutes <= 60;
  const now = useClock(fast);
  const seconds = Math.max(0, focus.target * 60 - now.seconds);
  const time = focus.isCountdown ? countdown(seconds) : hm(focus.target % 1440);
  return (
    <b class="sv-dial" data-compact={time.length > 5}>
      {time}
    </b>
  );
}

export function Focus({
  outlook,
  value,
  clock,
  travel,
  journal,
}: {
  outlook: Forecast | null;
  value: DayFocus;
  clock: Clock;
  travel?: () => void;
  journal: () => void;
}) {
  const [open, show] = useState(false);
  const shift = value.type === 'shift';
  const today = value.day === clock.date;
  const weather =
    value.weatherAt != null && value.weatherAt < 1440
      ? hm(value.weatherAt)
      : undefined;
  return (
    <>
      <div class="ny-live sv-focus">
        <button
          class="sv-count"
          onClick={() => show(true)}
          aria-haspopup="dialog"
        >
          <span>
            <i />
            {value.title}
          </span>
          <Dial focus={value} minute={clock} />
          <small>
            {value.caption}
            <Icon name="caret-right" size={14} />
          </small>
        </button>
        {today && (
          <Weather data={outlook} clock={clock} end={weather} departure />
        )}
      </div>
      {open && (
        <Sheet title={value.place} close={() => show(false)}>
          <div class="sv-trip">
            <ol>
              {value.points.map((point, i) => (
                <li
                  key={i}
                  aria-current={point.at === value.target ? 'step' : undefined}
                >
                  <span>{point.label}</span>
                  <b>{timeLabel(value.day, point.at)}</b>
                </li>
              ))}
            </ol>
            {shift && travel && !value.journalDay && (
              <button
                class="primary"
                onClick={() => {
                  show(false);
                  travel();
                }}
              >
                Открыть маршрут
              </button>
            )}
            {(shift || travel) && (
              <button
                class={
                  shift && travel && !value.journalDay ? 'sp-more' : 'primary'
                }
                onClick={() => {
                  show(false);
                  if (shift) journal();
                  else travel?.();
                }}
              >
                {shift ? 'Открыть смену в журнале' : 'Открыть маршрут'}
              </button>
            )}
          </div>
        </Sheet>
      )}
    </>
  );
}
