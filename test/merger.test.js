import { describe, expect, it } from 'vitest';
import * as THREE from 'three';
import { DRAG, KICK, MAX_RIPPLES, MERGER, REACH, arrivalMass, heardFrom, kickSpeed, mergerStrength, radiusOf, shadowOf } from '../src/config.js';
import { coastingDistance } from '../src/holes.js';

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

describe('kickSpeed', () => {
  it('is KICK for equal masses, whichever way round', () => {
    expect(kickSpeed(5, 5)).toBeCloseTo(KICK);
    expect(kickSpeed(1, 3)).toBeCloseTo(kickSpeed(3, 1));
  });

  it('falls as the masses grow apart, so a small meal barely moves you', () => {
    let last = Infinity;
    for (const ratio of [1, 0.7, 0.5, 0.25, 0.1, 0.01]) {
      const speed = kickSpeed(ratio, 1);
      expect(speed).toBeLessThan(last + 1e-9);
      last = speed;
    }
    expect(kickSpeed(0.5, 1)).toBeGreaterThan(0.7 * KICK);
    expect(kickSpeed(0.1, 1)).toBeLessThan(0.15 * KICK);
    expect(kickSpeed(0.01, 1)).toBeLessThan(0.002 * KICK);
  });

  // Drag alone stops a kick within kickSpeed() / DRAG shadow radii. The hardest has to carry you well out of your
  // reach (so it's felt) but stay within a galaxy you've just arrived at (50 of your shadow radii across its radius,
  // see arrivalMass()), so it throws you across one but not out of the neighbourhood. And a small meal shouldn't
  // carry you past your own reach.
  it('carries you a few reach radii at most', () => {
    expect(KICK / DRAG).toBeGreaterThan(3 * REACH);
    expect(KICK / DRAG).toBeLessThan(radiusOf(0) / shadowOf(arrivalMass(radiusOf(0))));
    expect(kickSpeed(0.1, 1) / DRAG).toBeLessThan(REACH);
  });
});

describe('coastingDistance', () => {
  const mover = (vx, vz) => ({ position: new THREE.Vector3(0, 0, 0), velocity: new THREE.Vector3(vx, 0, vz) });

  it('is the plain distance while still, and from where you stop once you pass it', () => {
    expect(coastingDistance(mover(0, 0), { x: 3, z: 4 })).toBeCloseTo(5);
    // Heading +x at 2·DRAG coasts to x = 2: a point at x = 5 is 3 away from there.
    expect(coastingDistance(mover(2 * DRAG, 0), { x: 5, z: 0 })).toBeCloseTo(3);
  });

  it('counts a point you coast past as close, and one behind you as far as it is', () => {
    expect(coastingDistance(mover(10 * DRAG, 0), { x: 5, z: 1 })).toBeCloseTo(1);
    expect(coastingDistance(mover(10 * DRAG, 0), { x: -5, z: 0 })).toBeCloseTo(5);
  });

  it('never exceeds the plain distance', () => {
    for (const [vx, vz, x, z] of [[3, -1, 2, 2], [-7, 4, 1, -3], [0.5, 9, -4, 6]]) {
      expect(coastingDistance(mover(vx, vz), { x, z })).toBeLessThanOrEqual(Math.hypot(x, z) + 1e-12);
    }
  });
});
