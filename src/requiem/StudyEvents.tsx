import { Icon } from '../ui/Icon';
import type { StudyEvent } from './client';
import './events.css';

const dayName = (date: string) =>
  new Date(date + 'T12:00Z').toLocaleDateString('ru-RU', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  });

const names = { exam: 'Экзамен', practice: 'Практика', visit: 'На завод' };

export function EventCover({
  date,
  event,
  shift,
}: {
  date: string;
  event: StudyEvent;
  shift?: string;
}) {
  return (
    <div class="ny-end ny-event-cover">
      <span>
        {names[event.kind]} · {dayName(date)}
      </span>
      {event.start ? (
        <time dateTime={date + 'T' + event.start + ':00+03:00'}>
          {event.start}
        </time>
      ) : (
        <strong>
          {event.kind === 'practice'
            ? shift
              ? 'Смена ' + shift
              : 'На завод'
            : event.when || 'Время уточняется'}
        </strong>
      )}
      <span>
        {event.room
          ? 'Кабинет ' + event.room
          : event.kind === 'practice'
            ? shift
              ? 'Время уточняется'
              : 'Выбери смену в плане дня'
            : event.start
              ? event.when
              : event.title}
      </span>
    </div>
  );
}

export function EventList({
  date,
  events,
  summary,
}: {
  date: string;
  events: StudyEvent[];
  summary: boolean;
}) {
  return (
    <section
      class={'rq-journal ny-events ' + (summary ? 'ny-summary' : 'rq-card')}
    >
      {!summary && <h2>{dayName(date)}</h2>}
      {events.map((event) => (
        <article class="ny-event" key={event.kind}>
          <div class="ny-event-symbol">
            <Icon
              name={
                event.kind === 'exam'
                  ? 'graduation-cap'
                  : event.kind === 'visit'
                    ? 'door-open'
                    : 'factory'
              }
              size={23}
            />
          </div>
          <div>
            <small>
              {event.when ||
                [event.start, names[event.kind], event.code]
                  .filter(Boolean)
                  .join(' · ')}
            </small>
            <h3>{event.title}</h3>
            {event.room && <p>Кабинет {event.room}</p>}
            {event.note && (
              <p class={event.kind === 'exam' ? 'ny-event-warning' : ''}>
                {event.note}
              </p>
            )}
          </div>
        </article>
      ))}
    </section>
  );
}
