import { describe, expect, it } from 'vitest';
import { HAPTICS } from '../src/config.js';
import { pulseOf, threatOf } from '../src/haptics.js';

describe('pulseOf', () => {
  it('is still when nothing heavier is near', () => {
    expect(pulseOf(0)).toBeNull();
    expect(pulseOf(HAPTICS.pulse.least / 2)).toBeNull();
    expect(pulseOf(threatOf(0))).toBeNull();
    expect(pulseOf(threatOf(0.2))).toBeNull(); // where the growl and the vignette start
    expect(pulseOf(NaN)).toBeNull();
  });

  it('beats longer and faster as the threat grows, up to the worst', () => {
    let last = null;
    for (let threat = HAPTICS.pulse.least; threat <= 1; threat += 0.05) {
      const pulse = pulseOf(threat);
      expect(pulse).not.toBeNull();
      if (last) {
        expect(pulse.length).toBeGreaterThanOrEqual(last.length);
        expect(pulse.every).toBeLessThan(last.every);
      }
      last = pulse;
    }
    expect(pulseOf(1)).toEqual({ length: HAPTICS.pulse.length[1], every: HAPTICS.pulse.every[1] });
    expect(pulseOf(5)).toEqual(pulseOf(1));
  });

  it('never buzzes for most of the time between beats', () => {
    // A pulse that filled its beat would be one long buzz rather than a heartbeat.
    for (let threat = HAPTICS.pulse.least; threat <= 1; threat += 0.05) {
      const { length, every } = pulseOf(threat);
      expect(length / 1000).toBeLessThan(every / 4);
    }
  });
});

describe('HAPTICS', () => {
  it('keeps every buzz short', () => {
    // Patterns alternate on and off, starting on.
    expect(HAPTICS.swallow.length % 2).toBe(1);
    expect(HAPTICS.swallow.reduce((a, b) => a + b, 0)).toBeLessThan(250);
    expect(HAPTICS.tick).toBeLessThan(30);
  });
});
