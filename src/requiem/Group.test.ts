import { describe, expect, it } from 'vitest';
import { precipitation } from './Nightscape';
import { describeCard } from './Group';

describe('Group cards', () => {
  it('keeps the posted lesson date and room in its label', () => {
    const label = describeCard({
      topic: 'lesson',
      day: '2027-01-12',
      start: '09:00',
      title: 'История',
      room: '6',
    });
    expect(label).toMatch(/История · 12 янв.*09:00 · каб. 6/);
  });
  it('shows the status that the author chose', () => {
    expect(describeCard({ topic: 'question', solved: true })).toBe(
      'Вопрос решён',
    );
    expect(describeCard({ topic: 'question' })).toBe('Вопрос группе');
  });
});
describe('Dashboard sky', () => {
  it('shows no precipitation for missing or cloudy data', () => {
    expect([undefined, 0, 3, 48].map(precipitation)).toEqual(
      Array(4).fill('clear'),
    );
  });
  it('distinguishes snow showers from rain', () => {
    expect([71, 75, 85, 86].map(precipitation)).toEqual(Array(4).fill('snow'));
    expect([51, 61, 82, 95].map(precipitation)).toEqual(Array(4).fill('rain'));
  });
});
