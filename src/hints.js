import * as THREE from 'three';
import { BOOST, CAMERA_DISTANCE, LESSONS, REACH, RINGS, SLOW_MOTION, STORAGE, THRUST } from './config.js';
import { dangerRadius, planarDistance } from './holes.js';
import { readChoice, readFlag, reducedMotion, writeChoice, writeFlag } from './settings.js';
import './hints.css';

const { clamp, smoothstep } = THREE.MathUtils;

// The control lessons, in the order they're taught.
const ORDER = ['drift', 'boost', 'look'];
// Where in its loop a control lesson has faded out (hints.css's bh-pulse is at 0 from 80%), so one that gives up
// can stop there without a jump.
const FADED = 0.82;
// The look key's lessons, which don't follow them: each waits for the moment it helps (see LESSONS in config.js).
// Holding the key opens the map, and tapping it twice resets the camera.
const LOOK_ORDER = ['map', 'reset'];

// Progress is remembered across reloads, as checkpoints are: how many lessons are done, and each moment seen.
const LESSON_STORAGE = `${STORAGE}:lessons`;
const momentStorage = (kind) => `${STORAGE}:seen-${kind}`;
const learnedStorage = (key) => `${STORAGE}:learned-${key}`;

// What time slows down for, the first time each happens: nearing a black hole heavier than you, or a lighter one.
const MOMENTS = {
  heavier: ['Heavier than you', 'Don’t cross its ring'],
  lighter: ['Lighter than you', 'Bring it inside your reach to swallow it'],
};

const CURSOR = '<svg class="bh-cursor" viewBox="0 0 14 21" aria-hidden="true"><path d="M1 1v16l4-4 3 6.5 2.5-1-3-6.5H13z" /></svg>';
const SWING = '<svg class="bh-swing" viewBox="0 0 60 18" aria-hidden="true"><path d="M7 14Q30-2 53 14M3 8l4 6 6-2M57 8l-4 6-6-2" /></svg>';
const mouse = (button) =>
  `<svg class="bh-mouse ${button}" viewBox="0 0 24 36" aria-hidden="true"><path class="bh-button" d="${
    button === 'left' ? 'M12 1.5A10.5 10.5 0 0 0 1.5 12v2H12z' : 'M12 1.5A10.5 10.5 0 0 1 22.5 12v2H12z'
  }" /><rect x="1" y="1" width="22" height="34" rx="11" /><path d="M12 1v13M1 14h22" /></svg>`;
// The look key on a keyboard (KEYS.look), and on a touch screen a fingertip on the mass readout, which hints.css
// places from `--look-x` and `--look-y` (set by placeAtReadout()), with its caption tucked under the readout.
const TAB = '<kbd class="bh-tab">Tab</kbd>';
const atReadout = (caption, note) =>
  `<div class="bh-at"><i class="bh-finger"></i><div class="bh-caption">${caption}<small>${note}</small></div></div>`;
const dock = (glyphs, caption, note) =>
  `<div class="bh-dock">${glyphs ? `<div class="bh-glyphs">${glyphs}</div>` : ''}<div class="bh-caption">${caption}${
    note ? `<small>${note}</small>` : ''
  }</div></div>`;

// Each lesson has a mouse-and-keyboard version and a touch version; hints.css shows the one that fits. Drift and
// boost have a touch version for each touch mode (`data-mode`), and only the one for the mode in use shows.
const LESSON_HTML = {
  drift: `
    <div class="bh-desk">
      <div class="bh-aim"><i class="bh-trail"></i>${CURSOR}</div>
      ${dock('<div class="bh-keys"><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd></div>', 'drift')}
    </div>
    <div class="bh-touch" data-mode="joystick">
      <div class="bh-thumb"><i class="bh-ring"></i><i class="bh-finger"></i></div>
      ${dock('', 'drift')}
    </div>
    <div class="bh-touch" data-mode="follow">
      <div class="bh-aim"><i class="bh-trail"></i><i class="bh-finger"></i></div>
      ${dock('', 'drift', 'touch where to go')}
    </div>
    <div class="bh-touch" data-mode="tilt">
      <div class="bh-thumb"><div class="bh-phone"><i class="bh-marble"></i></div></div>
      ${dock('', 'drift', 'tilt your phone')}
    </div>`,
  boost: `
    <div class="bh-desk">${dock(`<kbd class="bh-shift">Shift</kbd><span class="bh-or">or</span>${mouse('right')}`, 'boost', 'burns mass')}</div>
    <div class="bh-touch" data-mode="joystick">
      <div class="bh-thumb"><i class="bh-ring"></i><i class="bh-finger"></i></div>
      ${dock('', 'boost', 'burns mass')}
    </div>
    <div class="bh-touch" data-mode="follow">
      <div class="bh-thumb"><i class="bh-finger"></i></div>
      ${dock('', 'boost', 'double-tap and hold · burns mass')}
    </div>
    <div class="bh-touch" data-mode="tilt">
      <div class="bh-thumb"><i class="bh-finger"></i></div>
      ${dock('', 'boost', 'hold a finger down · burns mass')}
    </div>`,
  look: `
    <div class="bh-desk">${dock(`<div class="bh-look">${SWING}<div class="bh-sway">${mouse('left')}</div></div>`, 'look around')}</div>
    <div class="bh-touch">
      <div class="bh-pair"><i class="bh-finger"></i><i class="bh-finger"></i></div>
      ${dock('', 'look around')}
    </div>`,
  map: `
    <div class="bh-desk">${dock(TAB, 'map', 'hold')}</div>
    <div class="bh-touch">${atReadout('map', 'hold here')}</div>`,
  reset: `
    <div class="bh-desk">${dock(TAB, 'reset view', 'tap twice')}</div>
    <div class="bh-touch">${atReadout('reset view', 'tap twice')}</div>`,
};

