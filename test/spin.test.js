import { describe, expect, it } from 'vitest';
import { SPIN, TIER_GROWTH, hillsMass, spinEnergy, spinOfEnergy, tidalRadius } from '../src/config.js';
import { createHole, mergedSpin, spendSpin, spinUp, startSpin } from '../src/holes.js';

describe('spin', () => {
  it('grows with feeding, toward SPIN.most and never past it', () => {
    expect(spinUp(0, 0)).toBe(0);
    let spin = 0;
    for (let i = 0; i < 1000; i++) {
      const next = spinUp(spin, 0.01);
      expect(next).toBeGreaterThan(spin);
      expect(next).toBeLessThan(SPIN.most);
      spin = next;
    }
    // A tier's growth (a share of ln TIER_GROWTH³ of its mass, fed bit by bit) spins a hole up most of the way.
    let tier = 0;
    const steps = 1000;
    for (let i = 0; i < steps; i++) tier = spinUp(tier, Math.log(TIER_GROWTH ** 3) / steps);
    expect(tier).toBeGreaterThan(0.8);
    expect(tier).toBeLessThan(0.9);
  });

  it('is fed the same however the matter is split up', () => {
    let bits = 0.2;
    for (let i = 0; i < 10; i++) bits = spinUp(bits, 0.01);
    expect(bits).toBeCloseTo(spinUp(0.2, 0.1), 12);
  });

  it('turns energy back into spin', () => {
    for (const spin of [0, 0.1, 0.5, 0.9, SPIN.most]) expect(spinOfEnergy(spinEnergy(spin))).toBeCloseTo(spin, 6);
    // Its energy rises with spin.
    expect(spinEnergy(0.9)).toBeGreaterThan(spinEnergy(0.5));
  });

  it('pays for boosting before mass does, and only once it has run out', () => {
    const cost = 0.015 / 60;
    const spent = spendSpin(0.9, cost);
    expect(spent.cost).toBe(0);
    expect(spent.spin).toBeLessThan(0.9);
    expect(spinEnergy(0.9) - spinEnergy(spent.spin)).toBeCloseTo(cost, 9);
    const dry = spendSpin(0.01, cost);
    expect(dry.spin).toBe(0);
    expect(dry.cost).toBeCloseTo(cost - spinEnergy(0.01), 12);
    expect(spendSpin(0, cost)).toEqual({ spin: 0, cost });
  });

  it('scatters on a merger, the more the closer the masses', () => {
    const [low, high] = SPIN.scatter;
    // Equal masses: wherever the scatter lands, whatever the spins were.
    expect(mergedSpin(0.9, 1, 0.9, 1, 0)).toBeCloseTo(low, 12);
    expect(mergedSpin(0, 1, 0, 1, 1)).toBeCloseTo(high, 12);
    // A small meal hardly changes it.
    expect(Math.abs(mergedSpin(0.8, 1, 0.2, 0.01, 0) - 0.8)).toBeLessThan(0.05);
    for (let r = 0; r <= 1; r += 0.1) {
      const spin = mergedSpin(0.5, 1, 0.7, 0.4, r);
      expect(spin).toBeGreaterThanOrEqual(0);
      expect(spin).toBeLessThanOrEqual(SPIN.most);
    }
  });

  it('starts cores and rivals with a spin of their own, the same every time, and you with none', () => {
    expect(createHole('player', 'You', 1, { key: 'player' }).spin).toBe(0);
    const core = createHole('core', 'Triangulum core', 10, { key: 'core:opening:2' });
    expect(core.spin).toBe(startSpin('core:opening:2', SPIN.cores));
    expect(core.startSpin).toBe(core.spin);
    const spins = new Set();
    for (let i = 0; i < 50; i++) {
      const spin = startSpin(`core:opening:${i}`, SPIN.cores);
      expect(spin).toBeGreaterThanOrEqual(SPIN.cores[0]);
      expect(spin).toBeLessThan(SPIN.cores[1]);
      spins.add(spin.toFixed(3));
    }
    expect(spins.size).toBeGreaterThan(40);
    const rival = createHole('rival', 'Sköll', 0.5);
    expect(rival.spin).toBeGreaterThanOrEqual(SPIN.rivals[0]);
    expect(rival.spin).toBeLessThan(SPIN.rivals[1]);
  });

  it('raises the Hills mass, so a spinning hole tears stars apart further out', () => {
    expect(hillsMass(SPIN.most)).toBeGreaterThan(hillsMass(0));
    expect(tidalRadius(200, 0.9)).toBeGreaterThan(tidalRadius(200, 0));
  });
});
