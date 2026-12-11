import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDisk } from '../src/disk.js';
import { EDDINGTON, MAX_HOLES } from '../src/config.js';

const hole = (index, x, allowance = Infinity) => ({ index, position: new THREE.Vector3(x, 0, 0), velocity: new THREE.Vector3(), size: 0.1, allowance });
const colors = new Float32Array(3);
const spot = new THREE.Vector3();
const distance = (disk, i, center) => Math.hypot(disk.save().positions[i * 3] - center.x, disk.save().positions[i * 3 + 2] - center.z);

describe('disk', () => {
  it('moves particles to their black holes’ new slots on load, and drops those whose holes are gone', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = hole(0, 0);
    const b = hole(1, 100);
    const c = hole(2, -100);
    const colors = new Float32Array([1, 0, 0, 0, 1, 0, 0, 0, 1]);
    const spot = new THREE.Vector3();
    for (let i = 0; i < 3; i++) disk.add(spot.set(1, 0, 0), 0, 0, a, colors, 0, 1, 1);
    for (let i = 0; i < 2; i++) disk.add(spot.set(101, 0, 0), 0, 0, b, colors, 3, 1, 2);
    for (let i = 0; i < 4; i++) disk.add(spot.set(-99, 0, 0), 0, 0, c, colors, 6, 1, 4);
    const saved = disk.save();
    expect(saved.count).toBe(9);

    // a comes back in slot 5, b is gone, c comes back in slot 0.
    const remap = new Int16Array(MAX_HOLES).fill(-1);
    remap[0] = 5;
    remap[2] = 0;
    disk.clear();
    disk.load(saved, remap);
    expect(disk.count).toBe(7);

    // Absorb everything (shadows bigger than every orbit) and count what each new slot got.
    const slots = [];
    slots[5] = { ...a, size: 1000 };
    slots[0] = { ...c, size: 1000 };
    const absorbed = disk.update(0.016, slots);
    expect(absorbed.count[5]).toBe(3);
    expect(absorbed.count[0]).toBe(4);
    expect(absorbed.mass[5]).toBeCloseTo(3);
    expect(absorbed.mass[0]).toBeCloseTo(16);
    expect(disk.count).toBe(0);
  });

  it('releases one black hole’s particles and keeps the rest packed', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = hole(3, 0);
    const b = hole(4, 50);
    const colors = new Float32Array(3);
    const spot = new THREE.Vector3();
    for (let i = 0; i < 10; i++) disk.add(spot.set(i % 2 ? 51 : 1, 0, 0), 0, 0, i % 2 ? b : a, colors, 0, 1, 1);
    disk.release(3);
    expect(disk.count).toBe(5);
    const slots = [];
    slots[4] = { ...b, size: 1000 };
    expect(disk.update(0.016, slots).count[4]).toBe(5);
  });

  it('absorbs while the allowance lasts, then blows the rest out as a wind', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = hole(0, 0, 1.5); // room for the first particle, and the second puts it in debt
    for (let i = 0; i < 4; i++) disk.add(spot.set(0.01, 0, 0), 0, 0, a, colors, 0, 1, 1);
    const slots = [a];
    const absorbed = disk.update(0.016, slots);
    expect(absorbed.count[0]).toBe(2);
    expect(absorbed.mass[0]).toBeCloseTo(2);
    expect(absorbed.blown[0]).toBeCloseTo(2);
    expect(a.allowance).toBeCloseTo(-0.5);
    expect(disk.count).toBe(2);

    // The wind carries them out past the shadow, and while it does they can't be absorbed, even with room again.
    a.allowance = Infinity;
    for (let t = 0; t < 1; t += 0.016) expect(disk.update(0.016, slots).count[0]).toBe(0);
    for (let i = 0; i < 2; i++) expect(distance(disk, i, a.position)).toBeGreaterThan(3 * a.size);

    // Once its time is up, it settles back into the disk, falling slowly at first, and is absorbed.
    for (let t = 1; t < EDDINGTON.life * (1 + EDDINGTON.spread); t += 0.016) disk.update(0.016, slots);
    expect(disk.count).toBe(2);
    expect(Array.from(disk.save().winds).every((clock) => clock < 0)).toBe(true);
    let back = 0;
    for (let t = 0; t < EDDINGTON.life + 20; t += 0.016) back += disk.update(0.016, slots).count[0];
    expect(back).toBe(2);
    expect(disk.count).toBe(0);
  });

  it('lets another roaming black hole take matter from the wind', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = hole(0, 0, 0);
    const b = hole(1, 0.8, Infinity); // its reach covers where a's wind blows
    disk.add(spot.set(0.01, 0, 0), 0, 0, a, colors, 0, 1, 1);
    const slots = [a, b];
    expect(disk.update(0.016, slots, [a, b]).blown[0]).toBeCloseTo(1);
    let taken = 0;
    for (let t = 0; t < 30 && disk.count > 0; t += 0.016) taken += disk.update(0.016, slots, [a, b]).count[1];
    expect(taken).toBe(1);
    expect(a.allowance).toBe(0);
  });

  it('keeps the wind through a checkpoint', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = hole(0, 0, 0);
    disk.add(spot.set(0.01, 0, 0), 0, 0, a, colors, 0, 1, 1);
    disk.update(0.016, [a]);
    const saved = disk.save();
    expect(saved.winds[0]).toBeGreaterThan(0);
    disk.clear();
    const remap = new Int16Array(MAX_HOLES).fill(-1);
    remap[0] = 0;
    disk.load(saved, remap);
    expect(disk.save().winds[0]).toBe(saved.winds[0]);
  });
});
