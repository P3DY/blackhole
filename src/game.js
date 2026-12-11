import * as THREE from 'three';
import {
  BANDS,
  BOOST,
  BOOST_COST,
  CAMERA_DISTANCE,
  CAMERA_ELEVATION,
  CAMERA_FARTHEST,
  CHECKPOINT,
  CORE_NAMES,
  COSMOS,
  DRAG,
  DRAIN,
  EDDINGTON,
  FULL_FEED,
  KEYS,
  MAX_HOLES,
  MAX_WARPS,
  MERGER,
  PLAYTEST,
  PULL,
  REACH,
  RINGS,
  RIVAL_APPETITE,
  RETRY_HOLD,
  SHADOW_SIZE,
  SIDE_CHANGE,
  SPIN,
  STAR_SIZE,
  START_MASS,
  STREAM,
  THRUST,
  TIDE,
  TIER_GROWTH,
  TINTS,
  UNIVERSE_MASS,
  UNIVERSE_SEED,
  arrivalMass,
  heardFrom,
  kickSpeed,
  massTier,
  mergerStrength,
  radiusOf,
  shadowOf,
  spinWorth,
  tidalRadius,
} from './config.js';
import { diskFragmentShader, diskVertexShader, fieldVertexShader, jetVertexShader, ringFragmentShader, ringVertexShader, starFragmentShader } from './shaders.js';
import { buildOpening, fieldsOf } from './fields.js';
import { bandOf, cellAt } from './cosmos.js';
import { createStreamer, pack, unpack } from './stream.js';
import { coastingDistance, createHole, dangerRadius, mergedSpin, planarDistance, sideOf, spendSpin, spinUp, spiralIn } from './holes.js';
import { createDisk } from './disk.js';
import { createJets } from './jets.js';
import { createCapture } from './capture.js';
import { createRivals } from './rivals.js';
import { createCompass } from './compass.js';
import { createMap } from './map.js';
import { createPost } from './post.js';
import { createHud } from './hud.js';
import { createHints } from './hints.js';
import { createPointer } from './pointer.js';
import { createAudio } from './audio.js';
import { createSettings, reducedMotion, touchScreen } from './settings.js';
import { createInstall } from './install.js';
import { createHaptics } from './haptics.js';
import { createWakeLock } from './wake.js';
import { createGraphics } from './graphics.js';
import { createSaves, fits, summarize } from './save.js';
import { createProfiler } from './profile.js';
import { TAU, createStarfield, disposeObject } from './utils.js';

const { clamp, damp, smoothstep } = THREE.MathUtils;

const HANDLED_KEYS = new Set(Object.values(KEYS).flat());

