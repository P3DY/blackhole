import { describe, expect, it } from 'vitest';
import { RINGS } from '../src/config.js';
import { sideOf } from '../src/holes.js';

describe('sideOf', () => {
  it('is violet (½) at a tie, whatever the scale', () => {
    for (const mass of [1e-3, 1, 1e9]) expect(sideOf(mass, mass)).toBeCloseTo(0.5, 12);
  });

  it('is fully red at RINGS.blend[1] times your mass or more, and fully blue at RINGS.blend[0] or less', () => {
    expect(sideOf(RINGS.blend[1], 1)).toBeCloseTo(1, 12);
    expect(sideOf(10 * RINGS.blend[1], 1)).toBe(1);
    expect(sideOf(RINGS.blend[0], 1)).toBeCloseTo(0, 12);
    expect(sideOf(RINGS.blend[0] / 10, 1)).toBe(0);
  });

  it('rises steadily with the other hole’s mass, and leans the right way either side of a tie', () => {
    let last = -1;
    for (let ratio = 0.25; ratio <= 4; ratio *= 1.05) {
      const side = sideOf(ratio, 1);
      expect(side).toBeGreaterThanOrEqual(last);
      if (ratio > 1) expect(side).toBeGreaterThan(0.5);
      if (ratio < 1) expect(side).toBeLessThan(0.5);
      last = side;
    }
  });

  it('only depends on the ratio of the masses', () => {
    expect(sideOf(1.4e6, 1e6)).toBeCloseTo(sideOf(1.4, 1), 12);
  });
});
