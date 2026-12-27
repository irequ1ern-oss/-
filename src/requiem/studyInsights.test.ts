import { describe, expect, it } from 'vitest';
import { calendarDays } from '../ui/DatePicker';
import {
  attendanceWindow,
  studyPeriod,
  attendanceTone,
  groupTeachers,
  percentage,
  studyInsights,
  attendanceTrend,
  dayPresets,
  trainPresets,
} from './studyInsights';
import { weekdayIndex } from '../core/time';
import type { Entry, Fields, Lesson } from './client';

const date = '2026-11-27';
function mark(
  day: string,
  status: string,
  start = '09:00',
  end = '09:45',
): Entry {
  return {
    kind: 'attendance',
    id: day + start,
    version: 1,
    updated: '',
    data: { date: day, subject: 'math', start, end, status },
  };
}
const lessons: Lesson[] = [
  ['09:00', '09:45'],
  ['09:55', '10:40'],
  ['13:00', '13:45'],
  ['13:55', '14:40'],
].map(([start, end]) => ({
  date,
  start,
  end,
  title: 'Предмет',
  subject: 's',
  room: '',
}));
describe('Статистика журнала', () => {
  it('сравнивает соседние периоды, исключает уважительные и будущие уроки', () => {
    const { current, previous } = studyInsights(
      [
        mark(date, 'late'),
        mark(date, 'absent', '09:55', '10:25'),
        mark('2026-11-26', 'excused'),
        mark('2026-11-20', 'present'),
        mark('2026-11-28', 'absent'),
      ],
      date,
      7,
    );
    expect(percentage(current.total)).toBe(50);
    expect(percentage(previous.total)).toBe(100);
    expect(current.days).toBe(2);
    expect(current.missedMinutes).toBe(30);
    expect(current.subjects.get('math')).toEqual({
      late: 1,
      present: 0,
      absent: 1,
      excused: 1,
      partial: 0,
    });
  });
  it('считает минуты частичного присутствия и сохраняет пропуск после отработки', () => {
    const partial = mark(date, 'partial');
    partial.data.minutes_present = 17;
    const absence = mark(date, 'absent', '09:55', '10:40');
    const makeup = { ...absence, kind: 'makeup', data: { date, minutes: 30 } };
    const { current } = studyInsights([partial, absence, makeup], date, 7);
    expect(current.knownMinutes).toBe(17);
    expect(current.missedMinutes).toBe(73);
    expect(current.makeupCount).toBe(1);
    expect(current.makeupMinutes).toBe(30);
    expect(percentage(current.total)).toBe(50);
    expect(current.total.absent).toBe(1);
  });
  it('считает повтор по разным пятницам, даже если в пятницу пропущено несколько уроков', () => {
    const { current } = studyInsights(
      [
        mark(date, 'absent'),
        mark(date, 'absent', '09:55', '10:40'),
        mark('2026-11-20', 'absent'),
      ],
      date,
      28,
    );
    expect(current.weeklyDates[4]).toEqual({
      logged: 2,
      missed: 2,
      dates: [
        { date: '2026-11-20', missed: true },
        { date, missed: true },
      ],
    });
  });
  it('отличает пустой журнал и уважительную причину от нулевой посещаемости', () => {
    expect(percentage(studyInsights([], date, 7).current.total)).toBeNull();
    expect(
      percentage(studyInsights([mark(date, 'excused')], date, 7).current.total),
    ).toBeNull();
    expect(
      percentage(studyInsights([mark(date, 'absent')], date, 7).current.total),
    ).toBe(0);
  });
});
describe('Сценарии', () => {
  it('учитывает окно, раздельные уроки и день без занятий', () => {
    expect(dayPresets([])).toEqual([]);
    expect(dayPresets(lessons).map((p) => p.starts)).toEqual([
      [],
      ['09:00', '09:55'],
      ['13:00', '13:55'],
      lessons.map((l) => l.start),
    ]);
    expect(dayPresets(lessons.slice(0, 1))).toHaveLength(2);
  });
  it('задаёт порог по рейсу с задержкой, отбор по дате и направлению', () => {
    const trip: Entry = {
      ...mark(date, 'present'),
      kind: 'trip',
      data: {
        date,
        direction: 'out',
        number: '42',
        departure: '14:40',
        delay: 5,
      },
    };
    const overrides: Fields[] = [
      { cancelled: true },
      { direction: 'in' },
      { date: '2026-11-28' },
    ];
    const trips = [
      trip,
      ...overrides.map((extra) => ({
        ...trip,
        data: { ...trip.data, ...extra },
      })),
    ];
    const [match, ...others] = trainPresets({ date, lessons, records: trips });
    expect(others).toHaveLength(0);
    expect(match.leave).toBe(825);
    expect(match.starts).toEqual(['13:55']);
    expect(
      trainPresets({
        date,
        lessons,
        records: [{ ...trip, data: { ...trip.data, delay: 4 } }],
      })[0].starts,
    ).toEqual(['13:00', '13:55']);
  });
});
describe('Календарь', () => {
  it.each(['2024-02-13', '2026-11-27', '2027-01-01'])(
    'шесть недель начиная с понедельника, %s',
    (date) => {
      const days = calendarDays(date);
      expect(days).toHaveLength(42);
      expect(weekdayIndex(days[0])).toBe(0);
      expect(days).toContain(date);
      expect(new Set(days).size).toBe(42);
    },
  );
  it('показывает високосный день и предыдущий год', () => {
    expect(calendarDays('2024-02-01')).toContain('2024-02-29');
    expect(calendarDays('2027-01-01')[0]).toBe('2026-12-28');
  });
});

