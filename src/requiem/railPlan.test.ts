import { focusFor } from './daily';
import { describe, expect, it } from 'vitest';
import { type Desk, type Entry } from './client';
import { commute, practiceRoute, showJourney } from './Commute';
import { inboundConnection, nextConnection, travelSetup } from './HomeJourney';
import {
  additionalServices,
  dayTrips,
  railBoard,
  railTiming,
  readServices,
} from './railPlan';

const date = '2027-01-12';
const person = {
  semester: {
    status: 'practice',
    plan: { days: [], shift: '' },
    first: date,
    last: '2026-12-24',
  },
  records: [] as Entry[],
  date,
} satisfies Pick<Desk, 'records' | 'date' | 'semester'>;
const own = {
  ...person,
  personal_rail: {
    defaults: {
      metro: 28,
      walk: 12,
      cushion: 20,
      boarding: 15,
      last_mile: null,
    },
    in: 'in',
    out: 'out',
  },
};
const trip: Entry = {
  kind: 'trip',
  id: 't',
  version: 1,
  updated: '',
  data: {
    direction: 'out',
    date,
    number: '42',
    departure: '17:20',
    arrival: '19:01',
  },
};

describe('Private commute', () => {
  it('only surfaces personal or configured tools in a group', () => {
    expect(showJourney(person)).toBe(false);
    expect(practiceRoute(person)).toBe(false);
    expect(commute(person).scheduled).toBe(false);
    expect(showJourney(own)).toBe(true);
    expect(practiceRoute(own)).toBe(true);
    expect(commute(own).scheduled).toBe(true);
    expect(showJourney({ ...person, records: [trip] })).toBe(true);
    expect(practiceRoute({ ...person, records: [trip] })).toBe(false);
    expect(
      practiceRoute({
        ...person,
        semester: {
          ...person.semester,
          plan: { ...person.semester.plan, to_site: 0 },
        },
      }),
    ).toBe(true);
  });
  it('keeps owner timing out of another student’s trips', () => {
    expect(travelSetup(person).access).toBe(0);
    expect(nextConnection({ ...person, records: [trip] }, 900)?.leave).toBe(
      1040,
    );
    expect(nextConnection({ ...own, records: [trip] }, 900)).toMatchObject({
      leave: 980,
      latest: 985,
      home: null,
    });
    expect(nextConnection({ ...own, records: [trip] }, 986)).toBeUndefined();
    expect(
      nextConnection(
        { ...own, records: [{ ...trip, data: { ...trip.data, delay: 5 } }] },
        986,
      )?.latest,
    ).toBe(990);
    expect(
      nextConnection(
        {
          ...own,
          records: [{ ...trip, data: { ...trip.data, cancelled: true } }],
        },
        900,
      ),
    ).toBeUndefined();
  });
  it('respects saved settings and never estimates the walk home', () => {
    expect(
      commute({
        ...own,
        records: [{ ...trip, kind: 'commute', data: { mode: 'duration' } }],
      }).scheduled,
    ).toBe(false);
    expect(
      travelSetup({
        ...own,
        records: [{ ...trip, kind: 'travel', data: { walk: 7, metro: 0 } }],
      }).access,
    ).toBe(7);
    expect(railTiming(45, 40, 20, 15)).toEqual({
      leave: -15,
      latest: -10,
      station: 25,
      board: 30,
    });
    expect(railTiming(45, null, 20, 15).leave).toBeNull();
  });
  it('parses pasted rows, preserves manual edits and keeps dates and directions separate', () => {
    const { rows, error } = readServices(
      '№ 42 17:20 → 19:01\n\n23:41 — 0:08 № 2345',
    );
    expect(error).toBe('');
    expect(rows[1]).toEqual({
      number: '2345',
      departure: '23:41',
      arrival: '00:08',
      overnight: true,
    });
    const day = { date, records: [trip] };
    expect(additionalServices(day, 'out', rows)).toHaveLength(1);
    expect(additionalServices(day, 'in', rows)).toHaveLength(2);
    expect(
      additionalServices({ ...day, date: '2027-01-13' }, 'out', rows),
    ).toHaveLength(2);
  });
  it.each([
    '1 14:67 15:02',
    '42 13:15 13:15',
    '1 19:00 17:30',
    'отмена 1 08:40 09:03',
    '07:15 09:31',
    '1 12:00 12:30\n1 18:00 18:31',
  ])('rejects uncertain input as a whole: %s', (text) => {
    const result = readServices(text);
    expect(result.error).toBeTruthy();
    expect(result.rows).toHaveLength(0);
  });
});

