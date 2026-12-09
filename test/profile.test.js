import { describe, expect, it } from 'vitest';
import { FRAMES, createProfiler, percentile } from '../src/profile.js';

// A profiler on a clock that only moves when told to.
function fake() {
  const clock = { now: 0 };
  return { clock, profiler: createProfiler(() => clock.now) };
}

// Plays one frame: each [name, ms] step takes that long, then the frame ends.
function frame({ clock, profiler }, steps, keep = true) {
  profiler.start();
  for (const [name, ms] of steps) {
    clock.now += ms;
    profiler.mark(name);
  }
  profiler.end(keep);
}

describe('percentile', () => {
  it('takes the nearest rank', () => {
    const sorted = Array.from({ length: 100 }, (_, i) => i + 1);
    expect(percentile(sorted, 50)).toBe(50);
    expect(percentile(sorted, 95)).toBe(95);
    expect(percentile(sorted, 99)).toBe(99);
    expect(percentile([7], 99)).toBe(7);
    expect(percentile([], 50)).toBe(0);
  });
});

describe('createProfiler', () => {
  it('times each section, with the total last', () => {
    const run = fake();
    for (let i = 1; i <= 100; i++) frame(run, [['ai', i / 10], ['disk', 2]]);
    const summary = run.profiler.summary();
    expect(Object.keys(summary)).toEqual(['ai', 'disk', 'total']);
    expect(summary.ai).toMatchObject({ median: 5, p95: 9.5, p99: 9.9 });
    expect(summary.disk).toMatchObject({ median: 2, p95: 2, p99: 2 });
    expect(summary.total.p99).toBeCloseTo(11.9);
  });

  it('shares out the slowest 5% of frames', () => {
    const run = fake();
    for (let i = 0; i < 95; i++) frame(run, [['ai', 1], ['disk', 1]]);
    for (let i = 0; i < 5; i++) frame(run, [['ai', 1], ['disk', 9]]);
    const summary = run.profiler.summary();
    expect(summary.disk.slow).toBe(90);
    expect(summary.ai.slow).toBe(10);
    expect(summary.total.slow).toBe(100);
  });

  it('adds up a section marked twice in a frame, and counts a skipped one as 0', () => {
    const run = fake();
    frame(run, [['ai', 1], ['disk', 1], ['ai', 2]]);
    frame(run, [['disk', 4]]);
    const summary = run.profiler.summary();
    expect(summary.ai.p99).toBe(3);
    expect(summary.ai.median).toBe(0);
  });

  it("drops frames that don't count, and keeps only the last FRAMES", () => {
    const run = fake();
    frame(run, [['ai', 50]], false);
    expect(run.profiler.summary()).toEqual({});
    for (let i = 0; i < FRAMES; i++) frame(run, [['ai', 9]]);
    for (let i = 0; i < FRAMES; i++) frame(run, [['ai', 1]]);
    expect(run.profiler.summary().ai.p99).toBe(1);
    run.profiler.reset();
    expect(run.profiler.summary()).toEqual({});
  });
});
