import { expect, it } from 'vitest';
import type { Desk, Entry, Fields } from './client';
import { excerpt, recordMatches, schoolMatches } from './find';
import { clean, directoryData } from './directoryData';
import { lessonDraft } from './LessonHub';

const lesson = {
  date: '2027-01-19',
  start: '11:20',
  end: '12:05',
  subject: 'mdk',
  title: 'МДК',
  room: '31',
  teacher: 'Фёдорова А. В.',
};
const entry = (
  kind: string,
  id: string,
  data: Fields,
  updated = '2027-01-18',
): Entry => ({ kind, id, data, updated, version: 1 });
const desk = {
  today: '2027-01-18',
  date: lesson.date,
  lessons: [lesson],
  stats: [{ subject: 'mdk' }],
  subjects: {
    mdk: {
      short: 'МДК',
      full: 'Технология обработки',
      teacher: lesson.teacher,
    },
  },
  records: [
    entry('note', 'n', { title: 'Проверка', text: 'Отчёт надо дополнить' }),
    entry('task', 't', { title: 'Отчёт о практике' }, '2027-01-12'),
    entry('shift_log', '2027-01-12', { work: 'Точение втулки' }),
    entry('assistant_profile', 'private', { name: 'Отчёт' }),
    entry('attendance', 'mark', {
      subject: 'mdk',
      status: 'present',
      date: '2027-01-12',
    }),
  ],
} as unknown as Desk;

it('ищет занятие и профиль преподавателя по фамилии, предмету и номеру аудитории', () => {
  const directory = directoryData(desk);
  const find = (term: string) => schoolMatches(desk, clean(term), directory);
  expect(find('  ФЕДОРОВА ').people).toEqual([
    expect.objectContaining({ kind: 'teacher', key: 'федорова а. в.' }),
  ]);
  expect(find('Фёдорова').lessons).toEqual([lesson]);
  expect(find('каб. 31').lessons).toEqual([lesson]);
  expect(find('Обработки').people[0]).toMatchObject({
    kind: 'subject',
    key: 'mdk',
  });
  expect(find('МДК').lessons).toEqual([lesson]);
});

it('ставит название выше текста и не раскрывает служебные записи', () => {
  expect(recordMatches(desk, clean('ОТЧеТ')).map((r) => r.id)).toEqual([
    't',
    'n',
  ]);
  expect(recordMatches(desk, 'втулки')[0].kind).toBe('shift_log');
  expect(recordMatches(desk, '').map((r) => r.kind)).toEqual([
    'note',
    'shift_log',
    'task',
  ]);
  expect(desk.records[0].id).toBe('n');
});

it('показывает контекст совпадения в длинном сообщении', () => {
  const text =
    'длинное '.repeat(60) + 'Чертёж детали\nна завтра ' + 'детали '.repeat(35);
  expect(excerpt(text, 'чертеж', 61)).toContain('Чертёж детали на завтра');
  expect(excerpt(text, 'чертеж', 61).length).toBeLessThanOrEqual(63);
});

it('связывает заметку и задачу с выбранным занятием и ограничивает дату оценки', () => {
  const draft = { subject: 'mdk', lesson: lesson.date + '.11:20' };
  expect(lessonDraft('task', desk, lesson)).toEqual({
    ...draft,
    due: desk.date,
  });
  expect(lessonDraft('note', desk, lesson)).toEqual(draft);
  expect(lessonDraft('grade', desk, lesson)).toEqual({
    subject: 'mdk',
    date: desk.today,
  });
  expect(
    lessonDraft('task', { ...desk, today: '2027-01-22' }, lesson).due,
  ).toBe('2027-01-22');
});
