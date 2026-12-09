import * as THREE from 'three';
import {
  FEED_TIME,
  FLEE_RANGE,
  HUNT_GIVE_UP,
  HUNT_PREY,
  HUNT_RANGE,
  HUNT_REST,
  HUNT_TIME,
  REACH,
  RIVAL_PACE,
  THRUST,
  arrivalMass,
} from './config.js';
import { dangerRadius, planarDistance } from './holes.js';

const { clamp } = THREE.MathUtils;

// The rivals' minds: each live rival feeds on a galaxy, travels to the next, hunts you or flees from you (see
// "Rivals" in docs/gameplay.md), and steers by setting its thrust. `player` is you, `holes` every black hole with a
// slot (game.js keeps the list), and `eachGalaxy(visit)` calls `visit` with every galaxy record a rival could feed
// on: the opening's, then the streamer's. A rival's state is its `ai`, { mode, galaxy, timer, rest }, which a
// checkpoint keeps, so nothing here outlives a retry.
export function createRivals({ player, holes, eachGalaxy }) {
  const aim = new THREE.Vector3();

  // A new rival's mind, feeding on `galaxy`. Its timer is staggered, so they don't all move on at once.
  const mind = (galaxy) => ({ mode: 'feed', galaxy, timer: -20 * Math.random(), rest: 0 });

  // The galaxy a rival should feed on next: plenty of stars left, about its size, not too far away. Any galaxy
  // record will do: the opening's, or a cell's whose stars have arrived. With none that suits, it stays where it
  // is, if that's still there.
  function pickGalaxy(rival) {
    const current = rival.ai.galaxy?.dropped ? null : rival.ai.galaxy;
    let best = current;
    let bestScore = 0;
    eachGalaxy((galaxy) => {
      const { field } = galaxy;
      if (!field || field.fade === 0) return;
      const left = field.remaining / field.count;
      const fit = arrivalMass(galaxy.radius) / rival.mass;
      if (left < 0.25 || fit < 0.25 || fit > 4) return;
      const distance = Math.hypot(galaxy.x - rival.position.x, galaxy.z - rival.position.z);
      const stay = galaxy === current ? 0.3 : 1; // prefer somewhere new
      const score = ((left * galaxy.radius) / (distance + galaxy.radius)) * stay * (0.7 + Math.random() * 0.6);
      if (score > bestScore) {
        bestScore = score;
        best = galaxy;
      }
    });
    return best;
  }

  function setMode(rival, mode) {
    rival.ai.mode = mode;
    rival.ai.timer = 0;
    if (mode === 'travel') rival.ai.galaxy = pickGalaxy(rival);
  }

  // Picks what a rival is doing (feed, travel, hunt you or flee from you) and sets its thrust.
  function think(rival, delta) {
    const { ai } = rival;
    ai.timer += delta;
    ai.rest = Math.max(0, ai.rest - delta);
    const reach = REACH * rival.size;
    const toPlayer = planarDistance(rival.position, player.position);
    const playerAlive = player.state === 'alive';

    // Its galaxy was left behind and dropped: it picks another, but keeps hunting or fleeing if it was.
    if (ai.galaxy?.dropped) ai.galaxy = pickGalaxy(rival);

    if (playerAlive && player.mass > rival.mass && toPlayer < REACH * player.size * FLEE_RANGE) {
      if (ai.mode !== 'flee') setMode(rival, 'flee');
    } else if (ai.mode === 'flee') {
      setMode(rival, 'travel');
    } else if (ai.mode === 'hunt') {
      const lost = toPlayer > reach * HUNT_GIVE_UP || ai.timer > HUNT_TIME;
      if (!playerAlive || player.mass > rival.mass * 0.95 || lost) {
        ai.rest = HUNT_REST;
        setMode(rival, 'travel');
      }
    } else if (
      playerAlive &&
      ai.rest === 0 &&
      player.mass < rival.mass * 0.9 &&
      player.mass > rival.mass * HUNT_PREY &&
      toPlayer < reach * HUNT_RANGE
    ) {
      setMode(rival, 'hunt');
    }

    const { galaxy } = ai;
    if (ai.mode === 'hunt') {
      aim.copy(player.position).addScaledVector(player.velocity, 0.4).sub(rival.position); // lead the target
    } else if (ai.mode === 'flee') {
      aim.subVectors(rival.position, player.position).normalize();
      const weave = 0.5 * Math.sin(ai.timer * 1.3); // so it isn't a straight line to run down
      aim.set(aim.x - aim.z * weave, 0, aim.z + aim.x * weave);
    } else if (!galaxy) {
      aim.subVectors(player.position, rival.position); // nowhere to feed: head for where things are happening
    } else {
      const gx = rival.position.x - galaxy.x;
      const gz = rival.position.z - galaxy.z;
      const fromCenter = Math.hypot(gx, gz) || 1e-6;
      if (ai.mode === 'travel') {
        aim.set(-gx, 0, -gz);
        if (fromCenter < galaxy.radius * 0.8) setMode(rival, 'feed');
      } else {
        // Feed: circle the galaxy, tightening the orbit, but never close to a heavier core.
        const { core, field } = galaxy;
        const coreDanger = core && core.state === 'alive' && core.mass > rival.mass ? dangerRadius(core, rival, RIVAL_PACE.feed) : 0;
        const floor = Math.max(galaxy.radius * 0.12, coreDanger * 3);
        const want = Math.max(floor, galaxy.radius * (0.75 - Math.max(ai.timer, 0) * 0.015));
        const radial = clamp((want - fromCenter) / want, -1.5, 1.5) * 2;
        aim.set((gz + gx * radial) / fromCenter, 0, (-gx + gz * radial) / fromCenter);
        if (ai.timer > FEED_TIME || (field && field.remaining < field.count * 0.2)) setMode(rival, 'travel');
      }
    }
    aim.y = 0;
    aim.normalize();

    // Steer clear of anything heavier: a push that grows as it gets closer.
    const pace = RIVAL_PACE[ai.mode];
    for (const other of holes) {
      if (other === rival || other.state !== 'alive' || other.mass <= rival.mass) continue;
      const keepOut = 2 * dangerRadius(other, rival, pace);
      const dx = rival.position.x - other.position.x;
      const dz = rival.position.z - other.position.z;
      const distance = Math.hypot(dx, dz) || 1e-6;
      const push = 3 * clamp((2 * keepOut - distance) / keepOut, 0, 2);
      aim.x += (dx / distance) * push;
      aim.z += (dz / distance) * push;
    }

    rival.thrust.copy(aim).normalize().multiplyScalar(THRUST * rival.size * pace);
  }

  return {
    mind,
    think,
    // Whether any live rival is hunting you, which holds a checkpoint back.
    hunting: () => holes.some((hole) => hole.kind === 'rival' && hole.state === 'alive' && hole.ai.mode === 'hunt'),
  };
}
