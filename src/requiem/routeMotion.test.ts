import { nextTick } from './useClock';
import { describe, it, expect } from 'vitest';
import {
  returnRoute,
  dockIndex,
  dockPosition,
  releaseTab,
  routeShift,
} from './routeMotion';
describe('Навигация', () => {
  it('keeps the active tab and the direction consistent on back gestures', () => {
    expect(dockIndex('workshop')).toBe(4);
    expect(routeShift('calendar', 'desk')).toBe(-1);
    expect(routeShift('tools', 'tasks')).toBe(1);
    expect(routeShift('tasks', 'tools')).toBe(-1);
    expect(routeShift('shay', 'shay')).toBe(0);
  });
  it('clamps both ends, snaps slowly and limits flick inertia', () => {
    expect(dockPosition(225, 50, 70)).toBe(2);
    expect(dockPosition(-5, 50, 70)).toBe(0);
    expect(dockPosition(600, 50, 70)).toBe(4);
    expect(releaseTab(2.24, 0)).toBe(2);
    expect(releaseTab(2.24, 10)).toBe(3);
    expect(releaseTab(1.7, -10)).toBe(1);
    expect(releaseTab(0, -10)).toBe(0);
  });
});
it('sleeps until the next Moscow minute unless seconds are visible', () => {
  expect(nextTick(61120, false)).toBe(58880);
  expect(nextTick(61120, true)).toBe(880);
  expect(nextTick(60000, false)).toBe(60000);
  expect(nextTick(86399999, false)).toBe(1);
});

describe('Back from a secondary screen', () => {
  const valid = [
    'desk',
    'tools',
    'oracle',
    'transit',
    'calendar',
    'stats',
    'tasks',
    'subjects',
    'records',
    'room',
  ];
  it('keeps the actual parent of a link, including the trip that opened reminders', () => {
    expect(returnRoute('transit', 'oracle', valid)).toBe('transit');
    expect(returnRoute('calendar', 'transit', valid)).toBe('calendar');
    expect(returnRoute('subjects', 'records', valid)).toBe('subjects');
    expect(returnRoute('records', 'calendar', valid)).toBe('records');
  });
  it('rejects invalid, private or circular links', () => {
    for (const from of ['tasks', 'unknown', 'admin', '__proto__', null, {}])
      expect(returnRoute(from, 'tasks', valid)).toBe('tools');
    expect(
      returnRoute(
        'transit',
        'oracle',
        valid.filter((k) => k !== 'transit'),
      ),
    ).toBe('tools');
  });
});
