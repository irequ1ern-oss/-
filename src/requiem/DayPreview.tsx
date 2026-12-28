import { useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { Sheet } from './Sheet';
import { Nightscape, type Light, type Sky } from './Nightscape';
import { RailSky } from './RailSky';

const modes = {
  lessons: [
    'Занятия',
    'До конца пары',
    '24:36',
    'Метрология · каб. 217',
    '11:30',
    'Материаловедение',
  ],
  exam: [
    'Экзамен',
    'До экзамена',
    '01:12:00',
    'Материаловедение · каб. 306',
    '10:00',
    'Начало экзамена',
  ],
  practice: [
    'Практика',
    'До выхода',
    '42:15',
    'Смена 2 · 14:00–21:00',
    '12:25',
    'Выход на практику',
  ],
  vacation: [
    'Каникулы',
    '',
    'Каникулы',
    'До 11 января включительно',
    '12 янв',
    'Первая смена',
  ],
} as const;
const hours = { dawn: 'Утро', day: 'День', dusk: 'Вечер', night: 'Ночь' };
const skies = { clear: 'Ясно', rain: 'Дождь', snow: 'Снег' };
type Mode = keyof typeof modes;
export function DayPreview({ close }: { close: () => void }) {
  const [mode, pick] = useState<Mode>('lessons');
  const [light, set] = useState<Light>('dawn');
  const [sky, weather] = useState<Sky>('clear');
  const [, title, time, caption, start, event] = modes[mode];
  const travel = mode === 'practice';
  const live = mode !== 'vacation';
  return (
    <Sheet title="Режимы дня" close={close}>
      <section class="v7-preview-panel">
        <small>Демо · Примеры не меняют твоё расписание и отметки.</small>
        <div class="v7-mode" role="group" aria-label="Учебный день">
          {(Object.keys(modes) as Mode[]).map((k) => (
            <button key={k} aria-pressed={mode === k} onClick={() => pick(k)}>
              {modes[k][0]}
            </button>
          ))}
        </div>
        <div
          class="ny-day v7-sample"
          key={mode + light + sky}
          data-light={light}
          aria-live="polite"
        >
          <Nightscape light={light} sky={sky} feature={live ? 'live' : 'day'} />
          {travel && <RailSky />}
          <div data-rest={!live}>
            {title && <span>{title}</span>}
            <strong>{time}</strong>
            <small>{caption}</small>
          </div>
        </div>
        <div class="v7-event">
          <Icon name={travel ? 'factory' : 'calendar-dots'} size={19} />
          <b>{start}</b>
          {event}
        </div>
        <div class="v7-mode" role="group" aria-label="Время суток">
          {(Object.keys(hours) as Light[]).map((k) => (
            <button key={k} aria-pressed={light === k} onClick={() => set(k)}>
              {hours[k]}
            </button>
          ))}
        </div>
        <div class="v7-mode" role="group" aria-label="Погода">
          {(Object.keys(skies) as Sky[]).map((k) => (
            <button key={k} aria-pressed={sky === k} onClick={() => weather(k)}>
              {skies[k]}
            </button>
          ))}
        </div>
      </section>
    </Sheet>
  );
}
