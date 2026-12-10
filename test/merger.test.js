import { describe, expect, it } from 'vitest';
import { MAX_RIPPLES, MERGER, REACH, heardFrom, mergerStrength } from '../src/config.js';

describe('mergerStrength', () => {
  it('is full for equal masses, whichever way round', () => {
    expect(mergerStrength(3, 3)).toBeCloseTo(1);
    expect(mergerStrength(1, 4)).toBeCloseTo(mergerStrength(4, 1));
  });

  it('falls toward its floor as the masses grow apart, never below it', () => {
    let last = Infinity;
    for (const ratio of [1, 0.5, 0.2, 0.05, 0.01, 1e-6]) {
      const strength = mergerStrength(ratio, 1);
      expect(strength).toBeLessThanOrEqual(last);
      expect(strength).toBeGreaterThanOrEqual(MERGER.floor);
      last = strength;
    }
    expect(mergerStrength(1e-9, 1)).toBeCloseTo(MERGER.floor);
  });
});

describe('heardFrom', () => {
  it('is full beside you, half at MERGER.hear reach radii, and fades further out at every size', () => {
    for (const shadow of [0.08, 5, 4e6]) {
      expect(heardFrom(0, shadow)).toBe(1);
      expect(heardFrom(MERGER.hear * REACH * shadow, shadow)).toBeCloseTo(0.5);
      expect(heardFrom(10 * MERGER.hear * REACH * shadow, shadow)).toBeLessThan(MERGER.quiet);
    }
  });
});

describe('ripples', () => {
  it('fit in a few lens pass uniforms and fade out before they cross a screen of reach radii', () => {
    expect(MAX_RIPPLES).toBeGreaterThan(0);
    expect(MAX_RIPPLES).toBeLessThanOrEqual(8);
    expect(MERGER.speed * MERGER.life).toBeLessThan(2 * MERGER.hear * REACH);
  });
});