// Teaches the game as you play, with no intro. Each control is a looping gesture that fades in and out until
// you've used it, or for a few loops if you don't (the look key's when it first helps: see LOOK_ORDER), and the first time you near a heavier or a lighter black hole, time all but stops while a
// label explains it. It keeps its own DOM and progress, which survives a restart and a reload (in localStorage).
//
// update() returns the time scale for the next frame, and `focus` names the black hole being explained, so
// the game can light it up.
//
// `lookElement` is the mass readout, the look key on a touch screen, where its lessons are drawn.
export function createHints({ controls, lookElement }) {
  const root = document.createElement('div');
  root.className = 'bh-hints';
  root.style.setProperty('--period', `${LESSONS.period}s`);
  root.innerHTML = `
    ${ORDER.map((key) => `<div class="bh-lesson" data-lesson="${key}">${LESSON_HTML[key]}</div>`).join('')}
    ${LOOK_ORDER.map((key) => `<div class="bh-lesson${key === 'reset' ? ' quiet' : ''}" data-lesson="${key}">${LESSON_HTML[key]}</div>`).join('')}
    <div class="bh-callout"><b></b><span></span></div>
    <div class="bh-tag">your reach</div>`;
  // Under the HUD, so the bars don't hide your mass.
  const letterbox = document.createElement('div');
  letterbox.className = 'bh-letterbox';
  document.body.append(letterbox, root);

  const callout = root.querySelector('.bh-callout');
  const tag = root.querySelector('.bh-tag');

  // A finished lesson's flare has played out: drop the class, which stops its gestures looping unseen.
  root.addEventListener('animationend', (event) => {
    if (event.animationName === 'bh-done') event.target.classList.remove('done');
  });

  // How much of each control you've used, whether or not its lesson has come up yet.
  const used = { drift: 0, boost: 0, look: 0 };
  const lessons = ORDER.map((key) => ({ key, element: root.querySelector(`[data-lesson="${key}"]`) }));
  // The lesson being taught: the ones before it are done.
  let current = Number(readChoice(LESSON_STORAGE, ORDER.map((_, i) => String(i)).concat(String(ORDER.length)), '0'));
  let waited = 0; // seconds since the one before it was done
  let shown = 0; // seconds of play it has been showing for, to give up after LESSONS.loops of them
  let pulsedAt = 0; // when it last started pulsing (performance.now()), to find where it is in its loop
  // The look key's lessons: whether each is learned, and for how many seconds its moment has lasted.
  const looks = LOOK_ORDER.map((key) => ({
    key,
    element: root.querySelector(`[data-lesson="${key}"]`),
    learned: readFlag(learnedStorage(key)),
    ready: 0,
  }));
  const [mapLesson, resetLesson] = looks;
  let azimuth = null; // the camera's angles last frame, to measure how far you've turned it
  let polar = 0;

  const seen = new Set(Object.keys(MOMENTS).filter((kind) => readFlag(momentStorage(kind)))); // the moments already explained
  let moment = null; // { kind, hole, age } while time is slowed
  const focus = { kind: '', hole: null, radius: 0, glow: 0 };
  let clock = 0;

  const forward = new THREE.Vector3();
  const view = new THREE.Vector3();
  const point = new THREE.Vector3();

  // Radians the camera has turned since last frame. Only you turn it, but for the map: the game's follow moves it but
  // keeps its angles.
  function turned() {
    const a = controls.getAzimuthalAngle();
    const p = controls.getPolarAngle();
    const last = azimuth;
    const turn = last === null ? 0 : Math.abs(Math.atan2(Math.sin(a - last), Math.cos(a - last))) + Math.abs(p - polar);
    azimuth = a;
    polar = p;
    return turn;
  }

  function practise(delta, player) {
    used.drift += (player.thrust.length() / (THRUST * player.shadow * (player.boosting ? BOOST : 1))) * delta;
    if (player.boosting) used.boost += delta;
  }

  // A lesson you've just done: if it was showing, it flares and fades from wherever its pulse was.
  function retire(element) {
    if (!element.classList.contains('active')) return;
    element.style.setProperty('--from', getComputedStyle(element).opacity);
    element.classList.replace('active', 'done');
  }

  function next() {
    current++;
    writeChoice(LESSON_STORAGE, String(current));
    waited = 0;
    shown = 0;
  }

  // Shows the current lesson while `free`, and moves on once you've done enough of it, or once it has looped
  // LESSONS.loops times without you doing it: it stops as a loop fades out, with no flare, since you didn't do it.
  // The pulse runs on in CSS while the game is paused, so where it is comes from the clock, not from `delta`.
  function teach(delta, free) {
    const lesson = lessons[current];
    if (!lesson) return;
    const { element } = lesson;

    if (used[lesson.key] >= LESSONS[lesson.key]) {
      retire(element);
      next();
      return;
    }
    waited += delta;
    const show = free && waited >= LESSONS.wait;
    if (show && !element.classList.contains('active')) pulsedAt = performance.now();
    element.classList.toggle('active', show);
    if (!show) return;
    shown += delta;
    const loop = ((performance.now() - pulsedAt) / 1000 / LESSONS.period) % 1;
    if (shown >= LESSONS.loops * LESSONS.period && loop >= FADED) {
      element.classList.remove('active');
      next();
    }
  }

  // Where the touch versions of the look key's lessons are drawn: a fingertip on the mass, right of the middle of
  // the readout's first line (it's right-aligned). Read as one shows, and as the window changes size.
  function placeAtReadout() {
    if (!lookElement) return;
    const box = lookElement.getBoundingClientRect();
    if (box.width === 0) return;
    root.style.setProperty('--look-x', `${(box.right - 44).toFixed(1)}px`);
    root.style.setProperty('--look-y', `${(box.top + Math.min(26, box.height / 2)).toFixed(1)}px`);
  }
  window.addEventListener('resize', placeAtReadout);

  function learn(lesson) {
    if (lesson.learned) return;
    lesson.learned = true;
    writeFlag(learnedStorage(lesson.key), true);
    retire(lesson.element);
  }

  // The look key's lessons. Each is learned once you've done what it shows, whether or not it ever came up, and
  // shows once its moment has lasted LESSONS.wait seconds while you're `free` and no control lesson is showing,
  // which takes the screen first. The map's moment is the compass turning up because you're starving; the reset's,
  // once you've opened the map, is the camera zoomed well out while the map isn't moving it.
  function cue(delta, free, { starving, zoom, map }) {
    if (map.open) learn(mapLesson);
    if (map.resetting) learn(resetLesson);
    const busy = lessons[current]?.element.classList.contains('active') ?? false;
    const due = {
      map: starving,
      reset: mapLesson.learned && !map.moving && zoom > LESSONS.zoom * CAMERA_DISTANCE,
    };
    let shown = false; // one at a time
    for (const lesson of looks) {
      if (lesson.learned) continue;
      lesson.ready = due[lesson.key] ? lesson.ready + delta : 0;
      const show = free && !busy && !shown && lesson.ready >= LESSONS.wait;
      const { classList } = lesson.element;
      if (show && !classList.contains('active')) {
        placeAtReadout();
        classList.remove('done');
      }
      classList.toggle('active', show);
      shown ||= show;
    }
  }

  function onScreen(position, camera) {
    if (view.copy(position).applyMatrix4(camera.matrixWorldInverse).z > 0) return false;
    point.copy(position).project(camera);
    return Math.abs(point.x) < 0.9 && Math.abs(point.y) < 0.9;
  }

  // Starts a moment for the first black hole that calls for one.
  function watch(player, holes, camera) {
    for (const hole of holes) {
      if (hole === player || hole.state !== 'alive') continue;
      const kind = hole.edible ? 'lighter' : 'heavier';
      if (seen.has(kind)) continue;

      const distance = planarDistance(hole.position, player.position);
      if (kind === 'heavier') {
        const radius = dangerRadius(hole, player);
        const dx = hole.position.x - player.position.x;
        const dz = hole.position.z - player.position.z;
        const closing = dx * (player.velocity.x - hole.velocity.x) + dz * (player.velocity.z - hole.velocity.z) > 0;
        const near = distance < radius * SLOW_MOTION.heavier * 0.5;
        if (!near && !(closing && distance < radius * SLOW_MOTION.heavier && onScreen(hole.position, camera))) continue;
      } else if (distance > REACH * player.size * SLOW_MOTION.lighter || !onScreen(hole.position, camera)) continue;

      seen.add(kind);
      writeFlag(momentStorage(kind), true);
      moment = { kind, hole, age: 0 };
      const [title, line] = MOMENTS[kind];
      callout.querySelector('b').textContent = title;
      callout.querySelector('span').textContent = line;
      callout.classList.toggle('prey', kind === 'lighter');
      callout.classList.add('show');
      tag.classList.toggle('show', kind === 'lighter');
      letterbox.classList.add('on');
      return;
    }
  }

  function endMoment() {
    moment = null;
    callout.classList.remove('show');
    tag.classList.remove('show');
    letterbox.classList.remove('on');
  }

  // Pins `element` to the ground `radius` from `center`, away from the camera (`side` 1, up the screen) or
  // toward it (-1), and keeps it on screen.
  function pin(element, center, radius, side, camera) {
    point.copy(center).addScaledVector(forward, side * radius);
    const behind = view.copy(point).applyMatrix4(camera.matrixWorldInverse).z > 0;
    point.project(camera);
    if (behind) point.set(-point.x, -1, 0); // somewhere behind you: along the bottom edge, on its side
    const width = window.innerWidth;
    const height = window.innerHeight;
    const x = clamp(((point.x + 1) / 2) * width, 110, width - 110);
    const y = clamp(((1 - point.y) / 2) * height, 80, height - 30);
    element.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }

  // Advances the current moment and returns the time scale it calls for.
  function play(delta, player, camera) {
    const { ease, hold, recover, scale } = SLOW_MOTION;
    const { kind, hole } = moment;
    if (player.state !== 'alive') {
      endMoment();
      return 1;
    }
    if (hole.state === 'gone') moment.age = Math.max(moment.age, ease + hold); // nothing left to point at
    const age = (moment.age += delta);
    if (age >= ease + hold + recover) {
      endMoment();
      return 1;
    }
    if (age >= ease + hold) {
      callout.classList.remove('show');
      tag.classList.remove('show');
      letterbox.classList.remove('on');
    }

    // 0 at full speed, 1 at the slowest.
    const depth = age < ease ? smoothstep(age, 0, ease) : 1 - smoothstep(age, ease + hold, ease + hold + recover);
    focus.kind = kind;
    focus.hole = hole;
    focus.radius = kind === 'heavier' ? dangerRadius(hole, player) : RINGS.prey * hole.size;
    focus.glow = depth * (reducedMotion() ? 0.9 : 0.75 + 0.25 * Math.sin(clock * 6)); // steady, if asked for less motion

    camera.getWorldDirection(forward).setY(0).normalize();
    pin(callout, hole.position, focus.radius, 1, camera);
    if (kind === 'lighter') pin(tag, player.position, REACH * player.size, -1, camera);
    return scale ** depth;
  }

  return {
    // The black hole a moment is explaining, if any: { kind, hole, radius, glow }, `glow` 0–1 and pulsing.
    get focus() {
      return moment ? focus : null;
    },

    // Every frame, after the camera has moved, with the frame's real (unscaled) delta. `holes[i].edible` must be
    // up to date, `touch` is the touch mode in use, and `map` the map (map.js): its `moving` says whether the game
    // turned the camera this frame, which doesn't count as you looking around, and `open` and `resetting` whether
    // you're using the look key. `starving` is whether the compass is showing because you're starving, and `zoom`
    // the camera's distance from you in reach radii. Returns the time scale for the next frame.
    update(delta, { camera, player, holes, touch, map, starving = false, zoom = CAMERA_DISTANCE }) {
      if (root.dataset.touch !== touch) root.dataset.touch = touch;
      clock += delta;
      const alive = player.state === 'alive';
      const turn = turned();
      if (!map.moving) used.look += turn;
      if (alive) practise(delta, player);
      if (alive && !moment) watch(player, holes, camera);
      teach(delta, alive && !moment);
      cue(delta, alive && !moment, { starving, zoom, map });
      return moment ? play(delta, player, camera) : 1;
    },

    // Which of the look key's lessons are learned, for the console (window.blackHole.debug).
    get learned() {
      return Object.fromEntries(looks.map(({ key, learned }) => [key, learned]));
    },

    // A restart ends any moment, but what you've learned stays learned.
    reset() {
      endMoment();
      azimuth = null; // the camera jumps back to its starting angle
    },

    dispose() {
      window.removeEventListener('resize', placeAtReadout);
      root.remove();
      letterbox.remove();
    },
  };
}
