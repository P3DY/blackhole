import * as THREE from 'three';
import { CAPTURES_PER_FRAME, DISK_CAPACITY, MAX_WARPS, REACH, SHADOW_SIZE, starWorth } from './config.js';
import { queryGrid } from './grid.js';
import { warpToward } from './holes.js';

// Moves stars from the star fields into the accretion disks of the black holes that reach them. `fields` is the
// game's list of every star field, which the streamer adds to and takes from, and `disk` the disk pool. The
// roaming black holes that warp and capture stars this frame are `warpers`, at most MAX_WARPS of them, which the
// field shader's uWarps are written from too.
export function createCapture({ fields, disk }) {
  const spot = new THREE.Vector3();
  const warpers = []; // roaming black holes, in the order their warps are applied

  // The vertex shader's gravity warps, for one point (mutated in place).
  function warpAll(point) {
    for (const hole of warpers) warpToward(point, hole.position, REACH * hole.size);
  }

  // Moves a star from its field into `hole`'s accretion disk, starting from where the warps drew it. It's worth
  // what it is to `hole` (starWorth()), so stars from galaxies far above it give no more than ones its size.
  function capture(field, i, cos, sin, hole) {
    const k = i * 3;
    const lx = field.positions[k];
    const lz = field.positions[k + 2];
    spot.set(field.x + cos * lx + sin * lz, field.positions[k + 1], field.z - sin * lx + cos * lz);

    // The field's rotation carries the star along: v = ω × r.
    const vx = field.spinRate * (spot.z - field.z);
    const vz = -field.spinRate * (spot.x - field.x);
    warpAll(spot);

    // Stars from far bigger galaxies are drawn huge; keep them in proportion to this disk.
    const scale = Math.min(field.scales[i], (3 * hole.shadow) / SHADOW_SIZE);
    disk.add(spot, vx, vz, hole, field.colors, k, scale, starWorth(field.masses[i], field.share, hole.mass));

    field.alive[i] = 0;
    field.remaining--;
    field.dirtyMin = Math.min(field.dirtyMin, i);
    field.dirtyMax = Math.max(field.dirtyMax, i);
  }

  return {
    warpers,

    // Takes the live ones of `roamers` (you first, then the rivals) as this frame's warpers, and moves the stars
    // within their reach into their disks, nearest first, up to CAPTURES_PER_FRAME and the disk pool's room.
    update(roamers) {
      warpers.length = 0;
      for (const hole of roamers) if (hole.state === 'alive' && warpers.length < MAX_WARPS) warpers.push(hole);

      let budget = Math.min(CAPTURES_PER_FRAME, DISK_CAPACITY - disk.count);
      for (const hole of warpers) {
        const reach = REACH * hole.size;
        for (const field of fields) {
          if (budget <= 0) break;
          if (field.remaining === 0 || field.fade === 0) continue;

          const dx = hole.position.x - field.x;
          const dz = hole.position.z - field.z;
          if (dx * dx + dz * dz > (field.grid.radius + reach) ** 2) continue;

          // Into the field's local space, undoing its rotation (rotation.y = angle).
          const cos = Math.cos(field.angle);
          const sin = Math.sin(field.angle);
          queryGrid(field, dx * cos - dz * sin, dx * sin + dz * cos, reach, (i) => {
            capture(field, i, cos, sin, hole);
            return --budget > 0;
          });
        }
      }

      // Upload only the stretch of the alive flags that changed.
      for (const field of fields) {
        if (field.dirtyMax < 0) continue;
        field.aliveAttribute.addUpdateRange(field.dirtyMin, field.dirtyMax - field.dirtyMin + 1);
        field.aliveAttribute.needsUpdate = true;
        field.points.visible = field.remaining > 0 && field.fade > 0;
        field.dirtyMin = Infinity;
        field.dirtyMax = -1;
      }
    },
  };
}
