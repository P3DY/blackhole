import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import {
  BANDS,
  BOOST,
  BOOST_COST,
  CAMERA_DISTANCE,
  CAMERA_ELEVATION,
  CAPTURES_PER_FRAME,
  CHECKPOINT,
  COMPASS,
  CORE_NAMES,
  COSMOS,
  DISK_CAPACITY,
  DRAG,
  EINSTEIN,
  FEED_TIME,
  FLEE_RANGE,
  FULL_FEED,
  HAWKING,
  HUNT_GIVE_UP,
  HUNT_PREY,
  HUNT_RANGE,
  HUNT_REST,
  HUNT_TIME,
  KEYS,
  MAX_HOLES,
  MAX_LENSES,
  MAX_WARPS,
  PLAYTEST,
  PULL,
  REACH,
  RINGS,
  RIVAL_APPETITE,
  RETRY_HOLD,
  RIVAL_PACE,
  SHADOW_SIZE,
  SIDE_CHANGE,
  STAR_SIZE,
  START_MASS,
  STREAM,
  THRUST,
  TIER_GROWTH,
  TINTS,
  UNIVERSE_MASS,
  UNIVERSE_SEED,
  arrivalMass,
  massTier,
  radiusOf,
  shadowOf,
} from './config.js';
import {
  diskVertexShader,
  fieldVertexShader,
  jetVertexShader,
  lensFragmentShader,
  passVertexShader,
  ringFragmentShader,
  ringVertexShader,
  starFragmentShader,
} from './shaders.js';
import { buildOpening, fieldsOf } from './fields.js';
import { bandOf, cellAt } from './cosmos.js';
import { createStreamer, pack, unpack } from './stream.js';
import { queryGrid } from './grid.js';
import { createHole, dangerRadius, planarDistance, spiralIn, warpToward } from './holes.js';
import { createDisk } from './disk.js';
import { createJets } from './jets.js';
import { createHud } from './hud.js';
import { createHints } from './hints.js';
import { createPointer } from './pointer.js';
import { createAudio } from './audio.js';
import { createSettings, reducedMotion, touchScreen } from './settings.js';
import { createInstall } from './install.js';
import { createHaptics } from './haptics.js';
import { createWakeLock } from './wake.js';
import { createGraphics } from './graphics.js';
import { createSaves, fits } from './save.js';
import { createProfiler } from './profile.js';
import { TAU, createStarfield, disposeObject } from './utils.js';

const { clamp, damp, smoothstep } = THREE.MathUtils;

const HANDLED_KEYS = new Set(Object.values(KEYS).flat());

