// A profiler for playtest builds: `?profile` in the address times each step of the frame (see game.js) and keeps
// the last FRAMES frames, so `blackHole.profile` in the console gives each step's median, 95th and 99th
// percentiles in milliseconds. Without `?profile` nothing is made and nothing is timed.

// Enough for a minute at 60 Hz, or 25 s at 144 Hz.
export const FRAMES = 4096;

// Times the steps of a frame. Call `start()` before the first, `mark(name)` at the end of each (it's charged with
// the time since the last mark), and `end()` once the frame is over: a frame that doesn't count (`keep` false,
// as while paused) is dropped. `now` is the clock, in milliseconds.
export function createProfiler(now = () => performance.now()) {
  const sections = new Map(); // name → Float64Array of FRAMES times, a ring buffer
  const current = new Map(); // name → this frame's time so far
  let frames = 0; // frames kept, ever (the buffers hold the last FRAMES)
  let began = 0;
  let last = 0;

  return {
    start() {
      current.clear();
      began = last = now();
    },

    mark(name) {
      const time = now();
      current.set(name, (current.get(name) ?? 0) + time - last);
      last = time;
    },

    end(keep = true) {
      if (!keep) return;
      current.set('total', last - began);
      const slot = frames % FRAMES;
      for (const [name, time] of current) {
        let times = sections.get(name);
        if (!times) {
          // A section first seen now counted 0 in every frame before.
          times = new Float64Array(FRAMES);
          sections.set(name, times);
        }
        times[slot] = time;
      }
      // A section skipped this frame took no time in it.
      for (const [name, times] of sections) if (!current.has(name)) times[slot] = 0;
      frames++;
    },

    // Each section's median, 95th and 99th percentiles in milliseconds, and its share of the slowest 5% of
    // frames (by total), in the order the sections were first marked, with the total last.
    summary() {
      return summarize(sections, Math.min(frames, FRAMES));
    },

    reset() {
      sections.clear();
      frames = 0;
    },
  };
}

// The `p`th percentile (0–100) of sorted `values`, by the nearest rank.
export function percentile(sorted, p) {
  if (sorted.length === 0) return 0;
  const rank = Math.ceil((p / 100) * sorted.length);
  return sorted[Math.min(sorted.length, Math.max(1, rank)) - 1];
}

export function summarize(sections, count) {
  const result = {};
  const total = sections.get('total');
  if (!total || count === 0) return result;
  // The slowest 5% of frames, by their total.
  const order = Array.from({ length: count }, (_, i) => i).sort((a, b) => total[b] - total[a]);
  const slow = order.slice(0, Math.max(1, Math.round(count / 20)));
  const slowTotal = slow.reduce((sum, i) => sum + total[i], 0);

  const names = [...sections.keys()].filter((name) => name !== 'total');
  names.push('total');
  for (const name of names) {
    const times = sections.get(name);
    const sorted = times.slice(0, count).sort();
    const slowTime = slow.reduce((sum, i) => sum + times[i], 0);
    result[name] = {
      median: round(percentile(sorted, 50)),
      p95: round(percentile(sorted, 95)),
      p99: round(percentile(sorted, 99)),
      slow: slowTotal > 0 ? Math.round((100 * slowTime) / slowTotal) : 0,
    };
  }
  return result;
}

const round = (ms) => Math.round(ms * 1000) / 1000;
