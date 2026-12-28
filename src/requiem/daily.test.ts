import { describe, it, expect } from 'vitest';
import type { Desk, Entry, Fields } from './client';
import { focusFor, lightAt, timeLabel } from './daily';

const date = '2027-01-12';
const now = (minutes: number) => ({ date, minutes });
const record = (kind: string, data: Fields): Entry => ({
  kind,
  id: 'default',
  data,
  version: 1,
  updated: '',
});
const route = record('commute', {
  mode: 'duration',
  inbound_minutes: 112,
  outbound_minutes: 168,
});
const desk = (fields: Partial<Desk> = {}) =>
  ({ date, today: date, lessons: [], records: [route], ...fields }) as Desk;
const practice = (extra: Fields = {}) =>
  desk({
    semester: {
      first: date,
      last: '2026-12-25',
      status: 'practice',
      plan: {
        shift: '2',
        days: ['Вт'],
        start: '14:00',
        end: '21:00',
        to_site: 95,
        from_site: 115,
        ...extra,
      },
    },
  });
const lesson = {
  date,
  title: 'МСС',
  start: '09:00',
  end: '09:45',
  subject: 'mss',
  room: '27',
};

describe('Главная в течение дня', () => {
  it('привязана к московским часам', () => {
    expect([359, 360, 600, 960, 1260].map(lightAt)).toEqual([
      'night',
      'dawn',
      'day',
      'dusk',
      'night',
    ]);
  });
  it('до первой пары учитывает дорогу и изменения в расписании', () => {
    const d = desk({ lessons: [lesson] });
    expect(focusFor(d, now(400))).toMatchObject({
      title: 'До выхода на учёбу',
      target: 428,
      weatherAt: 428,
    });
    expect(focusFor(d, now(428))).toMatchObject({
      title: 'Пора выходить',
      isCountdown: false,
    });
    expect(focusFor(d, now(429))).toBeNull();
    expect(focusFor(d, now(400), false)).toBeNull();
    expect(focusFor(d, { date: '2027-01-11', minutes: 380 })).toBeNull();
    d.lessons = [{ ...lesson, start: '10:00', end: '10:45' }];
    expect(focusFor(d, now(480))?.target).toBe(488);
  });
  it('показывает кабинет и выход к экзамену без выдуманного времени окончания', () => {
    const d = desk({
      events: [{ kind: 'exam', title: 'МСС', room: '27', start: '10:00' }],
    });
    expect(focusFor(d, now(400))).toMatchObject({
      type: 'exam',
      weatherAt: 488,
      caption: 'Выход в 08:08 · Каб. 27',
    });
    expect(focusFor(d, now(520))).toMatchObject({
      title: 'До экзамена',
      target: 600,
    });
    expect(focusFor(d, now(620))).toMatchObject({
      title: 'Экзамен',
      isCountdown: false,
    });
    expect(focusFor(d, now(410), false)?.points).toHaveLength(1);
    expect(
      focusFor(desk({ events: [{ kind: 'exam', title: 'МСС' }] }), now(400)),
    ).toBeNull();
  });
  it('не заменяет раннюю пару более поздним экзаменом и учитывает первый срок', () => {
    const d = desk({
      lessons: [lesson],
      events: [{ kind: 'exam', title: 'Позже', start: '10:00' }],
    });
    expect(focusFor(d, now(400))).toMatchObject({ type: 'out', target: 428 });
    d.events!.push({ kind: 'exam', title: 'Раньше', start: '08:30' });
    expect(focusFor(d, now(380))).toMatchObject({
      type: 'exam',
      place: 'Раньше',
      target: 398,
    });
    expect(focusFor(d, now(540))).toBeNull();
  });
  it('обновляет этапы смены и допускает отсутствие времени и маршрута', () => {
    const d = practice();
    expect(focusFor(d, now(700))).toMatchObject({
      type: 'shift',
      target: 745,
      weatherAt: 745,
    });
    expect(focusFor(d, now(745))?.title).toBe('Пора выходить');
    expect(focusFor(d, now(746))).toMatchObject({
      title: 'До начала смены',
      target: 840,
    });
    expect(focusFor(d, now(840))).toMatchObject({
      title: 'До конца смены',
      target: 1260,
    });
    expect(focusFor(d, now(1260))).toMatchObject({
      title: 'До дома по плану',
      target: 1375,
    });
    expect(focusFor(d, now(1375))?.title).toBe('Смена завершена');
    expect(focusFor(practice({ start: null, end: null }), now(700))).toBeNull();
    expect(
      focusFor(
        practice({ shift: '1', start: '08:00', end: null, to_site: null }),
        now(401),
      )?.target,
    ).toBe(480);
    expect(focusFor(d, now(700), false)?.points).toHaveLength(2);
  });
  it('показывает время выбранной даты, без обратного отсчёта от текущего дня', () => {
    expect(
      focusFor(practice(), { date: '2026-12-30', minutes: 720 }),
    ).toMatchObject({ target: 840, isCountdown: false, weatherAt: undefined });
  });
  it('относит ранний выход к предыдущему дню, но открывает журнал на верную дату', () => {
    const d = practice({ start: '01:00', to_site: 95 });
    const day = '2027-01-11';
    d.date = day;
    d.semester!.status = 'break';
    d.semester!.upcoming = [date];
    expect(focusFor(d, { date: day, minutes: 1360 })).toMatchObject({
      day,
      journalDay: date,
      target: 1405,
      points: [{ at: 1405 }, { at: 1500 }],
    });
    expect(timeLabel(day, 1500)).toBe('01:00 · 12.01');
    expect(timeLabel(date, -35)).toBe('23:25 · 11.01');
    expect(focusFor(d, { date: day, minutes: 1410 })).toBeNull();
  });
  it('предлагает только достижимую вечернюю электричку', () => {
    const trip = (number: string, departure: string, cancelled = false) =>
      record('trip', {
        direction: 'out',
        date,
        number,
        departure,
        arrival: '19:45',
        cancelled,
      });
    const d = desk({
      lessons: [lesson],
      records: [
        trip('1', '16:01'),
        trip('2', '17:00', true),
        trip('3', '17:30'),
      ],
    });
    expect(focusFor(d, now(966))).toMatchObject({
      type: 'back',
      target: 990,
      caption: 'Рейс № 3 · 17:30',
    });
    expect(focusFor(d, now(996))).toBeNull();
  });
});
