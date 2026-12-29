import { useLayoutEffect, useRef, useState } from 'preact/hooks';
import { Icon } from '../ui/Icon';
import { hm, type Desk } from './client';
import { duration, travelSetup } from './HomeJourney';
import { timeLabel } from './daily';
import { useClock } from './useClock';
import { railBoard, railTiming, type Way } from './railPlan';
import { RideAlarm } from './RideHelp';
import type { Advice } from './rideAdvice';
import { Sheet } from './Sheet';
import type { Edit } from './Desk';
import './railBoard.css';

type Props = {
  d: Desk;
  way: Way;
  edit: Edit;
  configure?: () => void;
  dayLabel: string;
  advice?: Advice;
  reload: () => Promise<void>;
  reminders: () => void;
};
type Row = ReturnType<typeof railBoard>['all'][number];

function ClockTime({ minutes }: { minutes: number }) {
  const offset = Math.floor(minutes / 1440);
  return (
    <time>
      {hm(minutes % 1440)}
      {offset > 0 && <sup aria-label={'плюс дней ' + offset}>+{offset}</sup>}
    </time>
  );
}

function TrainLine({
  t,
  next,
  expanded,
  click,
}: {
  t: Row;
  next: boolean;
  expanded?: boolean;
  click: () => void;
}) {
  const number = String(t.entry.data.number);
  return (
    <button
      class="nr-train"
      type="button"
      onClick={click}
      data-next={next}
      data-past={t.past}
      data-cancelled={t.cancelled}
      aria-expanded={expanded}
      aria-haspopup={expanded == null ? 'dialog' : undefined}
    >
      <span class="nr-number">
        {next && <i aria-label="Ближайшая" />}№ {number}
      </span>
      <span class="nr-clocks">
        <ClockTime minutes={t.dep} />
        <Icon name="arrow-right" size={15} />
        <ClockTime minutes={t.arr} />
      </span>
      <span class="nr-length">
        {t.cancelled
          ? 'Отменён'
          : t.delay
            ? '+' + t.delay + ' мин'
            : t.entry.data.verify
              ? 'Уточнить'
              : t.entry.data.published
                ? 'Перенос'
                : duration(t.arr - t.dep)}
      </span>
      <Icon name={expanded == null ? 'caret-right' : 'caret-down'} size={13} />
    </button>
  );
}

function Details({
  d,
  way,
  edit,
  configure,
  reload,
  reminders,
  t,
  close,
}: Props & { t: Row; close: () => void }) {
  const detail = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    detail.current?.parentElement?.scrollIntoView({ block: 'nearest' });
  }, []);
  const inbound = way === 'in';
  const site = d.semester?.status === 'practice' ? d.semester.plan : null;
  const { p, access, cushion, boarding } = travelSetup(d);
  const approach = site
    ? site.rail
      ? inbound
        ? site.home_minutes
        : site.site_minutes
      : null
    : inbound
      ? p.last_mile
      : access;
  const after = site
    ? site.rail
      ? inbound
        ? site.site_minutes
        : site.home_minutes
      : null
    : inbound
      ? access
      : p.last_mile;
  const timing = railTiming(
    t.dep,
    typeof approach === 'number' ? approach : null,
    (site?.rail ? site.margin : null) ?? cushion,
    (site?.rail ? site.boarding : null) ?? boarding,
  );
  const when = (m: number) => timeLabel(d.date, m);
  const place = site ? 'На заводе' : 'В колледже';
  const from = inbound ? 'Из дома' : site ? 'С завода' : 'Из колледжа';
  const source =
    t.entry.version === 0
      ? 'Базовый рейс'
      : t.entry.automatic
        ? 'Из источника'
        : 'Добавлено вручную';
  const showTimes = !t.cancelled && (!site || site.rail);
  return (
    <div ref={detail} class="nr-info">
      <small>
        {t.entry.data.reported
          ? 'По сообщению СЗППК'
          : t.entry.data.published
            ? 'Изменено в календаре'
            : t.entry.data.verify
              ? 'Сверь рейс перед выходом'
              : source}
        {t.delay ? ' · по плану в ' + String(t.entry.data.departure) : ''}
        {t.arr >= 1440 ? ' · прибытие ' + when(t.arr) : ''}
      </small>
      {showTimes && (
        <div class="nr-estimate">
          {timing.leave != null && (
            <span>
              {from}
              <b>{when(timing.leave)}</b>
            </span>
          )}
          <span>
            На станции<b>{when(timing.station)}</b>
          </span>
          <span>
            Посадка<b>{when(timing.board)}</b>
          </span>
        </div>
      )}
      {showTimes && typeof after === 'number' && (
        <small>
          {inbound ? place : 'Дома'} в {when(t.arr + after)}
        </small>
      )}
      {!t.cancelled && (approach == null || after == null) && (
        <button
          class="nr-inline"
          type="button"
          onClick={() => {
            close();
            if (site && configure) configure();
            else edit('travel', 'default', d.personal_rail?.defaults);
          }}
        >
          {site ? 'Настроить путь до завода' : 'Указать время до дома'}{' '}
          <Icon name="caret-right" size={14} />
        </button>
      )}
      {!site && (
        <RideAlarm
          d={d}
          entry={t.entry}
          way={way}
          reload={reload}
          leave={timing.leave}
          settings={() => {
            close();
            reminders();
          }}
        />
      )}
      <button
        class="nr-inline"
        type="button"
        onClick={() => edit('trip', t.entry.id, t.entry.data)}
      >
        <Icon name="pencil-simple" size={16} />
        Изменить на эту дату
      </button>
    </div>
  );
}

