import * as THREE from 'three';
import { CAMERA_DISTANCE, CAMERA_ELEVATION, COMPASS, MAP } from './config.js';
import './map.css';

const { smoothstep } = THREE.MathUtils;

// About how wide a name is drawn, per character and on top, and how tall, in CSS pixels, so names can be kept
// apart without measuring them.
const CHAR = 7;
const PAD = 10;
const LINE = 16;

// The map: holding the look key past a moment (MAP.hold) pulls the real camera up and out over the scene while game
// time slows, names the galaxies, structures and rivals in view, dims the places mostly eaten out, and rings the
// compass's target. Letting go glides the camera back to the angle and zoom you had before. Two quick taps of the
// look key glide it to its default angle and zoom instead: the camera reset, after you've zoomed out yourself. Only
// the camera moves: nothing here is in a checkpoint.
//
// `drawSize` is the renderer's size in CSS pixels, `eachGalaxy(visit)` visits every galaxy record, `holes` lists
// the black holes with `player` first, and `ring` is a mesh drawing ringFragmentShader, for the compass's target.
export function createMap({ camera, controls, drawSize, eachGalaxy, holes, player, ring }) {
  const root = document.createElement('div');
  root.className = 'bh-map';
  document.body.append(root);

  // The names, made once. Each keeps what it shows, so it's only written when it changes.
  const names = Array.from({ length: MAP.names }, () => {
    const element = document.createElement('span');
    element.className = 'bh-map-name';
    root.append(element);
    return { element, text: '', kind: '', shown: false };
  });

  // 'idle' (the camera is yours), 'open' (heading for the map's view) or 'back' (gliding to `home`).
  let state = 'idle';
  // Where 'back' glides to: { distance, phi }, the distance in reach radii and phi the angle down from straight up.
  // The view you had as the map opened (taken by steer()), or the default one for the camera reset. Null until then.
  let home = null;
  const DEFAULT_VIEW = { distance: CAMERA_DISTANCE, phi: Math.PI / 2 - CAMERA_ELEVATION };
  let depth = 0; // 0–1, how far the map has opened, in real time: the slow motion and the names follow it
  let opacity = ''; // the names' layer's, as last written

  // The look key: how long it's been held as the HUD sees it, in real seconds (so a touch counts once it shows the
  // labels). And for the camera reset, timed from the key's and the touch's own events (performance.now(), in ms)
  // rather than by frames, so two quick taps can't fall into one frame: when it last went down, and when the last
  // quick tap of it ended.
  let held = 0;
  let pressedAt = -Infinity;
  let tappedAt = -Infinity;

  // Letting go of the camera's glide back: any drag or zoom of your own takes over.
  const onStart = () => {
    if (state !== 'back') return;
    state = 'idle';
    home = null;
  };
  controls.addEventListener('start', onStart);

  const spherical = new THREE.Spherical();
  const view = new THREE.Vector3();
  const point = new THREE.Vector3();
  const tanHalfFov = () => Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);

  // The places and rivals that could be named this frame, ranked, and the boxes of the names placed so far.
  const candidates = [];
  const pool = [];
  const boxes = [];

  // Offers `of`, named `text`, at `position` on the plane, if it's on screen. `rank` orders the offers (highest
  // named first), `kind` is its look (a class in map.css), and `radius` its size in world units, which has to be at
  // least MAP.least pixels on screen.
  function offer(of, text, x, z, radius, kind, rank) {
    point.set(x, 0, z);
    view.copy(point).applyMatrix4(camera.matrixWorldInverse);
    if (view.z >= 0) return; // behind the camera
    point.project(camera);
    if (Math.abs(point.x) > 1 || Math.abs(point.y) > 1) return;
    const pixels = (radius * drawSize.y) / (2 * -view.z * tanHalfFov());
    if (pixels < MAP.least) return;
    const candidate = pool[candidates.length] ?? (pool[candidates.length] = {});
    Object.assign(candidate, {
      of,
      text,
      kind,
      rank: rank ?? pixels,
      x: ((point.x + 1) / 2) * drawSize.x,
      y: ((1 - point.y) / 2) * drawSize.y,
    });
    candidates.push(candidate);
  }

  // Whether a name `width` wide, centred on `x` and sitting just above `y`, would cover one already placed.
  function crowded(x, y, width) {
    for (const box of boxes) if (Math.abs(box.x - x) < (box.width + width) / 2 && Math.abs(box.y - y) < LINE) return true;
    return false;
  }

  function hideNames(from = 0) {
    for (let i = from; i < names.length; i++) {
      const name = names[i];
      if (name.shown) {
        name.shown = false;
        name.element.classList.remove('show');
      }
    }
  }

  return {
    // As the look key (Tab, or a touch on the mass readout, however brief) goes down or up, while you're alive.
    // Two taps, each and the gap between them under MAP.tap, start the glide to the default view: the camera reset.
    // A tap ends before the map could open (MAP.tap < MAP.hold), so the map has nothing to do with it.
    press(down) {
      const now = performance.now();
      if (down) {
        pressedAt = now;
        return;
      }
      if (now - pressedAt >= MAP.tap * 1000) return;
      if (pressedAt - tappedAt < MAP.tap * 1000) {
        state = 'back';
        home = DEFAULT_VIEW;
        tappedAt = -Infinity;
      } else tappedAt = now;
    },

    // Every frame, before the camera moves, with the frame's real delta: `look` is whether the look key is held as
    // the HUD sees it, and `alive` whether you are. Held past MAP.hold while you're alive, the map opens; letting go
    // starts the glide back.
    update(realDelta, { look, alive }) {
      held = look ? held + realDelta : 0;
      if (alive && held >= MAP.hold) {
        // From a glide back, the view it was heading to is still yours; from your own, steer() takes it.
        if (state === 'idle') home = null;
        state = 'open';
      } else if (state === 'open') state = 'back';
      depth = Math.min(1, Math.max(0, depth + (state === 'open' ? 1 : -1) * (realDelta / MAP.ease)));
    },

    // The time scale the map calls for: from 1 down to MAP.slow while it's open.
    get timeScale() {
      return MAP.slow ** smoothstep(depth, 0, 1);
    },

    // Whether the map is moving the camera, so a turn of it isn't yours.
    get moving() {
      return state !== 'idle';
    },

    // Whether the map is open or opening, and whether the camera reset's glide is under way: the look key's lessons
    // (hints.js) are done once you've used each.
    get open() {
      return state === 'open';
    },

    get resetting() {
      return state === 'back' && home === DEFAULT_VIEW;
    },

    // How far out the camera may be, in reach radii, while the map has it: OrbitControls would clamp it otherwise.
    get farthest() {
      return state === 'idle' ? 0 : MAP.distance;
    },

    // Moves `offset` (the camera minus its target, for a reach radius of `scale`) toward the map's view while it's
    // open, or back toward `home` once it's let go. The camera keeps its heading: only its height and distance
    // change, the distance evenly in steps of ratio, so the glide feels the same at every size.
    steer(offset, scale, realDelta) {
      if (state === 'idle') return;
      const open = state === 'open';
      spherical.setFromVector3(offset);
      home ??= { distance: spherical.radius / scale, phi: spherical.phi };
      const radius = (open ? MAP.distance : home.distance) * scale;
      const phi = open ? Math.PI / 2 - MAP.elevation : home.phi;
      const k = 1 - Math.exp(-MAP.rate * realDelta);
      const gap = Math.log(radius / Math.max(spherical.radius, 1e-9));
      // Back, and close enough to where it's heading not to see the last step: it's settled there, and the camera's
      // yours again.
      const settled = !open && Math.abs(gap) < 0.01 && Math.abs(phi - spherical.phi) < 0.005;
      spherical.radius = settled ? radius : spherical.radius * Math.exp(gap * k);
      spherical.phi = settled ? phi : spherical.phi + (phi - spherical.phi) * k;
      offset.setFromSpherical(spherical);
      if (settled) {
        state = 'idle';
        home = null;
      }
    },

    // `offset` (the camera minus its target) as a checkpoint should keep it: while the map has the camera, the view
    // it's heading back to, on the same heading, so a retry doesn't start you out over the map.
    resting(offset, scale) {
      if (state === 'idle' || !home) return offset;
      spherical.setFromVector3(offset);
      spherical.radius = home.distance * scale;
      spherical.phi = home.phi;
      return offset.setFromSpherical(spherical);
    },

    // After the camera has moved: names over what's in view, and the ring around `target`, the galaxy record the
    // compass points to (or null).
    label(target) {
      ring.visible = depth > 0 && target !== null && player.state === 'alive';
      if (ring.visible) {
        ring.position.set(target.x, 0, target.z);
        ring.scale.setScalar(target.radius);
        ring.material.uniforms.uOpacity.value = 0.55 * depth;
      }
      const next = depth.toFixed(2);
      if (next !== opacity) root.style.opacity = opacity = next;
      if (depth === 0) {
        hideNames();
        return;
      }

      // What could be named: the compass's target first, then the rivals, then places by how big they look.
      candidates.length = 0;
      eachGalaxy((galaxy) => {
        const { field } = galaxy;
        if (!field || field.fade === 0) return;
        const eaten = field.remaining / field.count < COMPASS.left;
        const kind = galaxy === target ? 'target' : eaten ? 'eaten' : 'place';
        offer(galaxy, galaxy.name, galaxy.x, galaxy.z, galaxy.radius, kind, galaxy === target ? Infinity : null);
      });
      for (const hole of holes) {
        if (hole.kind !== 'rival' || hole.state !== 'alive') continue;
        offer(hole, hole.name, hole.position.x, hole.position.z, hole.size * 40, hole.edible ? 'prey' : 'threat', 1e9);
      }
      candidates.sort((a, b) => b.rank - a.rank);

      // Placed in that order, each skipped if it would cover one placed before it.
      boxes.length = 0;
      let used = 0;
      for (const candidate of candidates) {
        if (used === names.length) break;
        const width = candidate.text.length * CHAR + PAD;
        // Kept whole on screen: a place near the edge is named a little in from it.
        const x = Math.min(Math.max(candidate.x, width / 2), drawSize.x - width / 2);
        const y = candidate.y - LINE;
        if (crowded(x, y, width)) continue;
        boxes.push({ x, y, width });
        const name = names[used++];
        if (name.text !== candidate.text) name.element.textContent = name.text = candidate.text;
        if (name.kind !== candidate.kind) {
          name.element.className = `bh-map-name ${candidate.kind}${name.shown ? ' show' : ''}`;
          name.kind = candidate.kind;
        }
        if (!name.shown) {
          name.shown = true;
          name.element.classList.add('show');
        }
        name.element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -50%)`;
      }
      hideNames(used);
    },

    // Closes the map at once and hands the camera back, for a fresh start or a retry (which moves the camera).
    reset() {
      state = 'idle';
      home = null;
      depth = 0;
      held = 0;
      pressedAt = -Infinity;
      tappedAt = -Infinity;
      ring.visible = false;
      hideNames();
    },

    dispose() {
      controls.removeEventListener('start', onStart);
      root.remove();
    },
  };
}
