import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUDIO } from '../src/config.js';
import { loudness } from '../src/audio.js';
import { readLevel } from '../src/settings.js';

describe('loudness', () => {
  it("is AUDIO's gain at the top of a slider, silent at the bottom, and rises all the way", () => {
    for (const key of ['music', 'ambience', 'effects']) {
      expect(loudness(key, 1)).toBe(AUDIO[key]);
      expect(loudness(key, 0)).toBe(0);
      let last = -1;
      for (let level = 0; level <= 1; level += 0.05) {
        expect(loudness(key, level)).toBeGreaterThan(last);
        last = loudness(key, level);
      }
    }
  });

  it('is well down at halfway, where a linear gain would only be 6 dB down', () => {
    expect(20 * Math.log10(loudness('music', 0.5) / AUDIO.music)).toBeCloseTo(-12, 0);
  });
});

describe('readLevel', () => {
  const stored = new Map();
  const stub = () =>
    vi.stubGlobal('localStorage', {
      getItem: (key) => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => stored.set(key, String(value)),
    });
  afterEach(() => {
    stored.clear();
    vi.unstubAllGlobals();
  });

  it('reads back what was stored, kept within 0–1', () => {
    stub();
    stored.set('a', '0.35');
    stored.set('b', '4');
    stored.set('c', '-1');
    expect(readLevel('a', 1)).toBe(0.35);
    expect(readLevel('b', 0.5)).toBe(1);
    expect(readLevel('c', 0.5)).toBe(0);
  });

  it('falls back when nothing usable is stored, or there is no storage', () => {
    stub();
    stored.set('junk', 'loud');
    stored.set('empty', '');
    expect(readLevel('missing', 0.7)).toBe(0.7);
    expect(readLevel('junk', 0.7)).toBe(0.7);
    expect(readLevel('empty', 0)).toBe(0);
    vi.stubGlobal('localStorage', undefined);
    expect(readLevel('a', 0.4)).toBe(0.4);
  });
});
