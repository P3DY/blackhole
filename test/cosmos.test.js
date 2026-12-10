import { describe, expect, it, vi } from 'vitest';
import { COSMOS } from '../src/config.js';

const RINGS = 12; // rings checked past the first

describe('cosmos', () => {
  it('lays out the same cells every time', async () => {
    const first = await import('../src/cosmos.js');
    const a = first.cellAt(COSMOS.firstRing + 3, 2);
    vi.resetModules(); // a fresh memo
    const second = await import('../src/cosmos.js');
    const b = second.cellAt(COSMOS.firstRing + 3, 2);
    expect(b).not.toBe(a);
    expect(b).toEqual(a);
  });

  it('never lets cells overlap, in a ring or between neighbouring rings', async () => {
    const { cellAt } = await import('../src/cosmos.js');
    const cells = [];
    for (let ring = COSMOS.firstRing; ring < COSMOS.firstRing + RINGS; ring++) {
      for (let sector = 0; sector < COSMOS.sectors; sector++) cells.push(cellAt(ring, sector));
    }
    for (let i = 0; i < cells.length; i++) {
      for (let j = i + 1; j < cells.length; j++) {
        const a = cells[i];
        const b = cells[j];
        const gap = Math.hypot(a.x - b.x, a.z - b.z) - a.radius - b.radius;
        expect(gap, `${a.key} and ${b.key}`).toBeGreaterThan(0);
      }
    }
  });

  it('builds a cell’s particles the same way every time', async () => {
    const { cellAt } = await import('../src/cosmos.js');
    const { buildCellParts } = await import('../src/fields.js');
    const cell = cellAt(COSMOS.firstRing, 4);
    const a = buildCellParts(cell);
    const b = buildCellParts(cell);
    expect(a.length).toBe(b.length);
    a.forEach((part, i) => {
      expect(part.particles.positions).toEqual(b[i].particles.positions);
      expect(part.masses).toEqual(b[i].masses);
    });
  });
});

describe('progress toward the universe', () => {
  it('runs from 0 at the start to 1 at UNIVERSE_MASS, by tier', async () => {
    const { progressOf } = await import('../src/cosmos.js');
    const { START_MASS, UNIVERSE_MASS, TIER_GROWTH, massTier } = await import('../src/config.js');
    expect(progressOf(START_MASS).share).toBe(0);
    expect(progressOf(UNIVERSE_MASS).share).toBeCloseTo(1, 12);
    expect(progressOf(UNIVERSE_MASS * 1e6).share).toBe(1);
    const tenth = TIER_GROWTH ** (3 * 0.1 * massTier(UNIVERSE_MASS));
    expect(progressOf(tenth).share).toBeCloseTo(0.1, 9);
  });

  it('names the scale you are at', async () => {
    const { OPENING_TITLE, progressOf } = await import('../src/cosmos.js');
    const { BANDS, TIER_GROWTH } = await import('../src/config.js');
    const atTier = (tier) => TIER_GROWTH ** (3 * tier);
    expect(progressOf(atTier(3)).title).toBe(OPENING_TITLE);
    for (const band of BANDS) expect(progressOf(atTier(band.from + 0.1)).title).toBe(band.title);
  });

  it('marks where each scale inside the observable universe starts, in order', async () => {
    const { SCALE_MARKS } = await import('../src/cosmos.js');
    const { BANDS, UNIVERSE_MASS, massTier } = await import('../src/config.js');
    expect(SCALE_MARKS).toHaveLength(BANDS.filter((band) => band.from < massTier(UNIVERSE_MASS)).length);
    SCALE_MARKS.forEach((share, i) => {
      expect(share).toBeGreaterThan(i ? SCALE_MARKS[i - 1] : 0);
      expect(share).toBeLessThan(1);
    });
  });
});