it('keeps the personal day clock on the planned leg until arrival, also with an unknown last mile', () => {
  const d: Desk = {
    ...own,
    lessons: [
      {
        date,
        subject: 'mdk',
        room: '8',
        start: '09:00',
        end: '16:00',
        title: 'Занятия',
      },
    ],
    username: 'tester',
    schemas: {},
    strategies: [],
    stats: [],
    subjects: {},
    scenario: {
      skip: [],
      first: 540,
      end: 960,
      train: null,
      away_saved: null,
      makeup: 0,
      net: null,
      reasons: [],
      blocked: [],
      unknown: [],
      minutes: 0,
      risk_points: 0,
      impacts: [],
    },
    today: date,
    tasks: [],
    tomorrow: [],
    semester: { ...own.semester, status: 'scheduled' },
    records: [
      trip,
      {
        ...trip,
        id: 'in',
        data: {
          ...trip.data,
          number: '7',
          direction: 'in',
          departure: '07:00',
          arrival: '08:15',
        },
      },
    ],
  };
  const at = (minutes: number) => focusFor(d, { date, minutes });
  expect(at(360)).toMatchObject({ title: 'До электрички', target: 420 });
  expect(at(445)).toMatchObject({ title: 'До вокзала по плану', target: 495 });
  expect(at(507)).toMatchObject({ title: 'До колледжа по плану', target: 535 });
  expect(at(550)).toBeNull();
  expect(at(990)).toMatchObject({ title: 'До электрички', target: 1040 });
  expect(at(1100)).toMatchObject({
    title: 'До станции по плану',
    target: 1141,
  });
  expect(at(1150)).toBeNull();
  expect(focusFor(d, { date, minutes: 445 }, false)).toBeNull();
  expect(
    focusFor({ ...d, personal_rail: undefined }, { date, minutes: 445 }),
  ).toBeNull();
});

describe('Personal timetable', () => {
  const withBase = {
    ...own,
    personal_rail: {
      ...own.personal_rail,
      timetable: {
        as_of: '2026-12-29',
        weekend: false,
        services: [
          { id: 'base.a', data: trip.data },
          {
            id: 'base.b',
            data: {
              ...trip.data,
              number: '11',
              direction: 'in',
              departure: '06:00',
              arrival: '07:30',
            },
          },
          {
            id: 'base.c',
            data: {
              ...trip.data,
              number: '12',
              departure: '23:48',
              arrival: '01:12',
              overnight: true,
            },
          },
        ],
      },
    },
  };
  it('uses the calendar in both directions without inserting export rows', () => {
    expect(dayTrips(withBase)).toHaveLength(3);
    expect(withBase.records).toEqual([]);
    expect(inboundConnection(withBase, 490)).toMatchObject({
      number: '11',
      college: 490,
      leave: null,
    });
    expect(inboundConnection(withBase, 489)).toBeNull();
    expect(nextConnection(withBase, 987)).toMatchObject({
      dep: 1428,
      arr: 1512,
      leave: 1368,
      latest: 1373,
    });
    expect(dayTrips({ ...withBase, date: '2027-01-13' })).toEqual([]);
    expect(dayTrips(person)).toEqual([]);
  });
  it('keeps cancelled trains visible, orders delays and skips passed departures', () => {
    const d = {
      ...withBase,
      records: [
        {
          ...trip,
          id: 'cancel',
          data: {
            ...trip.data,
            number: '14',
            departure: '17:19',
            cancelled: true,
          },
        },
        {
          ...trip,
          id: 'delay',
          data: { ...trip.data, number: '13', departure: '17:16', delay: 10 },
        },
      ],
    };
    const board = railBoard(d, 'out', { date, minutes: 1037 });
    expect(board.all.map((t) => t.entry.id)).toEqual([
      'cancel',
      'base.a',
      'delay',
      'base.c',
    ]);
    expect(board.preview.map((t) => t.dep)).toEqual([1040, 1046]);
    expect(railBoard(d, 'out', { date, minutes: 1041 }).next.entry.id).toBe(
      'delay',
    );
    expect(railBoard(d, 'out', { date, minutes: 1430 }).next).toBeUndefined();
    expect(
      railBoard(d, 'out', { date: '2027-01-11', minutes: 1430 }).next.entry.id,
    ).toBe('base.a');
    expect(railBoard(d, 'in', { date, minutes: 350 }).all).toHaveLength(1);
    expect(
      additionalServices(d, 'out', readServices('42 17:20 19:02').rows),
    ).toHaveLength(1);
  });
});
