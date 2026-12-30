import { describe, expect, it } from 'vitest';
import { crossed, swipeAxis } from './swipe';

describe('Swipe intent', () => {
  it('keeps tap jitter below the lock threshold', () => {
    expect(swipeAxis(9, -9)).toBe('pending');
    expect(swipeAxis(0, 0)).toBe('pending');
  });
  it('locks to the intended axis in either direction', () => {
    for (const sign of [-1, 1]) {
      expect(swipeAxis(sign * 18, -11)).toBe('x');
      expect(swipeAxis(-11, sign * 18)).toBe('y');
      expect(swipeAxis(17, sign * 14)).toBe('cancel');
    }
  });
  it('allows a deliberate slow drag or a shorter flick', () => {
    expect(crossed(54, 2, 650)).toBe(true);
    expect(crossed(45, 5, 80)).toBe(true);
    expect(crossed(45, 5, 380)).toBe(false);
  });
  it('rejects short taps, diagonals and a return past the start', () => {
    expect(crossed(22, 3, 10)).toBe(false);
    expect(crossed(98, -96, 123)).toBe(false);
    expect(crossed(-90, 2, 132)).toBe(false);
    expect(crossed(0, 0, 0)).toBe(false);
  });
});