it('отличает пропуск от пустого интервала и считает по урокам', () => {
  const rows = [
    mark(date, 'absent'),
    mark('2026-11-26', 'excused'),
    mark('2026-11-25', 'present'),
    mark('2026-11-25', 'partial', '09:55'),
  ];
  expect(
    attendanceTrend(rows, date, 7)
      .slice(-3)
      .map((b) => b.rate),
  ).toEqual([100, null, 0]);
  for (const n of [28, 90]) {
    const result = attendanceTrend(rows, date, n);
    expect(result.at(-1)).toMatchObject({
      rate: 66.7,
      attended: 2,
      total: 3,
      to: date,
    });
    expect(result.reduce((a, b) => a + b.total, 0)).toBe(3);
  }
});

it('учитывает индивидуальную цель и отдельно выделяет посещаемость ниже 50%', () => {
  expect(
    [null, 0, 49.9, 50, 60, 70, 75, 80, 95].map((n) => attendanceTone(n)),
  ).toEqual([
    'unrated',
    'ruby',
    'ruby',
    'coral',
    'apricot',
    'honey',
    'pistachio',
    'jade',
    'lagoon',
  ]);
  expect(attendanceTone(75, 75)).toBe('jade');
  expect(attendanceTone(75, 95)).toBe('apricot');
});
it('группирует целые предметы по основному преподавателю', () => {
  const rows = ['absent', 'late', 'present', 'present', 'present'].map(
    (status, i) => mark(date, status, i + ':00'),
  );
  rows[0].data.teacher = ' Анна   А. ';
  rows[1].data.teacher = 'анна А.';
  rows[3].data.subject = 'other';
  rows[4].data.subject = 'history';
  const groups = groupTeachers(rows, {
    records: [
      { ...rows[2], kind: 'subject', id: 'math', data: { teacher: 'Борис' } },
    ],
    subjects: {
      history: {
        id: 'history',
        short: 'Ист',
        full: 'История',
        teacher: 'Борис',
      },
    },
  });
  expect(groups.map((g) => g.name)).toEqual(['Борис', '']);
  expect(percentage(groups[0].subjects.get('math')!.counts)).toBe(66.7);
  expect([...groups[0].subjects.keys()]).toEqual(['math', 'history']);
  expect(
    groups.flatMap((g) => [...g.subjects.values()].flatMap((s) => s.rows)),
  ).toHaveLength(5);
});

it('объединяет старые отметки и замены под основным преподавателем группы', () => {
  const ordinary = mark(date, 'present');
  const substitute = mark(date, 'absent', '10:00');
  substitute.data.teacher = 'Замена';
  const grouped = groupTeachers([ordinary, substitute], {
    subjects: {
      math: { id: 'math', short: 'М', full: 'Математика', teacher: 'Группа' },
    },
    records: [
      {
        ...ordinary,
        kind: 'subject',
        id: 'math',
        data: { teacher: 'Личное имя' },
      },
    ],
  });
  expect(grouped.map((t) => t.name)).toEqual(['Группа']);
  expect(
    grouped.map((t) => percentage(t.subjects.get('math')!.counts)),
  ).toEqual([50]);
  expect(grouped[0].subjects.get('math')!.rows).toEqual([ordinary, substitute]);
  expect(substitute.data.teacher).toBe('Замена');
});

it('не дробит предмет без основного преподавателя и исключает конфликтные отметки', () => {
  const rows = [' Один  А.', 'один А.', 'Другой'].map((teacher, i) => {
    const row = mark(date, 'present', i + ':00');
    row.data.teacher = teacher;
    return row;
  });
  const desk = { subjects: {}, records: [] };
  expect(groupTeachers(rows, desk).map((g) => g.name)).toEqual(['']);
  rows[2].schedule_conflict = true;
  const [group] = groupTeachers(rows, desk);
  expect(group.name).toBe('Один А.');
  expect(group.subjects.get('math')!.counts.present).toBe(2);
});

it('separates January attendance and trends from the archived semester', () => {
  const records = [mark('2026-12-23','absent'),mark('2027-01-12','present')];
  const d = {records,semester:{first:'2027-01-12',last:'2026-12-24',status:'scheduled' as const,plan:{shift:'',days:[]}}};
  const {records: rows,days} = attendanceWindow(d,'2027-01-13',90);
  expect(days).toBe(2);
  expect(percentage(studyInsights(rows,'2027-01-13',days).current.total)).toBe(100);
  expect(attendanceWindow(d,'2026-12-23',90).records).toHaveLength(2);
  expect(studyInsights(rows,'2027-01-13',days).previous.total.absent).toBe(0);
});

describe('Journal and analytics periods', () => {
  const desk = { records: [], date: '2024-02-04', today: '2026-12-17' };
  it('keeps the selected day separate from the end of a complete month', () => {
    expect(studyPeriod(desk, 'month')).toMatchObject({ end: '2024-02-29', days: 29 });
    expect(studyPeriod(desk, 28)).toMatchObject({ end: desk.date, days: 28 });
  });
  it('includes only elapsed days in the current month', () => {
    expect(studyPeriod({ ...desk, date: '2026-12-01' }, 'month'))
      .toMatchObject({ end: desk.today, days: 17 });
  });
  it('caps future dates at today in both modes', () => {
    const next = { ...desk, date: '2027-01-14' };
    expect(studyPeriod(next, 'month')).toMatchObject({ end: desk.today, days: 17 });
    expect(studyPeriod(next, 7)).toMatchObject({ end: desk.today, days: 7 });
  });
});