// What the end card says you reached while you're still among the opening's galaxies.
const OPENING_TITLE = 'Galaxies';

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

  const particleMaterial = (vertexShader, uniforms) =>
    new THREE.ShaderMaterial({
      vertexShader,
      fragmentShader: starFragmentShader,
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

  const disk = createDisk(particleMaterial(diskVertexShader));
  scene.add(disk.points);

  const jets = createJets(particleMaterial(jetVertexShader));
  scene.add(jets.points);

  // --- Black holes --------------------------------------------------------------
  //
  // You, the rivals and the galaxy cores all follow the same rules: everything pulls on whatever roams,
  // anything that crosses a heavier black hole's shadow is swallowed, and a roaming black hole captures
  // lighter ones within its reach. Cores stay put, and only you can take one.
  //
  // Each black hole has a slot, by which its accretion disk's particles know it. Slots are freed as rivals are
  // swallowed or let go and as cells of the universe are dropped, and new black holes take them.

  // Every black hole shows which side of you it's on. Its photon ring is tinted, and near you it gets a ring:
  // solid red at how close you can get to it if it outweighs you, dashed blue around it if you outweigh it.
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
  const DANGER_COLOR = new THREE.Color(RINGS.heavier);
  const PREY_COLOR = new THREE.Color(RINGS.lighter);
  const reachRing = new THREE.Mesh(ringGeometry, ringMaterial('#cfe0ff'));
  reachRing.visible = false;
  scene.add(reachRing);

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
        rings[slot] = new THREE.Mesh(ringGeometry, ringMaterial(DANGER_COLOR));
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

  // A rival `name` weighing `mass` at (x, z), feeding on `galaxy`. Null if there's no slot for it.
  function spawnRival(name, mass, x, z, galaxy, key) {
    const rival = createHole('rival', name, mass, { key });
    if (!addHole(rival)) return null;
    rival.position.set(x, 0, z);
    rival.ai = { mode: 'feed', galaxy, timer: -20 * Math.random(), rest: 0 }; // staggered, so they don't all move on at once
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
          const { mass } = delta.core;
          Object.assign(core, { mass, shadow: shadowOf(mass), size: shadowOf(mass) });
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
      if (record.core) delta.core = { gone: record.core.state === 'gone', mass: record.core.mass };
    },
    onDrop(record) {
      if (record.core && slots[record.core.index] === record.core) removeHole(record.core);
      record.core = null;
    },
  });

  // A galaxy record by key: the opening's, or a cell's while the streamer has it.
  const galaxyByKey = (key) => openingByKey.get(key) ?? streamer.records.get(key) ?? null;

  const stats = { time: 0, stars: 0, cores: 0, rivals: 0, peakMass: START_MASS, band: -1, reached: OPENING_TITLE };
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

  const composer = new EffectComposer(renderer);
  composer.addPass(new RenderPass(scene, camera));

  const lensPass = new ShaderPass(
    new THREE.ShaderMaterial({
      vertexShader: passVertexShader,
      fragmentShader: lensFragmentShader,
      uniforms: {
        tDiffuse: { value: null },
        uLenses: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Vector4()) },
        uTints: { value: Array.from({ length: MAX_LENSES }, () => new THREE.Color()) },
        uLensCount: { value: 0 },
        uAspect: { value: 1 },
        uPixel: { value: 0.001 },
      },
    }),
  );
  composer.addPass(lensPass);

  const bloomPass = new UnrealBloomPass(drawSize.clone(), 0.75, 0.4, 0.55);
  composer.addPass(bloomPass);
  // The bloom can run at a share of the draw size (the Video tab's preset). Each halving blurs one mip fewer, and
  // each mip takes the weight of the one a level wider than it, since at half size mip i is as wide on screen as
  // mip i + 1 at full size. The mips left out are tinted black, as the composite shader always reads all five.
  const bloomMips = bloomPass.nMips;
  const bloomFactors = [...bloomPass.compositeMaterial.uniforms.bloomFactors.value];
  const setBloomSize = bloomPass.setSize.bind(bloomPass);
  let bloomScale = 1;
  bloomPass.setSize = (width, height) => setBloomSize(Math.max(1, width * bloomScale), Math.max(1, height * bloomScale));
  function sizeBloom(scale) {
    bloomScale = scale;
    const skip = Math.round(Math.log2(1 / scale));
    bloomPass.nMips = bloomMips - skip;
    bloomPass.compositeMaterial.uniforms.bloomFactors.value = bloomFactors.map((_, i) => bloomFactors[i + skip] ?? 0);
    bloomPass.bloomTintColors.forEach((tint, i) => tint.setScalar(i < bloomPass.nMips ? 1 : 0));
    bloomPass.setSize(drawSize.x * pixelRatio, drawSize.y * pixelRatio);
  }
  let lensCap = MAX_LENSES; // how many black holes the lens pass draws (the Video tab's preset)
  const outputPass = new OutputPass();
  composer.addPass(outputPass);

  // Follows the renderer's size and pixel ratio, whoever changed them: the host on a resize, the Video tab, or
  // a move to a screen of another density. Points and ring widths are in screen pixels, so they follow the ratio.
  function fitToRenderer() {
    const ratio = renderer.getPixelRatio();
    const { x, y } = drawSize;
    renderer.getSize(drawSize);
    if (ratio === pixelRatio && x === drawSize.x && y === drawSize.y) return;
    pixelRatio = ratio;
    composer.setPixelRatio(ratio);
    composer.setSize(drawSize.x, drawSize.y);
    fieldUniforms.uSize.value = STAR_SIZE * ratio;
    disk.points.material.uniforms.uSize.value = STAR_SIZE * ratio;
    jets.points.material.uniforms.uSize.value = STAR_SIZE * ratio;
    for (const ring of [reachRing, ...rings]) if (ring) ring.material.uniforms.uWidth.value = RINGS.width * ratio;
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
  // Real seconds the look key (Tab, or a touch held on the mass readout) has been held, or 0 while it isn't. For now
  // it only shows the HUD's labels and the compass; the map planned in docs/improvements.md would take over from a
  // longer hold.
  let lookHeld = 0;

  function onKeyDown(event) {
    if (!HANDLED_KEYS.has(event.code)) return;
    if (event.code === 'Escape' && settings.isOpen) return; // the menu closes instead
    // Tab still moves focus around the menu, and the end card's buttons.
    if (KEYS.look.includes(event.code) && (settings.isOpen || player.state !== 'alive')) return;
    event.preventDefault();
    pressed.add(event.code);
    if (event.repeat) return;
    if (KEYS.retry.includes(event.code)) {
      if (player.state === 'alive') retryHeld = 0;
      else retry();
    }
    if (KEYS.mute.includes(event.code)) audio.toggleMute();
    if (KEYS.pause.includes(event.code)) paused = !paused;
  }
  const onKeyUp = (event) => {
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
    onBloom: (on) => (bloomPass.enabled = on),
    onPreset: ({ stars, bloom, lenses }) => {
      fieldUniforms.uDensity.value = stars;
      lensCap = Math.min(lenses, MAX_LENSES);
      sizeBloom(bloom);
    },
  });

  const pointer = createPointer({ camera, controls, element: renderer.domElement, settings, lookElement: hud.lookElement });

  // On phones: a buzz in your hand for what happens near you (in the Touch tab), and the screen kept awake while
  // you play, since steering by tilt never touches it.
  const haptics = createHaptics({ settings, page: pointer.page });
  const wakeLock = createWakeLock();

  const hints = createHints({ controls });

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
        shadow: shadowOf(hole.startMass),
        size: shadowOf(hole.startMass),
        state: 'alive',
        eater: null,
        feedRate: 0,
        appetite: 0,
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
    Object.assign(stats, { time: 0, stars: 0, cores: 0, rivals: 0, peakMass: START_MASS, band: -1, reached: OPENING_TITLE });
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
  const SAVED = ['mass', 'shadow', 'size', 'state', 'fallFrom', 'feedRate', 'appetite', 'edible', 'cuedAt'];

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
      view: new THREE.Vector3().subVectors(camera.position, controls.target),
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
    hud.hideOverlay();
    hints.reset();
    pointer.recentre();
    compassTarget = null;
    compassDue = 0;
    hunger = 0;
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
    victim.state = 'gone';
    victim.size = 0;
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
      stats.reached = BANDS[band].title;
      hud.notePlace(BANDS[band].title, true);
    }
    const enter = (galaxy) => {
      if (visited.has(galaxy.key) || !galaxy.field || galaxy.field.fade < 1) return;
      if (planarDistance(galaxy, player.position) > galaxy.radius) return;
      visited.add(galaxy.key);
      hud.notePlace(galaxy.name);
    };
    for (const galaxy of opening) enter(galaxy);
    for (const galaxy of streamer.records.values()) enter(galaxy);
  }

  // --- Capture ------------------------------------------------------------------

  const spot = new THREE.Vector3();
  const warpers = []; // roaming black holes, in the order their warps are applied

  // The vertex shader's gravity warps, for one point (mutated in place).
  function warpAll(point) {
    for (const hole of warpers) warpToward(point, hole.position, REACH * hole.size);
  }

  // Moves a star from its field into `hole`'s accretion disk, starting from where the warps drew it.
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
    disk.add(spot, vx, vz, hole, field.colors, k, scale, field.masses[i]);

    field.alive[i] = 0;
    field.remaining--;
    field.dirtyMin = Math.min(field.dirtyMin, i);
    field.dirtyMax = Math.max(field.dirtyMax, i);
  }

  function captureNearby() {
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
  }

  // --- Movement -----------------------------------------------------------------

  const up = new THREE.Vector3(0, 1, 0);
  const forward = new THREE.Vector3();
  const right = new THREE.Vector3();
  const aim = new THREE.Vector3();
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

  // --- Rivals -------------------------------------------------------------------

  // The galaxy a rival should feed on next: plenty of stars left, about its size, not too far away. Any galaxy
  // record will do: the opening's, or a cell's whose stars have arrived. With none that suits, it stays where it
  // is, if that's still there.
  function pickGalaxy(rival) {
    const current = rival.ai.galaxy?.dropped ? null : rival.ai.galaxy;
    let best = current;
    let bestScore = 0;
    const consider = (galaxy) => {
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
    };
    for (const galaxy of opening) consider(galaxy);
    for (const galaxy of streamer.records.values()) consider(galaxy);
    return best;
  }

  // --- Compass ------------------------------------------------------------------

  // The galaxy or structure the compass points you toward, chosen now and then by chooseCompass().
  let compassTarget = null;
  let compassDue = 0; // real seconds until it's chosen again
  // Game seconds your appetite has been under COMPASS.hungry, back to 0 once it tops COMPASS.fed. The compass shows
  // from COMPASS.starve on, so it only turns up when you've run out of things to eat.
  let hunger = 0;

  // How well a galaxy that expects you to arrive weighing `fit` times your mass suits you: 1 when it's your size,
  // half when it's a tier and a half smaller or bigger.
  const suitOf = (fit) => 1 / (1 + (Math.log(fit) / Math.log(4)) ** 2);

  // Where you should head to feed, much as pickGalaxy() judges it for a rival, but without the randomness and with
  // the one already chosen favoured (COMPASS.stick). If you're inside one that would do, it's that one, and the
  // compass hides. Null if nothing near suits you.
  function chooseCompass() {
    const current = compassTarget?.dropped ? null : compassTarget;
    let best = null;
    let bestScore = 0;
    let home = null;
    let homeScore = 0;
    const consider = (galaxy) => {
      const { field } = galaxy;
      if (!field || field.fade === 0) return;
      const left = field.remaining / field.count;
      const fit = arrivalMass(galaxy.radius) / player.mass;
      if (left < COMPASS.left || fit < COMPASS.fit[0] || fit > COMPASS.fit[1]) return;
      const distance = planarDistance(galaxy, player.position);
      const stay = galaxy === current ? COMPASS.stick : 1;
      const score = ((left * suitOf(fit) * galaxy.radius) / (distance + galaxy.radius)) * stay;
      if (distance < galaxy.radius && score > homeScore) {
        homeScore = score;
        home = galaxy;
      }
      if (score > bestScore) {
        bestScore = score;
        best = galaxy;
      }
    };
    for (const galaxy of opening) consider(galaxy);
    for (const galaxy of streamer.records.values()) consider(galaxy);
    compassTarget = home ?? best;
  }

  // The compass's target for the HUD, or null while it should hide: you aren't alive, or you're inside it.
  function compassShown() {
    if (player.state !== 'alive' || !compassTarget || compassTarget.dropped) return null;
    return planarDistance(compassTarget, player.position) < compassTarget.radius ? null : compassTarget;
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

  // --- Rendering helpers --------------------------------------------------------

  const PHOTON = { you: new THREE.Color(TINTS.you), heavier: new THREE.Color(TINTS.heavier), lighter: new THREE.Color(TINTS.lighter) };

  // The color `hole`'s photon ring is heading for: which side of you it's on, or neutral once you're gone.
  function tintOf(hole) {
    if (hole === player || player.state !== 'alive') return PHOTON.you;
    return hole.edible ? PHOTON.lighter : PHOTON.heavier;
  }

  const lenses = lensPass.uniforms.uLenses.value;
  const tints = lensPass.uniforms.uTints.value;
  const tanHalfFov = () => Math.tan(THREE.MathUtils.degToRad(camera.fov) / 2);
  // The black holes this frame that are big enough on screen to bend light.
  const candidates = Array.from({ length: MAX_HOLES }, () => ({ u: 0, v: 0, radius: 0, brightness: 0, tint: null }));
  let candidateCount = 0;

  // The smallest radius a ring at `position` can have and still be RINGS.minPixels across on screen.
  function leastRingRadius(position) {
    const depth = -projected.copy(position).applyMatrix4(camera.matrixWorldInverse).z;
    return depth > camera.near ? (2 * RINGS.minPixels * depth * tanHalfFov()) / drawSize.y : 0;
  }

  // Notes a black hole for the lens pass, if it's big enough on screen to matter.
  function addLens(position, shadow, brightness, tint) {
    if (shadow <= 0) return;

    projected.copy(position).applyMatrix4(camera.matrixWorldInverse);
    const depth = -projected.z;
    if (depth <= camera.near) return;

    const radius = (0.5 * shadow) / (depth * tanHalfFov()); // fraction of screen height
    if (radius * drawSize.y < 0.4) return;

    projected.applyMatrix4(camera.projectionMatrix);
    const u = projected.x * 0.5 + 0.5;
    const v = projected.y * 0.5 + 0.5;
    const margin = radius * EINSTEIN * 14; // where its deflection fades out
    if (u < -margin / camera.aspect || u > 1 + margin / camera.aspect || v < -margin || v > 1 + margin) return;

    Object.assign(candidates[candidateCount++], { u, v, radius, brightness, tint });
  }

  // Hands the noted black holes to the lens pass: the biggest on screen, if there are more than it can draw.
  function writeLenses() {
    let chosen = candidates;
    if (candidateCount > lensCap) chosen = candidates.slice(0, candidateCount).sort((a, b) => b.radius - a.radius);
    const count = Math.min(candidateCount, lensCap);
    for (let i = 0; i < count; i++) {
      const { u, v, radius, brightness, tint } = chosen[i];
      tints[i].copy(tint);
      lenses[i].set(u, v, radius, brightness);
    }
    lensPass.uniforms.uLensCount.value = count;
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

  // For the smoke test, in development (and in previews): save a checkpoint now, and compare what a reload brings back. `describe()`
  // sums a checkpoint up in JSON, and `resumed` resolves with that of the game straight after it picked up the
  // last visit's checkpoint (before a frame has passed), or null if it didn't.
  const debug = PLAYTEST && {
    profiler,
    save: () => saveCheckpoint({ name: 'a test', article: false, kind: 'core' }).then(() => describe(checkpoint)),
    // What leave() stored as the page was last hidden, once it's stored, or null if it stored nothing.
    left: () => (left ? saves.load().then(() => describe(left)) : Promise.resolve(null)),
    // Whether a checkpoint could be saved now, and where you are stored on leaving, and the game time.
    safe: () => ({ safe, leavable, loaded, time: stats.time }),
    resumed: resumed.then((done) => (done ? describe(snapshot()) : null)),
    // The Video tab's preset: `quality('low')` picks one as the menu would, `quality()` says which it is.
    quality: (key) => (key ? graphics.pick(key) : graphics.preset),
    // Whether the screen's wake lock is held now.
    awake: () => wakeLock.held,
  };
  function describe({ fields, cosmos, holes, disk, stats, visited, won }) {
    const sum = (bytes) => bytes.reduce((total, byte, i) => (total + byte * (i + 1)) % 1000003, 0);
    return {
      fields: fields.map(({ eaten, remaining }) => [remaining, sum(eaten)]),
      cosmos: [...cosmos].map(([key, delta]) => [key, delta.fields.map((field) => field?.remaining ?? null), delta.core, delta.rival]).sort(),
      holes: holes
        .map((hole) => [hole.key, hole.state, +hole.mass.toPrecision(9), +hole.position.x.toPrecision(9), +hole.position.z.toPrecision(9)])
        .sort(),
      disk: [disk.count, sum(new Uint8Array(disk.positions.buffer, disk.positions.byteOffset, disk.positions.byteLength))],
      stats,
      visited: [...visited].sort(),
      won,
    };
  }

  // Every shader is compiled now, while the game loads. Otherwise the rings' would wait until the first one shows,
  // and on a phone compiling it stalls that frame, just as a black hole comes near. compile() includes hidden
  // objects. It's done with the composer's buffer bound, since the scene is drawn into that rather than the
  // screen, and the shaders for each differ.
  renderer.setRenderTarget(composer.renderTarget1);
  renderer.compile(scene, camera);
  renderer.setRenderTarget(null);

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
      hud.setStatus(stopped && !settings.isOpen, retryHeld > 0 ? retryHeld / RETRY_HOLD : 0, fingers);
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
      for (const hole of roamers) if (hole.kind === 'rival' && hole.state === 'alive') think(hole, delta);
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
        compassDue -= frameDelta;
        if (compassDue <= 0 || compassTarget?.dropped) {
          chooseCompass();
          compassDue = COMPASS.every;
        }
      }
      profiler?.mark('fields');

      warpers.length = 0;
      for (const hole of roamers) if (hole.state === 'alive' && warpers.length < MAX_WARPS) warpers.push(hole);
      captureNearby();
      profiler?.mark('capture');

      // Feeding: rivals keep only part of what they swallow.
      const absorbed = disk.update(delta, slots);
      for (const hole of holes) {
        const mass = absorbed.mass[hole.index];
        hole.mass += mass * (hole.kind === 'rival' ? RIVAL_APPETITE : 1);
        hole.feedRate = damp(hole.feedRate, mass / Math.max(delta, 1e-4), 3, delta);
        const roaming = hole.state === 'alive' && hole.kind !== 'core';
        hole.appetite = roaming ? clamp(hole.feedRate / hole.mass / FULL_FEED, 0, 1) : 0;
      }
      if (player.state !== 'alive' || player.appetite > COMPASS.fed) hunger = 0;
      else if (player.appetite < COMPASS.hungry) hunger += delta;
      if (player.state === 'alive') {
        // Hawking radiation, plus the cost of boosting.
        player.mass *= Math.exp(-(HAWKING + (player.boosting ? BOOST_COST : 0)) * delta);
        stats.stars += absorbed.count[player.index];
        stats.peakMass = Math.max(stats.peakMass, player.mass);
      }
      profiler?.mark('disk');
      for (const hole of holes) if (hole.state === 'alive' && hole.kind !== 'core') jets.emit(hole, delta);
      jets.update(delta);
      profiler?.mark('jets');

      // Who outweighs whom, and how close you are to anything heavier. Photon rings take on the tint of their
      // side of you, and near you each black hole gets a ring: red at the danger radius of anything heavier,
      // dashed blue around anything lighter. A hint lights up the black hole it's explaining (last frame's,
      // which is close enough).
      let danger = 0;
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
          if (alive) danger = Math.max(danger, (radius / Math.max(distance, 1e-6)) ** 2);
        }
        const lit = hint?.hole === hole ? hint.glow : 0;
        opacity = Math.max(opacity, lit, hole.flash);

        const { ring } = hole;
        ring.visible = alive && playing && opacity > 0;
        if (!ring.visible) continue;
        ring.position.copy(hole.position);
        ring.scale.setScalar(Math.max(radius, leastRingRadius(hole.position)) * (1 + (calm ? 0 : 0.25) * hole.flash));
        const { uniforms } = ring.material;
        uniforms.uColor.value.copy(edible ? PREY_COLOR : DANGER_COLOR);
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

      // A checkpoint for what you last swallowed, once nothing heavier is close and nothing is hunting you.
      // Leaving stores where you are by a looser rule, since the next visit starts paused (see leave()).
      const hunted = roamers.some((hole) => hole.kind === 'rival' && hole.state === 'alive' && hole.ai.mode === 'hunt');
      safe = playing && !hunted && danger < 1 / CHECKPOINT.safe ** 2;
      leavable = playing && !hunted && danger < 1 / CHECKPOINT.leaveSafe ** 2;
      if (pending && safe) saveCheckpoint(pending);
      profiler?.mark('rings');

      // --- Camera: follow, and zoom out as you grow (keeping the user's orbit and zoom) ---
      const focus = player.state === 'gone' ? survivorOf(player) : player;
      const viewTarget = REACH * survivorOf(player).shadow;
      const nextScale = damp(cameraScale, viewTarget, 2, delta);
      offset.subVectors(camera.position, controls.target).multiplyScalar(nextScale / cameraScale);
      cameraScale = nextScale;
      controls.target.copy(focus.position);
      camera.position.copy(focus.position).add(offset);
      controls.minDistance = cameraScale * 2.5;
      controls.maxDistance = cameraScale * 40;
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
      fieldUniforms.uWarpCount.value = warpers.length;
      warpers.forEach((hole, i) => fieldUniforms.uWarps.value[i].set(hole.position.x, hole.position.y, hole.position.z, REACH * hole.size));

      candidateCount = 0;
      lensPass.uniforms.uAspect.value = camera.aspect;
      lensPass.uniforms.uPixel.value = 1 / (drawSize.y * pixelRatio);
      for (const hole of holes) {
        if (hole.state === 'gone') continue;
        const brightness = hole.kind === 'core' ? 0.35 : (hole === player ? 0.5 : 0.4) + 2 * hole.appetite;
        addLens(hole.position, hole.size, brightness, hole.tint);
      }
      writeLenses();
      profiler?.mark('camera');

      if (player.state !== 'alive') danger = 0;
      const look = isDown(KEYS.look) || pointer.looking;
      lookHeld = look ? lookHeld + realDelta : 0;
      hud.update({ camera, player, holes, danger, compass: compassShown(), starving: hunger >= COMPASS.starve, look });
      profiler?.mark('hud');
      timeScale = hints.update(frameDelta, { camera, player, holes, touch: pointer.mode });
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
      composer.render(delta);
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
      settings.dispose();
      lensPass.dispose();
      bloomPass.dispose();
      outputPass.dispose();
      composer.dispose();
      disposeObject(scene);
    },
  };
}