export function RailBoard(props: Props) {
  const { d, way, dayLabel, advice } = props;
  const clock = useClock();
  const [dialog, open] = useState<Way | null>(null);
  const [selected, select] = useState<string>();
  const preview = railBoard(d, way, clock);
  const board =
    dialog && dialog !== way ? railBoard(d, dialog, clock) : preview;
  const calendar = d.personal_rail?.timetable;
  const today = d.date === clock.date;
  const picked = advice?.pick;
  const alarm = d.records.find(
    (r) => r.kind === 'ride_alarm' && r.id === d.date + '.' + way,
  );
  const title = picked
    ? way === 'out'
      ? 'Из колледжа'
      : advice?.deadline
        ? 'К занятиям'
        : 'В город'
    : !preview.active.length
      ? 'Рейсы отменены'
      : !preview.next
        ? d.date < clock.date
          ? 'Прошедшие'
          : 'На сегодня всё'
        : today
          ? 'Ближайшие'
          : 'Первые рейсы';
  const visible = picked
    ? preview.active.filter((t) => t.dep >= picked.dep).slice(0, 2)
    : preview.preview;
  const alarmRow =
    alarm && preview.all.find((t) => t.entry.data.number === alarm.data.number);
  function show(id?: string) {
    select(id);
    open(way);
  }
  const close = () => open(null);
  return (
    <>
      <div class="nr-board">
        <div class="nr-range">
          <span>{title}</span>
          <button type="button" aria-haspopup="dialog" onClick={() => show()}>
            Все рейсы · {preview.all.length}{' '}
            <Icon name="list-bullets" size={17} />
          </button>
        </div>
        {visible.map((t) => (
          <TrainLine
            t={t}
            key={t.entry.id}
            next={
              picked
                ? t.entry.id === picked.entry.id
                : today && t === preview.next
            }
            click={() => show(t.entry.id)}
          />
        ))}
        {alarmRow && (
          <button
            class="nr-inline nr-pinned"
            type="button"
            onClick={() => show(alarmRow.entry.id)}
          >
            <Icon name="bell" size={16} />№ {String(alarm!.data.number)} ·{' '}
            {alarmRow.cancelled
              ? 'отменён'
              : d.personal_rail?.reminders?.departures
                ? 'выбран для напоминаний'
                : 'напоминания выключены'}
          </button>
        )}
        {calendar && (
          <small>
            Базовое расписание от{' '}
            {calendar.as_of.split('-').reverse().join('.')} · МСК
          </small>
        )}
      </div>
      {dialog && (
        <Sheet close={close} title={'Электрички · ' + dayLabel}>
          <div class="nr-sheet">
            <div class="sp-switch" role="group" aria-label="Маршрут электрички">
              {(['in', 'out'] as const).map((dir) => (
                <button
                  type="button"
                  key={dir}
                  aria-pressed={dir === dialog}
                  onClick={() => {
                    select(undefined);
                    open(dir);
                  }}
                >
                  {dir === dialog && <Icon name="arrow-right" size={14} />}
                  {String(
                    dir === 'in'
                      ? d.personal_rail?.defaults.station
                      : d.personal_rail?.defaults.destination,
                  )}
                </button>
              ))}
            </div>
            <div class="nr-caption">
              <span>
                {calendar
                  ? calendar.weekend
                    ? 'По выходным'
                    : 'По будням'
                  : 'Мои рейсы'}
              </span>
              <span>Время московское</span>
            </div>
            <ol class="nr-list" key={dialog}>
              {board.all.map((t) => {
                const id = t.entry.id,
                  expanded = selected === id;
                return (
                  <li key={id}>
                    <TrainLine
                      t={t}
                      next={today && t === board.next}
                      expanded={expanded}
                      click={() => select(expanded ? undefined : id)}
                    />
                    {expanded && (
                      <Details {...props} way={dialog} t={t} close={close} />
                    )}
                  </li>
                );
              })}
            </ol>
            {!board.all.length && <p>На эту дату нет рейсов.</p>}
            <div class="nr-foot">
              <small>
                {calendar
                  ? 'Базовое расписание от ' +
                    calendar.as_of.split('-').reverse().join('.') +
                    '. '
                  : ''}
                Уточни изменения перед поездкой.
              </small>
              <a
                target="_blank"
                rel="noopener noreferrer"
                referrerPolicy="no-referrer"
                href={d.personal_rail?.[dialog]}
              >
                Сверить в Яндексе <Icon name="arrow-square-out" size={15} />
              </a>
            </div>
          </div>
        </Sheet>
      )}
    </>
  );
}
