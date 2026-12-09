import { describe, expect, it } from 'vitest';
import { pack, restoreField, unpack } from '../src/stream.js';
import { mulberry32 } from '../src/utils.js';

describe('pack / unpack', () => {
  it.each([0, 1, 7, 8, 9, 1000, 4097])('round-trips %i flags', (count) => {
    const random = mulberry32(count + 1);
    const alive = new Uint8Array(count);
    for (let i = 0; i < count; i++) alive[i] = random() < 0.6 ? 1 : 0;
    const bits = pack(alive);
    expect(bits.length).toBe(Math.ceil(count / 8));
    const back = new Uint8Array(count).fill(7);
    unpack(bits, back);
    expect(back).toEqual(alive);
  });
});

describe('restoreField', () => {
  const field = (count) => ({ count, alive: new Float32Array(count).fill(1), remaining: count });
  const saved = (count, eaten = [0, 3]) => {
    const alive = new Float32Array(count).fill(1);
    for (const i of eaten) alive[i] = 0;
    return { eaten: pack(alive), remaining: count - eaten.length, count };
  };

  it('puts back a field saved with as many stars', () => {
    const into = field(20);
    expect(restoreField(saved(20), into)).toBe(true);
    expect(into.remaining).toBe(18);
    expect([into.alive[0], into.alive[1], into.alive[3]]).toEqual([0, 1, 0]);
  });

  it('skips a field saved with another number of stars, rather than unpacking it', () => {
    // 20 and 22 stars both pack into 3 bytes, so only the count tells them apart.
    for (const count of [22, 19, 40]) {
      const into = field(count);
      expect(restoreField(saved(20), into)).toBe(false);
      expect(into.remaining).toBe(count);
      expect(into.alive.every((flag) => flag === 1)).toBe(true);
    }
  });

  it('skips a field saved without its count, or with bits of the wrong length', () => {
    const { eaten, remaining } = saved(20);
    expect(restoreField({ eaten, remaining }, field(20))).toBe(false);
    expect(restoreField({ eaten: eaten.slice(0, 2), remaining, count: 20 }, field(20))).toBe(false);
    expect(restoreField({ eaten, remaining: 21, count: 20 }, field(20))).toBe(false);
  });

  it('survives a trip through IndexedDB', () => {
    const into = field(20);
    expect(restoreField(structuredClone(saved(20)), into)).toBe(true);
    expect(into.remaining).toBe(18);
  });
});
