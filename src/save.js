// Keeps the last checkpoint across reloads, in IndexedDB. A checkpoint (see saveCheckpoint() in game.js) is made of
// plain objects, typed arrays, a Map and Vector3s, which IndexedDB stores as they are (the Vector3s come back as
// plain { x, y, z }, which is all restore() reads from them).
//
// Every call settles, and none throws: without IndexedDB (some private windows, or blocked site data) the game
// simply doesn't remember anything across reloads.

import { STORAGE } from './config.js';

// Bump this when a checkpoint's shape changes, so older saves are ignored rather than half restored.
export const SAVE_VERSION = 5;

const DB_NAME = STORAGE;
const STORE = 'saves';
const KEY = 'checkpoint';

// Whether `saved` (as stored: { version, seed, checkpoint }) can be restored into a game whose universe has seed
// `seed` and whose opening fields hold `counts` stars each.
export function fits(saved, { seed, counts }) {
  if (!saved || saved.version !== SAVE_VERSION || saved.seed !== seed) return false;
  const { checkpoint } = saved;
  if (!checkpoint || !Array.isArray(checkpoint.fields) || checkpoint.fields.length !== counts.length) return false;
  const fieldsFit = checkpoint.fields.every(
    (field, i) => field?.eaten instanceof Uint8Array && field.eaten.length === Math.ceil(counts[i] / 8) && field.remaining <= counts[i],
  );
  return (
    fieldsFit &&
    checkpoint.cosmos instanceof Map &&
    Array.isArray(checkpoint.holes) &&
    checkpoint.holes.some((hole) => hole?.key === 'player') &&
    checkpoint.disk?.positions instanceof Float32Array &&
    checkpoint.disk.winds instanceof Float32Array &&
    checkpoint.disk.tides instanceof Float32Array &&
    typeof checkpoint.disk.clock === 'number' &&
    Boolean(checkpoint.stats) &&
    Boolean(checkpoint.view)
  );
}

// A checkpoint summed up as plain JSON, for the smoke test to compare what was saved with what a reload brought
// back: each opening field's stars left and a checksum of its bits, each cell delta's fields left, core and rival,
// each black hole's key, state, mass, spin, place and Eddington allowance (to 9 digits, and sorted, since slots can change),
// the disk's count and checksums of its positions, its wind and its tides, the stats, the places named and whether you've won.
export function summarize({ fields, cosmos, holes, disk, stats, visited, won }) {
  const sum = (bytes) => bytes.reduce((total, byte, i) => (total + byte * (i + 1)) % 1000003, 0);
  return {
    fields: fields.map(({ eaten, remaining }) => [remaining, sum(eaten)]),
    cosmos: [...cosmos].map(([key, delta]) => [key, delta.fields.map((field) => field?.remaining ?? null), delta.core, delta.rival]).sort(),
    holes: holes
      .map((hole) => [
        hole.key,
        hole.state,
        +hole.mass.toPrecision(9),
        +(hole.spin ?? 0).toPrecision(9),
        +hole.position.x.toPrecision(9),
        +hole.position.z.toPrecision(9),
        +(hole.allowance ?? 0).toPrecision(9),
      ])
      .sort(),
    disk: [disk.count, ...[disk.positions, disk.winds, disk.tides].map((array) => sum(new Uint8Array(array.buffer, array.byteOffset, array.byteLength)))],
    stats,
    visited: [...visited].sort(),
    won,
  };
}

export function createSaves() {
  let opened = null;

  // The database, opened once. Rejects if there isn't one to be had.
  function database() {
    opened ??= new Promise((resolve, reject) => {
      const request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = () => request.result.createObjectStore(STORE);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error('blocked'));
    });
    return opened;
  }

  // Runs `work(store)` in a transaction, and resolves with its request's result once the transaction is done.
  async function run(mode, work) {
    const db = await database();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(STORE, mode);
      const request = work(transaction.objectStore(STORE));
      transaction.oncomplete = () => resolve(request.result);
      transaction.onerror = () => reject(transaction.error);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  const quietly = (what) => (error) => {
    console.warn(`Couldn't ${what} the checkpoint, so it won't survive a reload.`, error);
    return null;
  };

  return {
    // Stores `checkpoint`, replacing the last. Checkpoints aren't changed once made, so it needn't be copied first.
    store(checkpoint, seed) {
      return run('readwrite', (store) => store.put({ version: SAVE_VERSION, seed, checkpoint }, KEY)).catch(quietly('save'));
    },

    // What was stored, as { version, seed, checkpoint }, or null.
    load() {
      return run('readonly', (store) => store.get(KEY)).then((saved) => saved ?? null, quietly('load'));
    },

    clear() {
      return run('readwrite', (store) => store.delete(KEY)).catch(quietly('forget'));
    },
  };
}
