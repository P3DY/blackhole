import { describe, expect, it } from 'vitest';
import { SAVE_VERSION, fits, summarize } from '../src/save.js';

const counts = [10, 17];
const checkpoint = () => ({
  fields: counts.map((count) => ({ eaten: new Uint8Array(Math.ceil(count / 8)), remaining: count, angle: 0 })),
  cosmos: new Map(),
  holes: [{ key: 'player' }],
  disk: { count: 0, positions: new Float32Array(0), winds: new Float32Array(0), tides: new Float32Array(0), clock: 0 },
  stats: { time: 0 },
  view: { x: 0, y: 1, z: 2 },
});
const stored = (changes = {}) => ({ version: SAVE_VERSION, seed: 7, checkpoint: checkpoint(), ...changes });
const shape = { seed: 7, counts };

describe('fits', () => {
  it('takes a checkpoint made by this version of the game', () => {
    expect(fits(stored(), shape)).toBe(true);
    // As IndexedDB gives it back.
    expect(fits(structuredClone(stored()), shape)).toBe(true);
  });

  it('turns away nothing, another version or another universe', () => {
    expect(fits(null, shape)).toBe(false);
    expect(fits(stored({ version: SAVE_VERSION - 1 }), shape)).toBe(false);
    expect(fits(stored({ seed: 8 }), shape)).toBe(false);
  });

  it('turns away fields that are not the opening\'s', () => {
    expect(fits(stored(), { seed: 7, counts: [10] })).toBe(false);
    expect(fits(stored(), { seed: 7, counts: [10, 30] })).toBe(false);
    const saved = stored();
    saved.checkpoint.fields[0].remaining = 11;
    expect(fits(saved, shape)).toBe(false);
  });

  it('turns away a checkpoint with parts missing', () => {
    for (const part of ['cosmos', 'holes', 'disk', 'stats', 'view']) {
      const saved = stored();
      delete saved.checkpoint[part];
      expect(fits(saved, shape)).toBe(false);
    }
    const saved = stored();
    saved.checkpoint.holes = [{ key: 'rival:x' }];
    expect(fits(saved, shape)).toBe(false);
    // A disk from before the Eddington limit's winds.
    const windless = stored();
    delete windless.checkpoint.disk.winds;
    expect(fits(windless, shape)).toBe(false);
    // A disk from before tidal disruption.
    const tideless = stored();
    delete tideless.checkpoint.disk.tides;
    expect(fits(tideless, shape)).toBe(false);
  });
});

describe('summarize', () => {
  const full = () => ({
    ...checkpoint(),
    cosmos: new Map([['cell:7:2', { fields: [{ remaining: 5 }, null], core: { gone: false, mass: 3 }, rival: true }]]),
    holes: [
      { key: 'rival:a', state: 'alive', mass: 2.123456789123, allowance: 0.01, position: { x: 1, y: 0, z: -2 } },
      { key: 'player', state: 'falling', mass: 1, allowance: -0.002, position: { x: 0.5, y: 0, z: 0.25 } },
    ],
    disk: { count: 2, positions: new Float32Array([1, 2, 3, 4, 5, 6]), winds: new Float32Array([0, 1.5]), tides: new Float32Array([-1, 0.25]), clock: 3 },
    visited: ['opening:1', 'opening:0'],
    won: false,
  });

  it('reads the same once IndexedDB has stored and given it back', () => {
    expect(summarize(structuredClone(full()))).toEqual(summarize(full()));
  });

  it('does not depend on which slot each black hole had', () => {
    const reordered = full();
    reordered.holes.reverse();
    expect(summarize(reordered)).toEqual(summarize(full()));
  });

  it('notices an eaten star and a moved black hole', () => {
    const eaten = full();
    eaten.fields[1].eaten[0] = 1;
    expect(summarize(eaten).fields).not.toEqual(summarize(full()).fields);
    const moved = full();
    moved.holes[0].position.x += 1e-3;
    expect(summarize(moved).holes).not.toEqual(summarize(full()).holes);
    const fed = full();
    fed.holes[1].allowance = 0.003;
    expect(summarize(fed).holes).not.toEqual(summarize(full()).holes);
    const settled = full();
    settled.disk.winds[1] = 0;
    expect(summarize(settled).disk).not.toEqual(summarize(full()).disk);
    const torn = full();
    torn.disk.tides[0] = 0;
    expect(summarize(torn).disk).not.toEqual(summarize(full()).disk);
  });
});
