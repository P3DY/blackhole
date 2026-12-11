import * as THREE from 'three';
import { DISK_CAPACITY, EDDINGTON, INFLOW, INFLOW_MIN, MAX_HOLES, ORBIT_SPEED, REACH, SETTLE, tidalRadius } from './config.js';

// Captured matter around every black hole, simulated on the CPU in one pool. Each particle remembers the
// slot of the black hole it orbits. Live particles are kept packed at the front of the buffers (an absorbed
// one is swapped with the last), so only that stretch is drawn and uploaded.
//
// A black hole past its Eddington limit (its `allowance` spent, see EDDINGTON) blows what reaches its shadow back
// out as a wind. A particle in the wind flies free of the disk for a while, in world space rather than carried
// along with its black hole, and any other roaming black hole that reaches it takes it into its own disk.
//
// A captured star is whole until it comes within its black hole's tidal radius (see TIDE), where it's torn apart:
// from then on the shader draws it flaring, then stretched into a stream along its orbit. A black hole above the
// Hills mass has its tidal radius inside its shadow, so its stars go out whole.
export function createDisk(material) {
  const capacity = DISK_CAPACITY;
  const positions = new Float32Array(capacity * 3);
  const colors = new Float32Array(capacity * 3);
  const scales = new Float32Array(capacity);
  const velocities = new Float32Array(capacity * 3);
  const masses = new Float32Array(capacity);
  const owners = new Uint8Array(capacity); // so at most 256 black hole slots; the shader reads it as aSlot
  // Seconds a particle has left in the wind (above 0), or minus the seconds it has left settling back into a disk
  // from the wind (below 0), or 0 in its disk. In the wind, its velocity is its own, in world space; in a disk, it's
  // the drift from the flow that fades out.
  const winds = new Float32Array(capacity);
  // The disk's clock (game seconds) when each particle was torn apart by its black hole's tide, or -1 while it's whole.
  const tides = new Float32Array(capacity);
  let time = 0;
  // How each particle moved relative to its black hole in its last step (x, z, per second), so the shader can draw a
  // torn star's stream along the way it's really going: matter falling back from the wind isn't orbiting yet.
  const motions = new Float32Array(capacity * 2);

  const geometry = new THREE.BufferGeometry();
  // Positions move every frame. Colors, scales and slots only change as particles come, go or change hands, so
  // they're uploaded only then, and the wind's clocks only while some of it blows (the shader draws a particle in
  // the wind as a gust rather than as disk matter). Where each slot's black hole is, and its shadow, is a uniform
  // array (uHoles), rather than repeated for every particle.
  const moving = new THREE.BufferAttribute(positions, 3).setUsage(THREE.DynamicDrawUsage);
  const gusts = new THREE.BufferAttribute(winds, 1).setUsage(THREE.DynamicDrawUsage);
  const torn = new THREE.BufferAttribute(tides, 1).setUsage(THREE.DynamicDrawUsage);
  const heading = new THREE.BufferAttribute(motions, 2).setUsage(THREE.DynamicDrawUsage);
  const settled = [new THREE.BufferAttribute(colors, 3), new THREE.BufferAttribute(scales, 1), new THREE.BufferAttribute(owners, 1)];
  geometry.setAttribute('position', moving);
  geometry.setAttribute('aColor', settled[0].setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aScale', settled[1].setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aSlot', settled[2].setUsage(THREE.DynamicDrawUsage));
  geometry.setAttribute('aWind', gusts);
  geometry.setAttribute('aTorn', torn);
  geometry.setAttribute('aMotion', heading);
  let changed = false; // whether colors, scales or slots have changed since they were last uploaded
  let tore = false; // whether any star has been torn apart since then
  let blew = false; // whether any particle was in the wind when they were last uploaded
  const holes = Array.from({ length: MAX_HOLES }, () => new THREE.Vector4());
  const tidal = new Float32Array(MAX_HOLES); // per slot: its tidal radius in world units, this frame
  if (material.uniforms) {
    material.uniforms.uHoles = { value: holes };
    material.uniforms.uTime = { value: 0 };
  }
  geometry.setDrawRange(0, 0);

  const points = new THREE.Points(geometry, material);
  points.frustumCulled = false; // the bounding sphere would go stale every frame

  // Per slot: the mass and count that crossed its shadow this frame, and the mass it blew out.
  const absorbed = { mass: new Float32Array(MAX_HOLES), count: new Int32Array(MAX_HOLES), blown: new Float32Array(MAX_HOLES) };

  const disk = {
    points,
    count: 0,

    // (vx, vz) is the star's own velocity when captured. The difference between that and the flow is kept
    // as a drift that fades out, so captured matter eases into orbit instead of snapping.
    add(position, vx, vz, hole, sourceColors, colorOffset, scale, mass) {
      if (disk.count >= capacity) return;
      const i = disk.count++;
      const k = i * 3;
      position.toArray(positions, k);
      join(i, hole, vx, vz, 0);

      colors[k] = sourceColors[colorOffset];
      colors[k + 1] = sourceColors[colorOffset + 1];
      colors[k + 2] = sourceColors[colorOffset + 2];
      scales[i] = scale;
      masses[i] = mass;
      owners[i] = hole.index;
      tides[i] = -1; // the next update() tears it apart if it's already within the tidal radius
      motions[i * 2] = 0;
      motions[i * 2 + 1] = 0;
      changed = true;
    },

    // Moves every particle along a spiral around its black hole (carried along as that moves) and absorbs
    // those that reach the shadow, while the black hole's `allowance` lasts (each takes its mass off it); past
    // that, they're blown out as a wind. Whole stars inside their black hole's tidal radius are torn apart.
    // `slots[i]` is the black hole in slot i, and `eaters` the roaming black holes that can take matter from
    // another's wind. Returns the mass and count absorbed this frame, and the mass blown out, per slot.
    update(delta, slots, eaters = []) {
      const fade = Math.exp(-SETTLE * delta);
      const flatten = Math.exp(-3 * delta);
      const slow = Math.exp(-EDDINGTON.drag * delta);
      absorbed.mass.fill(0);
      absorbed.count.fill(0);
      absorbed.blown.fill(0);
      time += delta;
      if (material.uniforms) material.uniforms.uTime.value = time;
      for (let slot = 0; slot < MAX_HOLES; slot++) {
        const hole = slots[slot];
        if (!hole) continue;
        holes[slot].set(hole.position.x, hole.position.y, hole.position.z, Math.max(hole.size, 1e-4));
        tidal[slot] = hole.mass > 0 ? tidalRadius(hole.mass, hole.spin) * hole.size : 0;
      }
      let i = 0;
      let blows = false;
      let streams = false; // whether any torn star is in a disk, so its motion is worth uploading

      while (i < disk.count) {
        const hole = slots[owners[i]];
        const center = hole.position;
        const shadow = Math.max(hole.size, 1e-4);
        const k = i * 3;

        if (winds[i] > 0) {
          blowing(i, k, delta, slow, hole, eaters);
          blows = true;
          i++;
          continue;
        }

        // Relative to where the black hole was last frame.
        const rx = positions[k] - center.x + hole.velocity.x * delta;
        const rz = positions[k + 2] - center.z + hole.velocity.z * delta;
        const r = Math.sqrt(rx * rx + rz * rz); // Math.hypot is several times slower in V8

        if (tides[i] < 0 && r < tidal[owners[i]]) {
          tides[i] = time;
          tore = true;
        }
        if (tides[i] >= 0) streams = true;

        if (r < shadow) {
          if (hole.allowance > 0) {
            hole.allowance -= masses[i];
            absorbed.mass[owners[i]] += masses[i];
            absorbed.count[owners[i]]++;
            remove(i);
            continue;
          }
          blowOut(i, k, rx, rz, r, hole, shadow);
          absorbed.blown[owners[i]] += masses[i];
          blows = true;
          i++;
          continue;
        }

        // Back from the wind, it falls in slower at first, and its drift lasts longer (see settling()).
        let ease = 1;
        let drift = fade;
        if (winds[i] < 0) {
          winds[i] = Math.min(0, winds[i] + delta);
          ease = settling(winds[i]);
          drift = Math.exp(-SETTLE * ease * delta);
          blows = true;
        }

        // Kepler-like orbit (faster further in) applied as an exact rotation, so tight orbits don't
        // drift outward the way stepping a velocity would, plus a steady inflow.
        const near = shadow / r;
        const turn = ORBIT_SPEED * near * Math.sqrt(near) * swirlOf(ease) * delta;
        const cos = Math.cos(turn);
        const sin = Math.sin(turn);
        const inward = Math.max(0, r - (INFLOW * r + INFLOW_MIN * shadow) * ease * delta) / r;

        positions[k] = center.x + (rx * cos + rz * sin) * inward + velocities[k] * delta;
        positions[k + 1] = center.y + (positions[k + 1] - center.y) * flatten + velocities[k + 1] * delta;
        positions[k + 2] = center.z + (-rx * sin + rz * cos) * inward + velocities[k + 2] * delta;
        velocities[k] *= drift;
        velocities[k + 1] *= drift;
        velocities[k + 2] *= drift;
        // Relative to the black hole: from (rx, rz), where it was from where the black hole was, to where it is now.
        if (delta > 0) {
          motions[i * 2] = (positions[k] - center.x - rx) / delta;
          motions[i * 2 + 1] = (positions[k + 2] - center.z - rz) / delta;
        }
        i++;
      }

      geometry.setDrawRange(0, disk.count);
      if (disk.count > 0) {
        // The wind's clocks once more after the last of it has settled, so none is left drawn as a gust.
        const uploads = [moving];
        if (changed) uploads.push(...settled);
        if (blows || blew || changed) uploads.push(gusts);
        if (tore || changed) uploads.push(torn);
        if (streams || changed) uploads.push(heading);
        for (const attribute of uploads) {
          attribute.clearUpdateRanges();
          attribute.addUpdateRange(0, disk.count * attribute.itemSize);
          attribute.needsUpdate = true;
        }
        changed = false;
        tore = false;
        blew = blows;
      }
      return absorbed;
    },

    // Hands one black hole's disk to another, when the first is swallowed.
    transfer(from, to) {
      for (let i = 0; i < disk.count; i++) if (owners[i] === from) owners[i] = to;
      changed = true;
    },

    // Drops one black hole's disk, when its slot is about to be reused.
    release(slot) {
      for (let i = disk.count - 1; i >= 0; i--) if (owners[i] === slot) remove(i);
    },

    clear() {
      disk.count = 0;
      geometry.setDrawRange(0, 0);
    },

    // A copy of every live particle, and the clock their tides are timed by, for a checkpoint. load() puts them
    // back; the next update() uploads them.
    save() {
      const n = disk.count;
      return {
        clock: time,
        count: n,
        positions: positions.slice(0, n * 3),
        velocities: velocities.slice(0, n * 3),
        colors: colors.slice(0, n * 3),
        scales: scales.slice(0, n),
        masses: masses.slice(0, n),
        owners: owners.slice(0, n),
        winds: winds.slice(0, n),
        tides: tides.slice(0, n),
      };
    },

    // `remap[slot]` is where the black hole saved in that slot is now, or -1 if it's gone (its matter goes too).
    load(saved, remap) {
      disk.count = saved.count;
      positions.set(saved.positions);
      velocities.set(saved.velocities);
      colors.set(saved.colors);
      scales.set(saved.scales);
      masses.set(saved.masses);
      owners.set(saved.owners);
      winds.set(saved.winds);
      tides.set(saved.tides);
      time = saved.clock;
      // Backwards, so the particle remove() swaps in has already been remapped.
      for (let i = disk.count - 1; i >= 0; i--) {
        const slot = remap[owners[i]];
        if (slot < 0) remove(i);
        else owners[i] = slot;
      }
      geometry.setDrawRange(0, 0); // until update() has placed them around their black holes
      changed = true;
    },
  };

  // How much of the disk's usual inflow a particle settling back from the wind falls at, with `clock` (≤ 0) seconds
  // of settling left: EDDINGTON.fall at first, all of it once settled.
  function settling(clock) {
    return 1 - (1 - EDDINGTON.fall) * Math.min(1, -clock / EDDINGTON.settle);
  }

  // How much faster than the disk it turns, for that share of the inflow: 1 + EDDINGTON.swirl at first, 1 once settled.
  function swirlOf(ease) {
    return 1 + (EDDINGTON.swirl * (1 - ease)) / (1 - EDDINGTON.fall);
  }

  // Sets particle i's drift so it flows around `hole` from where it is, moving at (vx, vz) in world space, and its
  // wind clock to `clock` (0 for a captured star, -EDDINGTON.settle for matter coming back from the wind).
  function join(i, hole, vx, vz, clock) {
    const k = i * 3;
    const center = hole.position;
    const shadow = Math.max(hole.size, 1e-4);
    const rx = positions[k] - center.x;
    const rz = positions[k + 2] - center.z;
    const r = Math.hypot(rx, rz) || 1e-6;
    const ease = settling(clock);
    const orbit = ORBIT_SPEED * shadow * Math.sqrt(shadow / r) * swirlOf(ease); // ω·r
    const inflow = (INFLOW * r + INFLOW_MIN * shadow) * ease;
    velocities[k] = vx - (hole.velocity.x + (rz / r) * orbit - (rx / r) * inflow);
    velocities[k + 1] = 0;
    velocities[k + 2] = vz - (hole.velocity.z - (rx / r) * orbit - (rz / r) * inflow);
    winds[i] = clock;
  }

  // Flings particle i, at (rx, rz) from `hole` and inside its shadow, back out from the shadow's edge: outward at
  // about EDDINGTON.speed shadow radii per second, still turning the way the disk does, a little up or down, and
  // carried along at the black hole's velocity.
  function blowOut(i, k, rx, rz, r, hole, shadow) {
    const ux = rx / (r || 1e-6);
    const uz = rz / (r || 1e-6);
    const out = EDDINGTON.speed * shadow * (1 + EDDINGTON.spread * (2 * Math.random() - 1));
    const orbit = ORBIT_SPEED * shadow;
    positions[k] = hole.position.x + ux * shadow;
    positions[k + 2] = hole.position.z + uz * shadow;
    velocities[k] = hole.velocity.x + ux * out + uz * orbit;
    velocities[k + 1] = EDDINGTON.lift * out * (2 * Math.random() - 1);
    velocities[k + 2] = hole.velocity.z + uz * out - ux * orbit;
    winds[i] = EDDINGTON.life * (1 + EDDINGTON.spread * (2 * Math.random() - 1));
  }

  // A step of particle i's flight in the wind. Another roaming black hole that reaches it takes it; otherwise, once
  // its time is up, it falls back into its own black hole's disk.
  function blowing(i, k, delta, slow, hole, eaters) {
    positions[k] += velocities[k] * delta;
    positions[k + 1] += velocities[k + 1] * delta;
    positions[k + 2] += velocities[k + 2] * delta;
    velocities[k] *= slow;
    velocities[k + 1] *= slow;
    velocities[k + 2] *= slow;
    for (const eater of eaters) {
      if (eater === hole) continue;
      const dx = positions[k] - eater.position.x;
      const dz = positions[k + 2] - eater.position.z;
      const reach = REACH * eater.size;
      if (dx * dx + dz * dz > reach * reach) continue;
      owners[i] = eater.index;
      changed = true;
      join(i, eater, velocities[k], velocities[k + 2], -EDDINGTON.settle);
      return;
    }
    winds[i] -= delta;
    if (winds[i] <= 0) join(i, hole, velocities[k], velocities[k + 2], -EDDINGTON.settle);
  }

  function remove(i) {
    const last = --disk.count;
    if (i === last) return;
    changed = true;
    positions.copyWithin(i * 3, last * 3, last * 3 + 3);
    velocities.copyWithin(i * 3, last * 3, last * 3 + 3);
    colors.copyWithin(i * 3, last * 3, last * 3 + 3);
    scales[i] = scales[last];
    motions[i * 2] = motions[last * 2];
    motions[i * 2 + 1] = motions[last * 2 + 1];
    masses[i] = masses[last];
    owners[i] = owners[last];
    winds[i] = winds[last];
    tides[i] = tides[last];
  }

  return disk;
}
