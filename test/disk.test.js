import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { createDisk } from '../src/disk.js';
import { EDDINGTON, MAX_HOLES, tidalRadius } from '../src/config.js';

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

  it('tears stars apart inside the tidal radius, below the Hills mass', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = { ...hole(0, 0), mass: 8 }; // tides reach about 5.4 shadow radii out
    const tide = tidalRadius(a.mass) * a.size;
    disk.add(spot.set(tide * 1.5, 0, 0), 0, 0, a, colors, 0, 1, 1);
    disk.add(spot.set(tide * 0.9, 0, 0), 0, 0, a, colors, 0, 1, 1);
    disk.update(0.016, [a]);
    expect(Array.from(disk.save().tides)).toEqual([-1, Math.fround(0.016)]); // torn at once, on the disk's clock
    // The other falls in past it, and is torn apart on the way.
    let r = Infinity;
    while (r > tide * 0.95) {
      disk.update(0.016, [a]);
      r = distance(disk, 0, a.position);
    }
    const { tides } = disk.save();
    expect(tides[0]).toBeGreaterThan(tides[1]);
  });

  it('swallows stars whole above the Hills mass', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = { ...hole(0, 0), mass: 120 }; // a little past the Milky Way's tier: its tide is inside its shadow
    for (let i = 0; i < 5; i++) disk.add(spot.set(0.1 + 0.08 * i, 0, 0), 0, 0, a, colors, 0, 1, 1);
    let eaten = 0;
    while (disk.count > 0) {
      expect(Array.from(disk.save().tides).every((tide) => tide < 0)).toBe(true);
      eaten += disk.update(0.016, [a]).count[0];
    }
    expect(eaten).toBe(5);
  });

  it('keeps how long ago each star was torn apart through a checkpoint', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = { ...hole(0, 0), mass: 1 };
    disk.add(spot.set(0.3, 0, 0), 0, 0, a, colors, 0, 1, 1);
    for (let step = 0; step < 10; step++) disk.update(0.05, [a]);
    const saved = disk.save();
    expect(saved.clock - saved.tides[0]).toBeCloseTo(0.45, 5);
    // Later on, on a clock that has moved on.
    disk.update(3, [{ ...a, size: 1e-4 }]);
    disk.clear();
    const remap = new Int16Array(MAX_HOLES).fill(-1);
    remap[0] = 0;
    disk.load(saved, remap);
    const back = disk.save();
    expect(back.clock).toBe(saved.clock);
    expect(back.tides).toEqual(saved.tides);
    disk.update(0.05, [a]);
    expect(disk.save().clock - disk.save().tides[0]).toBeCloseTo(0.5, 5);
  });

  it('tells the shader how each particle moves relative to its black hole, not with it', () => {
    const disk = createDisk(new THREE.PointsMaterial());
    const a = { ...hole(0, 0), velocity: new THREE.Vector3(10, 0, 0) }; // far faster than the disk turns
    disk.add(spot.set(0.3, 0, 0), 10, 0, a, colors, 0, 1, 1);
    for (let step = 0; step < 60; step++) {
      a.position.x += a.velocity.x * 0.016;
      disk.update(0.016, [a]);
    }
    const motion = disk.points.geometry.getAttribute('aMotion').array;
    const [x, z] = [disk.save().positions[0] - a.position.x, disk.save().positions[2] - a.position.z];
    const r = Math.hypot(x, z);
    const speed = Math.hypot(motion[0], motion[1]);
    // About the disk's own flow there: mostly around the black hole, a little inward.
    expect(speed).toBeLessThan(3);
    expect(Math.abs(motion[0] * x + motion[1] * z) / (speed * r)).toBeLessThan(0.5);
    expect(motion[0] * x + motion[1] * z).toBeLessThan(0);
  });
});
