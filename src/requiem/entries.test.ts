import { describe, it, expect } from 'vitest';
import { type Desk, type Entry } from './client';
import { notesFor, rowsFor, noteTask, recordDay, lessonLink } from './entries';

const note: Entry = {
  id: '1',
  kind: 'note',
  updated: '2026-12-28T21:15:00Z',
  version: 1,
  data: {
    title: 'Чертёж',
    text: 'Личный конспект',
    subject: 'mdk',
    lesson: '2026-12-16.09:00',
    link: 'obsidian://open?file=note',
  },
};
const other = { ...note, id: '2', data: { ...note.data, lesson: '' } };
const common = { ...note, id: '3', data: { title: 'Общее', subject: '' } };
const desk = {
  subjects: { mdk: { short: 'МДК', full: 'Обработка деталей' } },
  records: [other, common, note],
} as unknown as Desk;
describe('Personal notebook', () => {
  it('keeps slot entries at the top without dropping other notes on that subject', () => {
    expect(notesFor(desk.records, 'mdk', '2026-12-16.09:00')).toEqual([
      note,
      other,
    ]);
    expect(notesFor(desk.records, 'other', '2026-12-16.09:00')).toEqual([]);
    expect(rowsFor(desk, ['note'], '', '-')).toEqual([common]);
  });
  it('finds subjects, full text and ё, preserving the existing ordering', () => {
    for (const q of ['чертеж', 'обработка ДЕТАЛЕЙ', ' мдк ', 'конспект'])
      expect(rowsFor(desk, ['note'], q)).toEqual([other, note]);
    expect(rowsFor(desk, ['grade'], 'МДК')).toEqual([]);
  });
  it('uses the Moscow date and rejects invalid lesson anchors', () => {
    expect(recordDay(note)).toBe('2026-12-29');
    expect(lessonLink('2026-02-29.09:00')).toBeNull();
    expect(lessonLink('2026-12-16.24:59')).toBeNull();
    expect(lessonLink(note.data.lesson)).toEqual({
      day: '2026-12-16',
      start: '09:00',
    });
  });
  it('offers a linked personal task without copying the body or a device link', () => {
    expect(noteTask(note.data, '2026-12-29')).toEqual({
      title: 'Чертёж',
      subject: 'mdk',
      due: '2026-12-29',
      lesson: '2026-12-16.09:00',
      link: '',
    });
  });
});