// Builds the whole game into a new scene and takes over the camera and controls it's given. `opening` is the
// opening's { plan, parts } from loadOpening() (opening.js); without it, the opening is built here, which takes
// a couple of seconds on a phone.
// Call update() then render() every frame, and dispose() to tear it all down.
export function createGame({ renderer, camera, controls, opening: prebuilt }) {
  controls.enablePan = false; // the camera stays on the black hole
  controls.minPolarAngle = 0.15; // straight down would leave no "forward" to steer by
  controls.maxPolarAngle = Math.PI * 0.47;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x020207);

  // Distant stars ride along with the camera, so they read as infinitely far away.
  const backdrop = createStarfield(3000, 400);
  backdrop.material.depthWrite = false;
  scene.add(backdrop);

  // The opening, as loadOpening() (opening.js) made it off the main thread, or built here if it wasn't given.
  const { plan, parts: openingParts } = prebuilt ?? buildOpening();
  // The drawing buffer's size in CSS pixels, and its pixel ratio. Both are read from the renderer every frame, so
  // the host can resize it however it likes (see fitToRenderer()).
  const drawSize = renderer.getSize(new THREE.Vector2());
  let pixelRatio = renderer.getPixelRatio();

  const particleMaterial = (vertexShader, uniforms, fragmentShader = starFragmentShader) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader,
      uniforms: { uSize: { value: STAR_SIZE * pixelRatio }, ...uniforms },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

  // Every star field shares one shader and these uniforms, but has a material of its own, so each can fade out
  // as you outgrow it.
  const fieldUniforms = {
    uSize: { value: STAR_SIZE * pixelRatio },
    uTime: { value: 0 },
    uWarps: { value: Array.from({ length: MAX_WARPS }, () => new THREE.Vector4()) },
    uWarpCount: { value: 0 },
    uDensity: { value: 1 }, // the share of stars drawn (the Video tab's preset)
  };
  const fieldMaterial = () =>
    new THREE.ShaderMaterial({
      vertexShader: fieldVertexShader,
      fragmentShader: starFragmentShader,
      uniforms: { ...fieldUniforms, uFade: { value: 1 } },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

  // The opening's fields are here for good. Past it, the streamer adds fields to `fields` and takes them out again.
  const openingFields = fieldsOf(openingParts, fieldMaterial);
  const fields = [...openingFields];
  for (const field of fields) scene.add(field.points);

  // Streams of stars torn apart by the tide are drawn across the screen, so the disk needs to know its size in pixels.
  const streams = () => ({ uScreen: { value: drawSize.clone().multiplyScalar(pixelRatio) }, uMost: { value: TIDE.most * pixelRatio } });
  const disk = createDisk(particleMaterial(diskVertexShader, streams(), diskFragmentShader));
  scene.add(disk.points);

  const jets = createJets(particleMaterial(jetVertexShader));
  scene.add(jets.points);

  // Stars within a roaming black hole's reach go into its disk.
  const capture = createCapture({ fields, disk });

  // --- Black holes --------------------------------------------------------------
  //
  // You, the rivals and the galaxy cores all follow the same rules: everything pulls on whatever roams,
  // anything that crosses a heavier black hole's shadow is swallowed, and a roaming black hole captures
  // lighter ones within its reach. Cores stay put, and only you can take one.
  //
  // Each black hole has a slot, by which its accretion disk's particles know it. Slots are freed as rivals are
  // swallowed or let go and as cells of the universe are dropped, and new black holes take them.

  // Every black hole shows which side of you it's on. Its photon ring is tinted, and near you it gets a ring:
  // solid at how close you can get to it if it outweighs you, dashed around it if you outweigh it. Both run from
  // red through violet near a tie to blue, by how its mass compares with yours (sideOf()).
  // While a hint explains a lighter one, another ring shows your reach.
  const ringGeometry = new THREE.PlaneGeometry(2.6, 2.6).rotateX(-Math.PI / 2); // ringFragmentShader draws the ring
  const ringMaterial = (color) =>
    new THREE.ShaderMaterial({
      vertexShader: ringVertexShader,
      fragmentShader: ringFragmentShader,
      uniforms: {
        uColor: { value: new THREE.Color(color) },
        uOpacity: { value: 0 },
        uWidth: { value: RINGS.width * pixelRatio },
        uDashes: { value: 0 },
      },
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });
  const RING_COLORS = [RINGS.lighter, RINGS.tie, RINGS.heavier].map((color) => new THREE.Color(color));
  const reachRing = new THREE.Mesh(ringGeometry, ringMaterial('#cfe0ff'));
  reachRing.visible = false;
  scene.add(reachRing);
  // On the map, a dashed ring in the compass's warm white around the galaxy it points to.
  const targetRing = new THREE.Mesh(ringGeometry, ringMaterial('#f2dcb8'));
  targetRing.material.uniforms.uDashes.value = 2 * RINGS.dashes;
  targetRing.visible = false;
  scene.add(targetRing);

  const slots = new Array(MAX_HOLES).fill(null);
  const holes = []; // every black hole with a slot: you first, so you win ties over stars
  const roamers = []; // you, then the rivals
  const rings = []; // by slot, made as they're first needed

  // Gives a black hole the first free slot, and that slot's ring. False if there's none free (MAX_HOLES).
  function addHole(hole) {
    const slot = slots.indexOf(null);
    if (slot < 0) return false;
    hole.index = slot;
    slots[slot] = hole;
    holes.push(hole);
    if (hole.kind !== 'core') roamers.push(hole);
    if (hole !== player) {
      if (!rings[slot]) {
        rings[slot] = new THREE.Mesh(ringGeometry, ringMaterial(RINGS.heavier));
        rings[slot].visible = false;
        scene.add(rings[slot]);
      }
      hole.ring = rings[slot];
    }
    return true;
  }

  // Frees a black hole's slot, and drops its disk. Anything still holding on to it sees it gone, and anything
  // still falling into it is let go, to carry on as it was (its size comes back the next frame).
  function removeHole(hole) {
    for (const other of holes) if (other.eater === hole && other.state === 'falling') Object.assign(other, { state: 'alive', eater: null });
    disk.release(hole.index);
    slots[hole.index] = null;
    holes.splice(holes.indexOf(hole), 1);
    if (hole.kind !== 'core') roamers.splice(roamers.indexOf(hole), 1);
    if (hole.ring) hole.ring.visible = false;
    hole.state = 'gone';
    hole.size = 0;
  }

  const player = createHole('player', 'You', START_MASS, { key: 'player' });
  addHole(player);

  // The opening's galaxies, which rivals can feed on. Their cores stay for good. Past the opening, the streamer's
  // records of the cells around you play the same part, with the same { key, name, x, z, radius, field, core }.
  const opening = plan.galaxies.map((galaxy, i) => {
    const proper = CORE_NAMES[galaxy.name];
    const core = createHole('core', proper ?? `${galaxy.name} core`, galaxy.coreMass, { key: `core:opening:${i}`, article: !proper });
    addHole(core);
    return { key: `opening:${i}`, name: galaxy.name, x: galaxy.x, z: galaxy.z, radius: galaxy.radius, field: openingFields[i], core };
  });
  const openingByKey = new Map(opening.map((galaxy) => [galaxy.key, galaxy]));

  // Calls `visit` with every galaxy record: the opening's, then those of the cells the streamer has.
  function eachGalaxy(visit) {
    for (const galaxy of opening) visit(galaxy);
    for (const galaxy of streamer.records.values()) visit(galaxy);
  }

  // The rivals' minds (rivals.js), and where the compass points you (compass.js).
  const rivals = createRivals({ player, holes, eachGalaxy });
  const compass = createCompass({ player, eachGalaxy });

  // A rival `name` weighing `mass` at (x, z), feeding on `galaxy`. Null if there's no slot for it.
  function spawnRival(name, mass, x, z, galaxy, key) {
    const rival = createHole('rival', name, mass, { key });
    if (!addHole(rival)) return null;
    rival.position.set(x, 0, z);
    rival.ai = rivals.mind(galaxy);
    rival.edible = rival.mass < player.mass;
    rival.tint.copy(tintOf(rival));
    return rival;
  }

  // The endless universe past the opening. Each cell near you brings its core, unless you've swallowed it, and the
  // first time it's built, its rival, if there's room for one more.
  const streamer = createStreamer({
    scene,
    fields,
    material: fieldMaterial,
    onBuild(record, delta) {
      const { cell } = record;
      if (!delta.core?.gone) {
        const core = createHole('core', cell.coreName, cell.coreMass, { key: `core:${cell.key}`, article: cell.article });
        if (delta.core) {
          const { mass, spin = core.spin } = delta.core;
          Object.assign(core, { mass, spin, shadow: shadowOf(mass), size: shadowOf(mass) });
        }
        if (addHole(core)) {
          core.position.set(cell.x, 0, cell.z);
          core.edible = core.mass < player.mass;
          core.tint.copy(tintOf(core));
          record.core = core;
        }
      }
      if (cell.rival && !delta.rival && roamers.length < MAX_WARPS) {
        const angle = Math.random() * TAU;
        const x = cell.x + Math.cos(angle) * cell.radius * 0.65;
        const z = cell.z + Math.sin(angle) * cell.radius * 0.65;
        const mass = cell.rival.share * arrivalMass(cell.radius);
        if (spawnRival(cell.rival.name, mass, x, z, record, `rival:${cell.key}`)) delta.rival = true;
      }
    },
    onFold(record, delta) {
      if (record.core) delta.core = { gone: record.core.state === 'gone', mass: record.core.mass, spin: record.core.spin };
    },
    onDrop(record) {
      if (record.core && slots[record.core.index] === record.core) removeHole(record.core);
      record.core = null;
    },
  });

  // A galaxy record by key: the opening's, or a cell's while the streamer has it.
  const galaxyByKey = (key) => openingByKey.get(key) ?? streamer.records.get(key) ?? null;

  const stats = { time: 0, stars: 0, cores: 0, rivals: 0, peakMass: START_MASS, band: -1 };
  let won = false;
  // Each core or rival you swallow saves a checkpoint, once it's safe, and retry() goes back to the last one.
  let checkpoint = null;
  let pending = null; // what you swallowed, while its checkpoint waits for a safe moment
  let safe = false; // whether it was safe to save a checkpoint in the last frame
  let leavable = false; // whether it was safe enough to store where you are on leaving (see leave())
  let leftUnseen = false; // whether leave() stored where you are while the page was hidden, and you haven't been told
  let storedAt = -Infinity; // the game time (stats.time) of what was last stored for the next visit
  const retired = []; // rivals swallowed this frame, whose slots are freed once nothing can need them
  const visited = new Set(); // the galaxies and structures whose names you've been shown this run
  // Hints can slow the game right down. Everything but the hints and the sound runs on the scaled time.
  let timeScale = 1;
  let timeLost = 0; // real seconds the slow motion has cost, so the stars twinkle on game time too

  // --- Post-processing ----------------------------------------------------------

  // The lens pass, bloom and output (post.js).
  const post = createPost({ renderer, scene, camera, drawSize });

  // Follows the renderer's size and pixel ratio, whoever changed them: the host on a resize, the Video tab, or
  // a move to a screen of another density. Points and ring widths are in screen pixels, so they follow the ratio.
  function fitToRenderer() {
    const ratio = renderer.getPixelRatio();
    const { x, y } = drawSize;
    renderer.getSize(drawSize);
    if (ratio === pixelRatio && x === drawSize.x && y === drawSize.y) return;
    pixelRatio = ratio;
    post.fit(ratio);
    fieldUniforms.uSize.value = STAR_SIZE * ratio;
    disk.points.material.uniforms.uSize.value = STAR_SIZE * ratio;
    Object.assign(disk.points.material.uniforms, streams());
    jets.points.material.uniforms.uSize.value = STAR_SIZE * ratio;
    for (const ring of [reachRing, targetRing, ...rings]) if (ring) ring.material.uniforms.uWidth.value = RINGS.width * ratio;
  }

  // --- Input --------------------------------------------------------------------

  const pressed = new Set();
  const isDown = (codes) => codes.some((code) => pressed.has(code));
  const axis = (positive, negative) => (isDown(positive) ? 1 : 0) - (isDown(negative) ? 1 : 0);

  // Paused with P or Esc, and while the settings menu is open (which the back button opens on a phone). Hiding the
  // page pauses too, on every device, so coming back to the game never throws you straight back in; on a touch
  // screen a tap carries on.
  let paused = false;
  // With a keyboard, switching to another window pauses as well. Not with a finger as the main pointer: a phone's
  // window can lose focus to the browser's own bars while you're still looking at the game.
  const fingers = window.matchMedia?.('(pointer: coarse)').matches ?? false;
  const pauseOnBlur = !fingers;
  // Seconds R has been held while you're alive, or -1 when it isn't. Retrying mid-game takes a hold (RETRY_HOLD),
  // so a stray press doesn't throw the run away. Once you've been swallowed, a press does it.
  let retryHeld = -1;

  function onKeyDown(event) {
    if (!HANDLED_KEYS.has(event.code)) return;
    if (event.code === 'Escape' && settings.isOpen) return; // the menu closes instead
    // Tab still moves focus around the menu, and the end card's buttons.
    if (KEYS.look.includes(event.code) && (settings.isOpen || player.state !== 'alive')) return;
    event.preventDefault();
    pressed.add(event.code);
    if (event.repeat) return;
    if (KEYS.look.includes(event.code)) map.press(true); // toward a double tap, the camera reset
    if (KEYS.retry.includes(event.code)) {
      if (player.state === 'alive') retryHeld = 0;
      else retry();
    }
    if (KEYS.mute.includes(event.code)) audio.toggleMute();
    if (KEYS.pause.includes(event.code)) paused = !paused;
  }
  const onKeyUp = (event) => {
    if (KEYS.look.includes(event.code) && pressed.has(event.code)) map.press(false);
    pressed.delete(event.code);
    if (KEYS.retry.includes(event.code)) retryHeld = -1;
  };
  const onBlur = () => {
    pressed.clear();
    retryHeld = -1;
    if (pauseOnBlur && player.state === 'alive') paused = true;
  };
  const onVisibility = () => {
    if (!document.hidden) {
      // Back to a game that stored where you were as you left: say it was kept.
      if (leftUnseen) hud.noteSaved();
      leftUnseen = false;
      return;
    }
    pressed.clear();
    retryHeld = -1;
    if (player.state === 'alive') paused = true;
    leave();
  };
  // Closing the page, or the browser putting it away, after it was hidden (or without hiding it first).
  const onPageHide = () => leave();
  // A touch on the canvas carries on after a pause, since a touch screen may have no P or Esc to press.
  const onTouch = (event) => {
    if (event.pointerType === 'touch' && paused) paused = false;
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', onBlur);
  document.addEventListener('visibilitychange', onVisibility);
  window.addEventListener('pagehide', onPageHide);
  renderer.domElement.addEventListener('pointerdown', onTouch);

  // The settings menu, where the HUD (the Game tab), the audio and then the touch controls add their tabs.
  const settings = createSettings();

  const hud = createHud({ settings, onRetry: retry, onStartOver: startOver });
  // An Install button under Retry and Start over, since the browser's own way is buried in its menu.
  const install = createInstall({ settings, page: hud.gamePage, touch: touchScreen() });

  const audio = createAudio({ camera, settings });

  const graphics = createGraphics({
    renderer,
    settings,
    onBloom: (on) => post.setBloom(on),
    onPreset: ({ stars, bloom, lenses }) => {
      fieldUniforms.uDensity.value = stars;
      post.setPreset({ bloom, lenses });
    },
  });

  const pointer = createPointer({
    camera,
    controls,
    element: renderer.domElement,
    settings,
    lookElement: hud.lookElement,
    onLookPress: (down) => player.state === 'alive' && map.press(down),
  });

  // On phones: a buzz in your hand for what happens near you (in the Touch tab), and the screen kept awake while
  // you play, since steering by tilt never touches it.
  const haptics = createHaptics({ settings, page: pointer.page });
  const wakeLock = createWakeLock();

  const hints = createHints({ controls, lookElement: hud.lookElement });

  // The map, on the look key held longer: the camera pulls out over the scene and names what's around.
  const map = createMap({ camera, controls, drawSize, eachGalaxy, holes, player, ring: targetRing });

  // The last checkpoint is kept across reloads too, and the game picks up from it when it starts.
  const saves = createSaves();
  let resumable = true; // whether the one a previous visit left may still be picked up (see `resumed`)
  let loaded = false; // whether that's settled, so storing another can't overwrite it before it's read
  let left = null; // what leave() last stored, for the smoke test

  // --- Game state ---------------------------------------------------------------

  // Back to the last checkpoint, or the start if there isn't one yet (R, or Retry).
  function retry() {
    paused = false;
    retryHeld = -1;
    if (checkpoint) restore(checkpoint);
    else reset();
  }

  // Back to the start, forgetting the checkpoint.
  function startOver() {
    checkpoint = null;
    resumable = false;
    storedAt = -Infinity;
    saves.clear();
    hud.setCheckpoint(null);
    reset();
  }

  // After the stars' alive flags have all been rewritten: upload them whole.
  function reload(field) {
    field.aliveAttribute.clearUpdateRanges();
    field.aliveAttribute.needsUpdate = true;
    field.points.visible = field.remaining > 0;
    field.dirtyMin = Infinity;
    field.dirtyMax = -1;
  }

  // Everything as it was at the start. A checkpoint, if there is one, is kept.
  function reset() {
    streamer.clear();
    for (const rival of roamers.slice(1)) removeHole(rival);

    for (const field of openingFields) {
      field.alive.fill(1);
      field.remaining = field.count;
      reload(field);
    }

    // You and the opening's cores; the rivals are made afresh below.
    for (const hole of holes) {
      Object.assign(hole, {
        mass: hole.startMass,
        spin: hole.startSpin,
        shadow: shadowOf(hole.startMass),
        size: shadowOf(hole.startMass),
        state: 'alive',
        eater: null,
        feedRate: 0,
        appetite: 0,
        allowance: 0,
        outflow: 0,
        jetsDue: 0,
        boosting: false,
        flash: 0,
        cuedAt: -Infinity,
      });
      hole.velocity.set(0, 0, 0);
      hole.thrust.set(0, 0, 0);
      hole.edible = hole.mass < START_MASS;
      hole.tint.copy(tintOf(hole));
    }
    player.position.set(plan.start.x, 0, plan.start.z);
    for (const galaxy of opening) galaxy.core.position.set(galaxy.x, 0, galaxy.z);
    for (const { name, mass, x, z, home } of plan.rivals) spawnRival(name, mass, x, z, opening[home]);

    disk.clear();
    Object.assign(stats, { time: 0, stars: 0, cores: 0, rivals: 0, peakMass: START_MASS, band: -1 });
    won = false;
    visited.clear();
    hud.clearPlaces();

    // Start looking along the galaxy's spiral, so "forward" sweeps through stars rather than into the core.
    const home = (PLAYTEST && startAtTier()) || plan.galaxies[0];
    const behind = new THREE.Vector3(player.position.z - home.z, 0, home.x - player.position.x).normalize();
    const distance = CAMERA_DISTANCE * REACH * player.shadow;
    offset
      .copy(behind)
      .multiplyScalar(Math.cos(CAMERA_ELEVATION) * distance)
      .setY(Math.sin(CAMERA_ELEVATION) * distance);
    streamer.sync(player.position, viewTier());
    resume(offset, REACH * player.shadow);
  }

  // For development and previews: `?tier=N` in the address starts you weighing what tier N expects, just inside one of ring N's
  // cells (see cosmos.js), so the universe far from the start can be tried out. Returns that cell, or null.
  const askedTier = () => Number(new URLSearchParams(window.location.search).get('tier'));

  // For development and previews: `?profile` in the address times each step of the frame (see profile.js), for
  // `blackHole.profile` in the console. Without it there's no profiler, and nothing is timed. Paused frames
  // aren't counted.
  const profiler = PLAYTEST && new URLSearchParams(window.location.search).has('profile') ? createProfiler() : null;
  let frameStopped = false;
  function startAtTier() {
    const tier = askedTier();
    if (!(tier > 0)) return null;
    const mass = TIER_GROWTH ** (3 * tier);
    Object.assign(player, { mass, shadow: shadowOf(mass), size: shadowOf(mass) });
    stats.peakMass = mass;
    const cell = cellAt(Math.max(COSMOS.firstRing, Math.ceil(tier)), 0);
    const out = Math.hypot(cell.x, cell.z);
    player.position.set(cell.x * (1 - (1.3 * cell.radius) / out), 0, cell.z * (1 - (1.3 * cell.radius) / out));
    return cell;
  }

  // What a hole's checkpoint keeps besides where it is and where it's heading. Its eater is kept by key.
  const SAVED = ['mass', 'spin', 'shadow', 'size', 'state', 'fallFrom', 'feedRate', 'appetite', 'allowance', 'outflow', 'edible', 'cuedAt'];

  // Everything that changes as you play: which stars are left (the opening's flag by flag, the cells' as the
  // streamer's deltas, both one bit a star), every black hole, the disks and the stats, and the camera's angle and
  // zoom. Made of plain objects, typed arrays, a Map and Vector3s, so it can be stored as it is (see save.js).
  function snapshot() {
    return {
      fields: openingFields.map(({ alive, remaining, angle }) => ({ eaten: pack(alive), remaining, angle })),
      cosmos: streamer.save(),
      holes: holes.map((hole) => ({
        ...Object.fromEntries(SAVED.map((key) => [key, hole[key]])),
        key: hole.key,
        kind: hole.kind,
        name: hole.name,
        startMass: hole.startMass,
        slot: hole.index,
        eater: hole.eater?.key ?? null,
        position: hole.position.clone(),
        velocity: hole.velocity.clone(),
        ai: hole.ai && { ...hole.ai, galaxy: hole.ai.galaxy?.key ?? null },
      })),
      disk: disk.save(),
      stats: { ...stats },
      visited: [...visited],
      won,
      view: map.resting(new THREE.Vector3().subVectors(camera.position, controls.target), cameraScale),
      cameraScale,
    };
  }

  // Saves a checkpoint named after `victim`, what you just swallowed, and stores it for the next visit too. Only the
  // last one is kept. Resolves once it's stored (or couldn't be).
  function saveCheckpoint(victim) {
    pending = null;
    resumable = false;
    checkpoint = { name: victim.name, article: victim.article, kind: victim.kind, ...snapshot() };
    storedAt = stats.time;
    const stored = saves.store(checkpoint, UNIVERSE_SEED);
    hud.noteCheckpoint(checkpoint, 'Checkpoint', stored);
    return stored;
  }

  // As the page is hidden or closed: stores where you are for the next visit, so closing the tab (or a phone
  // putting it away) doesn't take you back to the last thing you swallowed. You're usually eating a galaxy when
  // you leave, well inside a checkpoint's safe distance from its core, so this asks for less: nothing heavier
  // within CHECKPOINT.leaveSafe of its danger radii, no rival hunting you, and you not falling. A game put back
  // here starts paused (see restore()). Only once the last visit's save has been read, and not again within
  // CHECKPOINT.leaveGap seconds of game time of the last one stored, which also keeps hiding and then closing the
  // page from storing it twice. Retry in this visit still goes back to the last checkpoint; the next visit
  // carries on from this.
  function leave() {
    if (!loaded || !leavable || player.state !== 'alive' || Math.abs(stats.time - storedAt) < CHECKPOINT.leaveGap) return null;
    storedAt = stats.time;
    left = { name: null, article: false, kind: 'left', ...snapshot() };
    leftUnseen = true;
    return saves.store(left, UNIVERSE_SEED);
  }

  // Everything as it was at `saved`, a checkpoint.
  function restore(saved) {
    saved.fields.forEach((state, i) => {
      const field = openingFields[i];
      unpack(state.eaten, field.alive);
      field.remaining = state.remaining;
      field.angle = state.angle;
      field.points.rotation.y = state.angle;
      reload(field);
    });

    // The black holes as they were: the rivals made again, and the cells around you rebuilt, cores and all. Then
    // every saved state goes back to the black hole with its key, and the disk's particles to its new slot.
    streamer.load(saved.cosmos);
    for (const rival of roamers.slice(1)) removeHole(rival);
    const keyed = new Map();
    for (const state of saved.holes) {
      if (state.kind !== 'rival') continue;
      addHole(createHole('rival', state.name, state.startMass, { key: state.key }));
    }
    // You first, so the cells are rebuilt around where you were rather than whatever has just swallowed you.
    const you = saved.holes.find((state) => state.key === player.key);
    Object.assign(player, { state: you.state, eater: null, shadow: you.shadow });
    player.position.copy(you.position);
    streamer.sync(player.position, viewTier());
    for (const hole of holes) keyed.set(hole.key, hole);

    const remap = new Int16Array(MAX_HOLES).fill(-1);
    for (const state of saved.holes) {
      const hole = keyed.get(state.key);
      if (!hole) continue;
      remap[state.slot] = hole.index;
      for (const key of SAVED) hole[key] = state[key];
      Object.assign(hole, { jetsDue: 0, boosting: false, flash: 0 });
      hole.position.copy(state.position);
      hole.velocity.copy(state.velocity);
      hole.thrust.set(0, 0, 0);
    }
    for (const state of saved.holes) {
      const hole = keyed.get(state.key);
      if (!hole) continue;
      hole.eater = state.eater ? (keyed.get(state.eater) ?? null) : null;
      // Falling into something that wasn't brought back: it carries on instead, rather than falling forever.
      if (hole.state === 'falling' && !hole.eater) hole.state = 'alive';
      if (state.ai) hole.ai = { ...state.ai, galaxy: galaxyByKey(state.ai.galaxy) };
      hole.tint.copy(tintOf(hole));
    }

    disk.load(saved.disk, remap);
    Object.assign(stats, saved.stats);
    visited.clear();
    for (const key of saved.visited ?? []) visited.add(key);
    won = saved.won;
    resume(saved.view, saved.cameraScale);
    // Where you left off can be near something heavier, so it waits for you, as it was when you left.
    if (saved.kind === 'left') paused = true;
  }

  // What starting and retrying share: the camera goes to you, `view` (camera minus target) at `scale` (the
  // camera's zoom, see update()), and the jets, the end card, any slowed moment and the sound start afresh.
  // A checkpoint still waiting to be saved is dropped, since what you swallowed is back.
  function resume(view, scale) {
    pending = null;
    safe = false;
    leavable = false;
    retired.length = 0;
    controls.target.copy(player.position);
    camera.position.copy(player.position).add(view);
    controls.update();
    cameraScale = scale;

    jets.clear();
    post.clearRipples();
    hud.hideOverlay();
    hints.reset();
    pointer.recentre();
    compass.reset();
    map.reset();
    timeScale = 1;
    audio.reset();
  }

  // `victim` starts spiralling into `eater`.
  function fall(victim, eater) {
    victim.state = 'falling';
    victim.eater = eater;
    victim.fallFrom = Math.max(planarDistance(victim.position, eater.position), 1e-6);
    victim.thrust.set(0, 0, 0);
    if (victim === player) audio.fall();
    else if (eater === player) audio.pull(victim.mass / player.mass);
  }

  function swallow(victim, eater) {
    merge(victim, eater);
    victim.state = 'gone';
    victim.size = 0;
    kick(eater, victim.mass);
    eater.spin = mergedSpin(eater.spin, eater.mass, victim.spin, victim.mass, Math.random());
    eater.mass += victim.mass;

    // Anything still falling into the victim, and its accretion disk, now belongs to the eater.
    for (const hole of holes) if (hole.eater === victim && hole.state === 'falling') hole.eater = eater;
    disk.transfer(victim.index, eater.index);
    if (victim.kind === 'rival') retired.push(victim);

    if (eater === player) {
      if (victim.kind === 'core') stats.cores++;
      else stats.rivals++;
      audio.devour(victim.mass / eater.mass);
      haptics.swallow(victim.mass / eater.mass);
      pending = victim;
    } else if (victim === player) {
      hud.showGameOver(eater, stats, checkpoint);
      audio.swallowed();
    } else {
      audio.distant(eater.position, player);
    }
  }

  // Two black holes become one: a chirp and a ripple from where they met, the stronger the closer their masses
  // are, and fainter the further from you (or whatever swallowed you) it happens.
  function merge(victim, eater) {
    const listener = survivorOf(player);
    const near = listener === eater || listener === victim ? 1 : heardFrom(planarDistance(eater.position, listener.position), listener.shadow);
    const strength = mergerStrength(victim.mass, eater.mass) * near;
    if (strength < MERGER.quiet) return;
    audio.chirp(eater.position, listener, strength);
    if (!reducedMotion()) post.ripple(eater.position, shadowOf(eater.mass + victim.mass), strength);
  }

  // The merged hole recoils from the gravitational waves it sent out: hardest for equal masses, hardly at all for a
  // small meal (kickSpeed()). The direction is random. Cores stay where their galaxy holds them.
  let aimKick = null; // playtest builds only (debug.kickToward()): a black hole your next kick heads for
  function kick(eater, mass) {
    if (eater.kind === 'core') return;
    const speed = kickSpeed(mass, eater.mass) * shadowOf(eater.mass + mass);
    let angle = Math.random() * 2 * Math.PI;
    if (eater === player && aimKick) {
      angle = Math.atan2(aimKick.position.z - player.position.z, aimKick.position.x - player.position.x);
      aimKick = null;
    }
    eater.velocity.x += speed * Math.cos(angle);
    eater.velocity.z += speed * Math.sin(angle);
  }

  // Lets go of rivals you've long outgrown, once they're out of the way, and rivals left far behind, which makes
  // room for new ones. `focus` is you (or whatever swallowed you), at `tier`.
  function letGoOfRivals(focus, tier) {
    for (const rival of roamers.slice(1)) {
      if (rival.state !== 'alive' || rival.ai.mode === 'hunt') continue;
      const distance = planarDistance(rival.position, focus.position);
      const outgrown = massTier(rival.mass) < tier + STREAM.fade[1] && distance > RINGS.range[1] * REACH * focus.size;
      if (outgrown || distance > STREAM.drop * radiusOf(tier)) removeHole(rival);
    }
  }

  // Your size as a tier, from your shadow (which eases, so things fade smoothly as you grow), or whatever
  // swallowed you's.
  const viewTier = () => Math.log(Math.max(survivorOf(player).shadow, 1e-9) / SHADOW_SIZE) / Math.log(TIER_GROWTH);

  // Names somewhere new as you reach it: a bigger scale of things, or a galaxy or structure you haven't been
  // inside yet this run.
  function notePlaces() {
    const band = bandOf(massTier(player.mass));
    if (band > stats.band) {
      stats.band = band;
      hud.notePlace(BANDS[band].title, true);
    }
    eachGalaxy((galaxy) => {
      if (visited.has(galaxy.key) || !galaxy.field || galaxy.field.fade < 1) return;
      if (planarDistance(galaxy, player.position) > galaxy.radius) return;
      visited.add(galaxy.key);
      hud.notePlace(galaxy.name);
    });
  }

  // --- Movement -----------------------------------------------------------------

  const up = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const offset = new THREE.Vector3();
  const projected = new THREE.Vector3();
  let cameraScale = REACH * player.shadow;

  function steer() {
    // Relative to the camera: "forward" is wherever the camera looks, flattened onto the galactic plane.
    camera.getWorldDirection(forward);
    forward.y = 0;
    forward.normalize();
    right.crossVectors(forward, up);
    player.thrust
      .set(0, 0, 0)
      .addScaledVector(forward, axis(KEYS.forward, KEYS.back))
      .addScaledVector(right, axis(KEYS.right, KEYS.left));
    if (player.thrust.lengthSq() > 0) {
      player.thrust.normalize();
      pointer.yieldToKeys();
    } else {
      pointer.steer(player.position, forward, right, player.thrust); // 0–1, by how far the pointer pushes
    }
    // Boosting only burns mass while you're actually pushing.
    player.boosting = (isDown(KEYS.boost) || pointer.boost) && player.thrust.lengthSq() > 0;
    player.thrust.multiplyScalar(THRUST * player.shadow * (player.boosting ? BOOST : 1));
  }

  // Thrust, drag and every other black hole's gravity, in small steps so close passes stay accurate.
  function move(mover, delta) {
    const steps = 4;
    const h = delta / steps;
    const { position, velocity, thrust } = mover;
    const reach = REACH * mover.size;

    for (let step = 0; step < steps; step++) {
      let ax = thrust.x - DRAG * velocity.x;
      let az = thrust.z - DRAG * velocity.z;

      for (const other of holes) {
        if (other === mover || other.state !== 'alive') continue;
        const dx = other.position.x - position.x;
        const dz = other.position.z - position.z;
        const distance = Math.hypot(dx, dz) || 1e-6;

        if (other.mass > mover.mass) {
          if (distance < other.size) {
            fall(mover, other); // crossed its shadow
            return;
          }
        } else if (distance < reach && (other.kind !== 'core' || mover === player)) {
          fall(other, mover); // within reach of something heavier
          continue;
        }

        const pull = (PULL * other.size ** 3) / (distance * distance + 0.25 * other.size * other.size);
        ax += (dx / distance) * pull;
        az += (dz / distance) * pull;
      }

      velocity.x += ax * h;
      velocity.z += az * h;
      position.x += velocity.x * h;
      position.z += velocity.z * h;
    }
  }

  // Carries a falling black hole along with its eater while it spirals in, then swallows it.
  function sink(hole, delta) {
    const { eater } = hole;
    hole.position.addScaledVector(eater.velocity, delta);
    hole.velocity.copy(eater.velocity);
    const distance = planarDistance(hole.position, eater.position);
    const shrink = clamp(((1.5 * distance + 2 * eater.size) * delta) / Math.max(distance, 1e-6), 0, 1);
    spiralIn(hole.position, eater.position, 3 * delta, shrink);
    if (distance < eater.size * 0.6) swallow(hole, eater);
  }

  // --- Rendering helpers --------------------------------------------------------

  const YOUR_TINT = new THREE.Color(TINTS.you);
  const TINT_COLORS = [TINTS.lighter, TINTS.tie, TINTS.heavier].map((color) => new THREE.Color(color));
  const tint = new THREE.Color();

  // Sets `target` to the color `side` (from sideOf()) picks out of `colors`: [lighter, tie, heavier].
  function sideColor(target, colors, side) {
    return side < 0.5 ? target.lerpColors(colors[0], colors[1], 2 * side) : target.lerpColors(colors[1], colors[2], 2 * side - 1);
  }

  // The color `hole`'s photon ring is heading for: how it weighs against you, or neutral once you're gone. Shared,
  // so copy it.
  function tintOf(hole) {
    if (hole === player || player.state !== 'alive') return YOUR_TINT;
    return sideColor(tint, TINT_COLORS, sideOf(hole.mass, player.mass));
  }

  const tanHalfFov = () => Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);

  // The smallest radius a ring at `position` can have and still be RINGS.minPixels across on screen.
  function leastRingRadius(position) {
    const depth = -projected.copy(position).applyMatrix4(camera.matrixWorldInverse).z;
    return depth > camera.near ? (2 * RINGS.minPixels * depth * tanHalfFov()) / drawSize.y : 0;
  }

  // Whatever has (eventually) swallowed this black hole, or the hole itself if it's still around.
  function survivorOf(hole) {
    let survivor = hole;
    while (survivor.state !== 'alive' && survivor.eater) survivor = survivor.eater;
    return survivor;
  }

  reset();

  // Carries on from the checkpoint a previous visit left, once it's loaded, unless you've already swallowed
  // something or started over since this one began (or, in a playtest build, asked for a tier). One that doesn't fit this version of
  // the game is thrown away. Resolves once that's settled, with whether it was restored.
  let disposed = false;
  const resumed = (PLAYTEST && askedTier() > 0 ? Promise.resolve(null) : saves.load()).then((saved) => {
    loaded = true;
    if (!saved || disposed || !resumable || pending) return false;
    if (!fits(saved, { seed: UNIVERSE_SEED, counts: openingFields.map((field) => field.count) })) {
      saves.clear();
      return false;
    }
    try {
      restore(saved.checkpoint);
    } catch (error) {
      console.warn("The saved checkpoint couldn't be restored, so it's been thrown away.", error);
      saves.clear();
      reset();
      return false;
    }
    checkpoint = saved.checkpoint;
    storedAt = stats.time;
    hud.noteCheckpoint(checkpoint, 'Carrying on');
    return true;
  });

  // For the smoke test, in development (and in previews): save a checkpoint now, and compare what a reload brings back. `summarize()`
  // (save.js) sums a checkpoint up in JSON, and `resumed` resolves with that of the game straight after it picked up the
  // last visit's checkpoint (before a frame has passed), or null if it didn't.
  const debug = PLAYTEST && {
    profiler,
    save: () => saveCheckpoint({ name: 'a test', article: false, kind: 'core' }).then(() => summarize(checkpoint)),
    // What leave() stored as the page was last hidden, once it's stored, or null if it stored nothing.
    left: () => (left ? saves.load().then(() => summarize(left)) : Promise.resolve(null)),
    // Whether a checkpoint could be saved now, and where you are stored on leaving, and the game time.
    safe: () => ({ safe, leavable, loaded, time: stats.time }),
    resumed: resumed.then((done) => (done ? summarize(snapshot()) : null)),
    // The Video tab's preset: `quality('low')` picks one as the menu would, `quality()` says which it is.
    quality: (key) => (key ? graphics.pick(key) : graphics.preset),
    // Whether the screen's wake lock is held now.
    awake: () => wakeLock.held,
    // The camera's distance from you in reach radii and its height over the plane in radians, and whether the map
    // has it (see map.js).
    camera: () => {
      const view = new THREE.Vector3().subVectors(camera.position, controls.target);
      return { distance: view.length() / cameraScale, elevation: Math.asin(view.y / view.length()), map: map.moving };
    },
    // Which of the look key's lessons are learned (hints.js).
    lessons: () => hints.learned,
    // A merger's chirp and ripple, as if a black hole `share` of your mass had just merged with you, `ahead` of your
    // reach radii in front of the camera.
    merge: (share = 1, ahead = 0) => {
      const position = new THREE.Vector3().subVectors(controls.target, camera.position).setY(0).setLength(ahead * REACH * player.size);
      merge({ mass: share * player.mass, position }, { mass: player.mass, position: position.add(player.position) });
    },
    // A rival `share` of your mass (under 1) beside you, inside your reach, so you swallow it the usual way and are
    // kicked. False if there's no slot for it.
    feed: (share = 0.9) => !!spawnRival('Test', share * player.mass, player.position.x + player.size, player.position.z, opening[0], 'rival:test'),
    // The case a kick mustn't be saved in: the nearest core between 1.3 and 2 times your mass, which a kick could carry
    // you across (one far heavier has a danger radius far bigger than any kick). Puts you `away` of its danger radii
    // from it, out of a checkpoint's way before the kick (CHECKPOINT.safe is 8), feeds you a rival that leaves you at
    // 85% of its mass, and aims the kick at it. The checkpoint should wait until you've steered clear, and the kick
    // alone shouldn't quite carry you in. The core's name, or null if there's none or no slot for the rival.
    kickToward: (away = 9) => {
      let core = null;
      for (const hole of holes) {
        if (hole.kind !== 'core' || hole.state !== 'alive') continue;
        if (hole.mass < 1.3 * player.mass || hole.mass > 2 * player.mass) continue;
        if (!core || planarDistance(hole.position, player.position) < planarDistance(core.position, player.position)) core = hole;
      }
      if (!core) return null;
      const share = 0.85 * (core.mass / player.mass) - 1;
      const radius = dangerRadius(core, { size: shadowOf(0.85 * core.mass) });
      const from = new THREE.Vector3().subVectors(player.position, core.position).setY(0);
      if (from.lengthSq() === 0) from.set(1, 0, 0);
      player.position.copy(core.position).addScaledVector(from.normalize(), away * radius);
      player.velocity.set(0, 0, 0);
      if (!spawnRival('Test', share * player.mass, player.position.x + player.size, player.position.z, opening[0], 'rival:test')) return null;
      aimKick = core;
      return core.name;
    },
    // Your spin, after setting it to `value` (0 to SPIN.most) if one is given, to see what it changes.
    spin: (value) => {
      if (value !== undefined) player.spin = clamp(value, 0, SPIN.most);
      return player.spin;
    },
    // Your speed, in your shadow radii per second, to see a kick by.
    speed: () => Math.hypot(player.velocity.x, player.velocity.z) / player.shadow,
    // How you're feeding against the Eddington limit: the feeding meter (appetite), how hard you're blowing matter out
    // (outflow, both 0–1), your mass and spin, how many particles of yours are in the disk and in the wind, how many of them
    // have been torn apart by your tide, and how far out it tears stars, in your shadow radii.
    feeding: () => {
      const { owners, winds, tides, count } = disk.save();
      let disked = 0;
      let blown = 0;
      let torn = 0;
      for (let i = 0; i < count; i++) {
        if (owners[i] !== player.index) continue;
        if (winds[i] > 0) blown++;
        else disked++;
        if (tides[i] >= 0) torn++;
      }
      const tide = tidalRadius(player.mass, player.spin);
      return { appetite: player.appetite, outflow: player.outflow, mass: player.mass, spin: player.spin, disk: disked, wind: blown, torn, tide };
    },
    // Puts you, standing still, `share` of the way out from the middle of the star field with the most stars left of
    // those that suit your mass (from your tier to half a tier above it), on the side you're on. Which field, or null
    // if there's none.
    place: (share) => {
      let richest = null;
      const yours = massTier(player.mass);
      for (const field of fields) {
        if (field.remaining === 0 || field.fade === 0 || field.tier < yours || field.tier > yours + 0.5) continue;
        if (!richest || field.remaining > richest.remaining) richest = field;
      }
      if (!richest) return null;
      const from = new THREE.Vector3(player.position.x - richest.x, 0, player.position.z - richest.z);
      if (from.lengthSq() === 0) from.set(1, 0, 0);
      player.position.set(richest.x, 0, richest.z).addScaledVector(from.normalize(), share * richest.grid.radius);
      player.velocity.set(0, 0, 0);
      return { name: richest.name ?? null, tier: richest.tier, stars: richest.remaining, radius: richest.grid.radius / player.shadow };
    },
  };
  // Every shader is compiled now, while the game loads. Otherwise the rings' would wait until the first one shows,
  // and on a phone compiling it stalls that frame, just as a black hole comes near. compile() includes hidden
  // objects, and is done with the composer's buffer bound (see post.compile()).
  post.compile();

  // --- Frame --------------------------------------------------------------------

  return {
    scene,
    debug,

    // The least time the host should leave between frames, in seconds: 0 unless the Video tab caps them.
    get frameTime() {
      return graphics.frameTime;
    },

    update(elapsed, realDelta) {
      profiler?.start();
      fitToRenderer();
      // Paused, the world stands still (game time doesn't pass), but the camera can still be turned.
      const stopped = paused || settings.isOpen;
      frameStopped = stopped;
      const frameDelta = stopped ? 0 : realDelta;
      const delta = frameDelta * timeScale;
      timeLost += realDelta - delta;

      if (retryHeld >= 0) {
        retryHeld += realDelta;
        if (retryHeld >= RETRY_HOLD || player.state !== 'alive') retry();
      }
      hud.setStatus(stopped && !settings.isOpen, retryHeld > 0 ? retryHeld / RETRY_HOLD : 0, fingers, player.mass);
      if (player.state === 'alive') stats.time += delta;
      profiler?.mark('start');

      // Sizes ease toward what the mass calls for; falling black holes shrink as they near their eater.
      for (const hole of holes) {
        hole.shadow = damp(hole.shadow, shadowOf(hole.mass), 4, delta);
        if (hole.state === 'alive') hole.size = hole.shadow;
        else if (hole.state === 'falling') {
          const progress = planarDistance(hole.position, hole.eater.position) / hole.fallFrom;
          hole.size = hole.shadow * Math.sqrt(clamp(progress, 0, 1));
        }
      }

      if (player.state === 'alive') steer();
      for (const hole of roamers) if (hole.kind === 'rival' && hole.state === 'alive') rivals.think(hole, delta);
      for (const hole of roamers) if (hole.state === 'alive') move(hole, delta);
      for (const hole of holes) if (hole.state === 'falling') sink(hole, delta);
      // Swallowed rivals give up their slots, unless you're gone: the camera follows whatever ate you, which
      // might be one of them.
      for (const rival of retired.splice(0)) if (player.state !== 'gone' && slots[rival.index] === rival) removeHole(rival);
      profiler?.mark('ai');

      // The universe around you (or whatever swallowed you): cells come and go, rivals left behind are let go,
      // and every field fades as it's outgrown.
      const anchor = survivorOf(player);
      const tier = viewTier();
      streamer.update(anchor.position, tier, stats.time);
      letGoOfRivals(anchor, tier);
      profiler?.mark('stream');

      for (const field of fields) {
        field.angle += field.spinRate * delta;
        field.points.rotation.y = field.angle;
        field.fade = smoothstep(field.tier - tier, STREAM.fade[0], STREAM.fade[1]);
        field.points.material.uniforms.uFade.value = field.fade;
        field.points.visible = field.remaining > 0 && field.fade > 0;
      }
      if (player.state === 'alive') {
        notePlaces();
        compass.update(frameDelta);
      }
      profiler?.mark('fields');

      capture.update(roamers);
      profiler?.mark('capture');

      // Feeding, up to the Eddington limit: each black hole can take in FULL_FEED of its mass a second, saving up
      // EDDINGTON.store seconds of it, and blows out what reaches its shadow past that. Rivals keep only part of
      // what they swallow. Spin makes it worth more, and grows with it.
      for (const hole of holes) {
        const limit = FULL_FEED * hole.mass;
        hole.allowance = Math.min(hole.allowance + limit * delta, limit * EDDINGTON.store);
      }
      const absorbed = disk.update(delta, slots, capture.warpers);
      for (const hole of holes) {
        const matter = absorbed.mass[hole.index];
        const mass = matter * (hole.kind === 'rival' ? RIVAL_APPETITE : 1) * spinWorth(hole.spin);
        if (matter > 0) hole.spin = spinUp(hole.spin, matter / hole.mass);
        hole.mass += mass;
        hole.feedRate = damp(hole.feedRate, mass / Math.max(delta, 1e-4), 3, delta);
        const roaming = hole.state === 'alive' && hole.kind !== 'core';
        hole.appetite = roaming ? clamp(hole.feedRate / hole.mass / FULL_FEED, 0, 1) : 0;
        const blown = delta > 0 ? absorbed.blown[hole.index] / delta / (FULL_FEED * hole.mass) : 0;
        hole.outflow = roaming ? damp(hole.outflow, clamp(blown, 0, 1), 3, delta) : 0;
      }
      compass.digest(delta);
      if (player.state === 'alive') {
        // The drain, plus the cost of boosting, which burns your spin before your mass.
        let boost = 0;
        if (player.boosting && delta > 0) ({ spin: player.spin, cost: boost } = spendSpin(player.spin, BOOST_COST * delta));
        player.mass *= Math.exp(-DRAIN * delta - boost);
        stats.stars += absorbed.count[player.index];
        stats.peakMass = Math.max(stats.peakMass, player.mass);
      }
      profiler?.mark('disk');
      for (const hole of holes) if (hole.state === 'alive' && hole.kind !== 'core') jets.emit(hole, delta);
      jets.update(delta);
      profiler?.mark('jets');

      // Who outweighs whom, and how close you are to anything heavier. Photon rings take on the tint of their
      // side of you, and near you each black hole gets a ring: solid at the danger radius of anything heavier,
      // dashed around anything lighter, red through violet to blue by mass. A hint lights up the black hole it's
      // explaining (last frame's, which is close enough).
      let danger = 0;
      let risk = 0; // as danger, but from the nearest point you'd coast to (coastingDistance()), for the checkpoints
      let sideChange = null; // whether the black hole that just changed sides is now prey, if one did
      const hint = hints.focus;
      const calm = reducedMotion(); // a flare only brightens the ring, without swelling it
      const playing = player.state === 'alive';
      const reach = REACH * player.size;
      for (const hole of holes) {
        if (hole === player) continue;
        const edible = player.mass > hole.mass;
        const alive = hole.state === 'alive';
        const distance = planarDistance(hole.position, player.position);
        const near = 1 - smoothstep(distance, reach * RINGS.range[0], reach * RINGS.range[1]);

        // Changing sides near you: its ring flares, and a tone rises (now prey) or falls (now a threat).
        if (edible !== hole.edible && alive && playing && near > 0 && stats.time - hole.cuedAt > SIDE_CHANGE.cooldown) {
          hole.flash = 1;
          hole.cuedAt = stats.time;
          sideChange ??= edible;
        }
        hole.edible = edible;
        hole.flash = Math.max(0, hole.flash - frameDelta / SIDE_CHANGE.flash);
        hole.tint.lerp(tintOf(hole), 1 - Math.exp(-6 * frameDelta));

        let radius = RINGS.prey * hole.size;
        let opacity = RINGS.floor * near;
        if (!edible) {
          radius = dangerRadius(hole, player);
          opacity = Math.max(0.7 * (1 - smoothstep(distance, radius * 3, radius * 12)), opacity);
          if (alive) {
            danger = Math.max(danger, (radius / Math.max(distance, 1e-6)) ** 2);
            risk = Math.max(risk, (radius / Math.max(coastingDistance(player, hole.position), 1e-6)) ** 2);
          }
        }
        const lit = hint?.hole === hole ? hint.glow : 0;
        opacity = Math.max(opacity, lit, hole.flash);

        const { ring } = hole;
        ring.visible = alive && playing && opacity > 0;
        if (!ring.visible) continue;
        ring.position.copy(hole.position);
        ring.scale.setScalar(Math.max(radius, leastRingRadius(hole.position)) * (1 + (calm ? 0 : 0.25) * hole.flash));
        const { uniforms } = ring.material;
        sideColor(uniforms.uColor.value, RING_COLORS, sideOf(hole.mass, player.mass));
        uniforms.uOpacity.value = opacity;
        uniforms.uDashes.value = edible ? RINGS.dashes : 0;
      }
      if (sideChange !== null) {
        audio.sideChange(sideChange);
        haptics.sideChange(sideChange);
      }
      reachRing.visible = hint?.kind === 'lighter' && playing;
      if (reachRing.visible) {
        reachRing.position.copy(player.position);
        reachRing.scale.setScalar(REACH * player.size);
        reachRing.material.uniforms.uOpacity.value = 0.6 * hint.glow;
      }

      // You win once you outweigh all the matter in the observable universe.
      if (!won && player.state === 'alive' && player.mass >= UNIVERSE_MASS) {
        won = true;
        hud.showVictory(stats);
      }

      // A checkpoint for what you last swallowed, once nothing heavier is close, nor where you're coasting (so a
      // merger's kick can't carry a retry across a shadow), and nothing is hunting you. Leaving stores where you are by
      // a looser rule, since the next visit starts paused (see leave()).
      const hunted = rivals.hunting();
      safe = playing && !hunted && risk < 1 / CHECKPOINT.safe ** 2;
      leavable = playing && !hunted && risk < 1 / CHECKPOINT.leaveSafe ** 2;
      if (pending && safe) saveCheckpoint(pending);
      profiler?.mark('rings');

      // --- Camera: follow, and zoom out as you grow (keeping the user's orbit and zoom), unless the map has it ---
      // The look key (Tab, or a touch held on the mass readout) shows the HUD's labels and the compass; held longer,
      // the map; tapped twice, it resets the camera (map.js).
      const look = isDown(KEYS.look) || pointer.looking;
      map.update(realDelta, { look, alive: playing });
      const focus = player.state === 'gone' ? survivorOf(player) : player;
      const viewTarget = REACH * survivorOf(player).shadow;
      const nextScale = damp(cameraScale, viewTarget, 2, delta);
      offset.subVectors(camera.position, controls.target).multiplyScalar(nextScale / cameraScale);
      cameraScale = nextScale;
      map.steer(offset, cameraScale, realDelta);
      const zoom = offset.length() / cameraScale; // in reach radii, for the camera reset's lesson
      controls.target.copy(focus.position);
      camera.position.copy(focus.position).add(offset);
      controls.minDistance = cameraScale * 2.5;
      controls.maxDistance = cameraScale * Math.max(CAMERA_FARTHEST, map.farthest);
      // The clip planes and the backdrop grow with you too, so the view works the same at every size.
      const near = 0.25 * cameraScale;
      const far = Math.max(5000, 600 * cameraScale);
      if (Math.abs(near / camera.near - 1) > 0.01 || Math.abs(far / camera.far - 1) > 0.01) {
        camera.near = near;
        camera.far = far;
        camera.updateProjectionMatrix();
      }
      camera.updateMatrixWorld();
      const spread = Math.max(1, cameraScale);
      backdrop.scale.setScalar(spread);
      backdrop.material.size = 0.6 * spread;
      backdrop.position.copy(camera.position);

      // --- Uniforms ---
      fieldUniforms.uTime.value = elapsed - timeLost;
      const { warpers } = capture;
      fieldUniforms.uWarpCount.value = warpers.length;
      warpers.forEach((hole, i) => fieldUniforms.uWarps.value[i].set(hole.position.x, hole.position.y, hole.position.z, REACH * hole.size));

      post.drawLenses(holes, player, delta);
      profiler?.mark('camera');

      if (player.state !== 'alive') danger = 0;
      const target = compass.shown();
      hud.update({ camera, player, holes, danger, compass: target, starving: compass.starving, look });
      profiler?.mark('hud');
      map.label(target);
      profiler?.mark('map');
      // Slowed moments and the map both slow the game, and together slow it the more.
      const starving = compass.starving && target !== null; // the compass is up because you're starving
      timeScale = hints.update(frameDelta, { camera, player, holes, touch: pointer.mode, map, starving, zoom }) * map.timeScale;
      profiler?.mark('hints');
      graphics.update();
      profiler?.mark('video');
      audio.update(realDelta, { player, danger, stars: absorbed.count[player.index], timeScale: stopped ? 0 : timeScale });
      profiler?.mark('audio');
      haptics.update(frameDelta, danger);
      wakeLock.hold(!stopped && player.state === 'alive');
      profiler?.mark('phone');
    },

    render(delta) {
      post.render(delta);
      profiler?.mark('render');
      profiler?.end(!frameStopped);
    },

    dispose() {
      disposed = true;
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
      renderer.domElement.removeEventListener('pointerdown', onTouch);
      streamer.dispose();
      haptics.dispose();
      wakeLock.dispose();
      install.dispose();
      pointer.dispose();
      audio.dispose();
      graphics.dispose();
      hud.dispose();
      hints.dispose();
      map.dispose();
      settings.dispose();
      post.dispose();
      disposeObject(scene);
    },
  };
}
