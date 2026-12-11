// Every gameplay and rendering constant in one place. docs/tuning.md explains how they relate.

// --- Scale ------------------------------------------------------------------------
//
// A black hole of mass M has a shadow of radius SHADOW_SIZE · ∛M, where matter disappears, and captures
// anything within REACH shadow radii of it. Speed, camera distance and the accretion disk are all measured
// in shadow radii, so the game plays the same at every size; only the universe around you changes scale.
//
// Galaxies come in tiers, each TIER_GROWTH times wider than the last. A galaxy of radius G expects you to
// arrive weighing (G / 4)³, which reaches a tenth of the way across it. Its core weighs a bit more than that,
// so you have to eat about a third of the stars before you can take the core, and eating everything leaves
// you about the right size for the next tier.

export const SHADOW_SIZE = 0.08;
export const REACH = 5;
export const START_MASS = 1;
export const TIER_GROWTH = 1.6;
export const CORE_MASS = 1.4; // × arrival mass
export const STARS_MASS = 1.4; // × arrival mass, shared between all of a galaxy's stars

// A star gives its eater no more than it would in a galaxy that expects STAR_CAP times the eater's mass. Each field
// knows its stars' `share`: what one is worth as a share of what its place expects you to arrive weighing. So a
// galaxy up to STAR_CAP times your size feeds you in full, and stars from further ahead are worth no more than
// those, which keeps skipping ahead along a big galaxy's rim from beating the galaxies your size.
export const STAR_CAP = 3;
export const starWorth = (mass, share, eaterMass) => Math.min(mass, STAR_CAP * share * eaterMass);

export const shadowOf = (mass) => SHADOW_SIZE * Math.cbrt(mass);
export const arrivalMass = (galaxyRadius) => (galaxyRadius / 4) ** 3;
// Tiers as numbers: a tier-t galaxy has radius 4 · TIER_GROWTH^t, and expects you to arrive weighing TIER_GROWTH^3t.
export const radiusOf = (tier) => 4 * TIER_GROWTH ** tier;
export const tierOf = (radius) => Math.log(radius / 4) / Math.log(TIER_GROWTH);
export const massTier = (mass) => Math.log(Math.max(mass, 1e-9)) / (3 * Math.log(TIER_GROWTH));

// --- Movement and gravity (in shadow radii, so they scale with the black hole) ----

export const THRUST = 30; // acceleration, shadow radii / s²
export const DRAG = 2; // 1/s, so top speed is THRUST / DRAG = 15 shadow radii per second
export const BOOST = 1.8;
// You lose mass all the time: the drain costs DRAIN of your mass per second, and boosting burns BOOST_COST more,
// out of your spin first (see SPIN) and your mass once that's gone. Both are shares of your mass, so they feel the
// same at every size. The drain is a game rule with no real counterpart: real supermassive black holes are colder
// than the cosmic microwave background, so it's never called Hawking radiation.
export const DRAIN = 0.003;
export const BOOST_COST = 0.015;
// Every black hole pulls with PULL · S³ / d², where S is its shadow radius (so the pull is proportional to
// its mass). Against a black hole your own size, that beats your thrust inside 2.5 S: the point of no return.
export const PULL = 187;
export const CAMERA_DISTANCE = 8; // in reach radii
export const CAMERA_FARTHEST = 40; // in reach radii: as far as you can zoom out yourself (the map goes further)
export const CAMERA_ELEVATION = 0.9; // radians above the galactic plane

// --- Checkpoints ------------------------------------------------------------------
//
// Every core or rival you swallow saves a checkpoint, which Retry (R) goes back to. It waits until it's safe:
// nothing heavier within `safe` of its danger radii, and no rival hunting you. So a retry never starts you
// somewhere you can't get away from.
//
// Hiding or closing the page also stores where you are for the next visit, by a looser rule: nothing heavier
// within `leaveSafe` of its danger radii, and no rival hunting you. The next visit starts paused there. It isn't
// stored again within `leaveGap` seconds of game time of the last thing stored.
export const CHECKPOINT = { safe: 8, leaveSafe: 2, leaveGap: 2 };

// --- Rivals -----------------------------------------------------------------------

// Other roaming black holes, named for mythical devourers of suns:
// [name, home galaxy, mass as a share of what that galaxy expects you to arrive with].
export const RIVALS = [
  ['Sköll', 'Sextans Dwarf', 0.55],
  ['Hati', 'Small Magellanic Cloud', 0.65],
  ['Apep', 'Triangulum', 0.7],
  ['Charybdis', 'Whirlpool', 0.7],
  ['Fenrir', 'Andromeda', 0.5],
  ['Rahu', 'Condor', 0.6],
  ['Bakunawa', 'IC 1101', 0.5],
];
export const RIVAL_APPETITE = 0.3; // rivals keep this share of the stars they swallow; you keep all of it
export const RIVAL_PACE = { feed: 0.6, travel: 0.85, hunt: 1, flee: 1 }; // thrust, as a share of yours unboosted
export const FEED_TIME = 40; // seconds a rival feeds on one galaxy before moving on
// A rival hunts you when you weigh between HUNT_PREY of its mass and 90% of it: anything smaller isn't worth
// the chase, and it means a hunter is never more than ∛4 ≈ 1.6× your size, so boosting can always outrun it.
export const HUNT_PREY = 0.25;
export const HUNT_RANGE = 9; // it notices you within this many of its reach radii…
export const HUNT_GIVE_UP = 16; // …gives up beyond this many…
export const HUNT_TIME = 12; // …or after this many seconds, then rests before hunting again
export const HUNT_REST = 10;
export const FLEE_RANGE = 8; // rivals run from a heavier you within this many of your reach radii

// --- Accretion --------------------------------------------------------------------

export const DISK_CAPACITY = 32768;
export const CAPTURES_PER_FRAME = 1500;
export const ORBIT_SPEED = 4; // angular speed at the shadow's edge (rad/s), falling off as r^-1.5 like a Kepler orbit
export const INFLOW = 0.35; // inward speed per unit of radius (1/s)…
export const INFLOW_MIN = 0.4; // …plus this many shadow radii per second, so matter doesn't hover outside the shadow
export const SETTLE = 4; // how quickly captured matter settles into the flow (1/s)
// Doppler beaming: disk matter orbits at `speed` of the speed of light at the shadow's edge, slower further out (as
// r^-0.5, like the orbit), and is drawn brighter by the Doppler factor cubed where it moves toward the camera,
// dimmer where it moves away (up to `most` times as bright), and its color is shifted by `shift` per doubling of that
// factor (bluer coming, redder going). So the side of every disk turning toward you is the bright one, the more so
// the more edge-on you see it.
export const BEAMING = { speed: 0.35, most: 3, shift: 0.25 };

export const JET_CAPACITY = 4096;
export const JET_SPEED = 12; // shadow radii per second
export const JET_LIFE = 0.8; // seconds
export const FULL_FEED = 0.04; // growing 4% per second counts as feeding flat out: brightest ring, strongest jets
// The Eddington limit: FULL_FEED is also as fast as any black hole can feed. Each one may take in FULL_FEED of its
// mass per second, and can save up `store` seconds of that while it feeds slower. Matter reaching its shadow past
// that is blown back out as a wind: flung outward at `speed` shadow radii per second (give or take `spread` of
// it, and `lift` of it up or down), slowed by `drag` (1/s) for `life` seconds (give or take `spread` of that too),
// then it falls back into the disk. While it flies, any other roaming black hole whose reach it crosses takes it.
// Matter coming back from the wind starts falling in at `fall` of the disk's usual inflow, turning 1 + `swirl` times
// as fast as the disk would there, and eases into the flow over `settle` seconds, so it swirls back in rather than
// dropping straight down.
export const EDDINGTON = { store: 0.5, speed: 14, spread: 0.4, lift: 0.15, drag: 1.2, life: 2.5, fall: 0.15, swirl: 3, settle: 3 };
// Tidal disruption. A star is torn apart where the black hole's tide beats its own gravity, (hills / M)^⅔ shadow
// radii out for a sun-like star: further out than the shadow below the Hills mass `hills` (10⁸ M☉, between the
// Whirlpool's tier and the Milky Way's), inside it above, where stars cross it whole. Spin raises the Hills mass, up to
// `spun` times as heavy for a hole spinning flat out (spin 1). A star torn apart flares, `flare` times as bright and
// bluer, fading over `fade` seconds, and from then on is drawn as a stream along the way it moves, as long as `arc`
// radians of its orbit at most, growing over `grow` seconds, and at most `most` pixels. Streams shorten from the edge
// of its black hole's reach to nothing at `fadeOut` times that, so matter coming back from the wind is drawn as dots.
export const TIDE = { hills: 100, spun: 7, flare: 3, fade: 0.5, arc: 0.45, grow: 1.2, most: 48, fadeOut: 1.4 };
export const hillsMass = (spin = 0) => TIDE.hills * (1 + (TIDE.spun - 1) * spin);
// Where a black hole of `mass` tears sun-like stars apart, in its shadow radii (under 1: they cross its shadow whole).
export const tidalRadius = (mass, spin = 0) => (hillsMass(spin) / mass) ** (2 / 3);

// Spin, from 0 to SPIN.most (the most matter falling in can spin a black hole up to). Feeding spins a black hole up:
// matter worth `share` of its mass takes it 1 − e^(−gain · share) of the way to `most` (spinUp() in holes.js), so a
// tier's growth from no spin leaves it at about 0.88. Spin makes what it swallows worth up to 1 + `worth` times as much
// (spinWorth()), as a spinning hole turns more of it into light; drives its jets up to 1 + `jets` times as fast, by
// spin² (the Blandford–Znajek power goes as spin²); and raises the Hills mass (hillsMass()). Boosting burns the spin's
// own energy, spinEnergy() of the mass (29% at spin 1), before any mass (spendSpin()). A merger mixes the two spins by
// mass, then scatters the result toward a random spin in `scatter`, the more the closer the masses (mergedSpin()).
// Cores and rivals start with a spin in `cores` or `rivals`, from their key; you start with none.
// In the lens pass a spinning hole's shadow is cut flat on the side turning toward you, up to `flatten` of its radius
// in, and shifted `shift` of its radius the other way, and its photon ring is up to 1 ± `beam` as bright on the side
// turning toward you and away, each by spin and by how edge-on it's seen.
export const SPIN = {
  most: 0.998,
  gain: 1.5,
  worth: 0.25,
  jets: 1,
  scatter: [0.3, 0.9],
  cores: [0.3, 0.95],
  rivals: [0.1, 0.7],
  flatten: 0.4,
  shift: 0.15,
  beam: 0.8,
};
export const spinWorth = (spin) => 1 + SPIN.worth * spin;
// The share of a black hole's mass that's the energy of its spin: 1 − √((1 + √(1 − spin²)) / 2), from its
// irreducible mass. 29% at spin 1, 13% at 0.85, 3% at 0.5. spinOfEnergy() is the other way round.
export const spinEnergy = (spin) => 1 - Math.sqrt((1 + Math.sqrt(Math.max(0, 1 - spin * spin))) / 2);
export const spinOfEnergy = (energy) => {
  const left = 2 * (1 - energy) ** 2 - 1; // √(1 − spin²)
  return Math.sqrt(Math.max(0, 1 - Math.min(1, Math.max(0, left)) ** 2));
};

// Stars near a roaming black hole are drawn pulled in and swirled around it. The vertex shader does it, and
// warpToward() repeats it on the CPU so a captured star starts out exactly where it was drawn.
export const WARP = { outer: 2.2, shrink: 0.25, twist: 0.5, flatten: 0.5 };
export const MAX_WARPS = 8;

export const STAR_SIZE = 14; // point size scale, multiplied by the device pixel ratio
export const MAX_LENSES = 32;
export const EINSTEIN = 1.3; // Einstein-ring radius, in shadow radii

// --- Mergers ----------------------------------------------------------------------
//
// Two black holes merging ring out gravitational waves: a chirp, and a ripple that runs out across the screen from
// where they met (in the lens pass, not the warp). The ripple's front leaves at `speed` of the merged hole's shadow
// radii per second, `width` of them wide, and bends the image by up to `bend` of that width, with a faint sheen on its
// crests (`sheen` at full strength) so it shows against empty space, fading out over `life` seconds of game time.
// At most MAX_RIPPLES ripple at once; a new one takes the oldest's place.
//
// How strong a merger is goes by its masses (mergerStrength()): 1 for equal masses, falling toward `floor` for a
// much smaller one. It's heard and seen the less the further it is from you (heardFrom()): half as loud at `hear`
// of your reach radii away. Under `quiet` of full strength it isn't played or drawn at all.
export const MAX_RIPPLES = 4;
export const MERGER = { speed: 20, width: 3, bend: 0.5, sheen: 0.015, life: 2, floor: 0.35, hear: 12, quiet: 0.03 };
// 4·m1·m2 / (m1 + m2)²: the symmetric mass ratio, scaled so equal masses give 1, which is how gravitational wave
// strength goes with the masses.
export const mergerStrength = (a, b) => MERGER.floor + (1 - MERGER.floor) * ((4 * a * b) / Math.max((a + b) ** 2, 1e-30));
export const heardFrom = (distance, shadow) => 1 / (1 + (distance / (MERGER.hear * REACH * Math.max(shadow, 1e-9))) ** 2);

// The gravitational waves carry momentum away unevenly, so a merged hole that roams is kicked, in a random direction on
// the plane, at kickSpeed() of its own shadow radii per second: KICK for equal masses, falling as the square of the
// symmetric mass ratio (4·m1·m2 / (m1 + m2)², as for mergerStrength()), so a small meal barely moves it. Drag alone
// stops a kick within kickSpeed() / DRAG shadow radii, 30 for equal masses. Cores don't move, so they aren't kicked.
export const KICK = 60;
export const kickSpeed = (a, b) => KICK * ((4 * a * b) / Math.max((a + b) ** 2, 1e-30)) ** 2;

// --- Who outweighs whom -----------------------------------------------------------
//
// Every black hole shows whether it outweighs you, in the world rather than the HUD. Its photon ring takes a
// tint, while yours stays `you`. Near you it also gets a ring: solid at its danger radius if it's heavier, dashed
// at `RINGS.prey` shadow radii if it's lighter. Both colors run by how its mass compares with yours, from `lighter`
// (blue) at `RINGS.blend[0]` times your mass or less, through `tie` (violet) at a tie, to `heavier` (red) at
// `RINGS.blend[1]` times or more, in even steps of log mass (sideOf() in holes.js).
export const TINTS = { you: '#ffddad', heavier: '#ff6a50', tie: '#c49cff', lighter: '#9ad8ff' };
export const RINGS = {
  heavier: '#ff4040',
  tie: '#b060ff',
  lighter: '#5ee7ff',
  blend: [0.5, 2],
  prey: 2.5, // shadow radii from a lighter black hole's centre
  dashes: 24,
  floor: 0.3, // a prey ring's opacity, and the least a danger ring fades to…
  range: [16, 32], // …until it's this far from you, in your reach radii, where rings fade out
  minPixels: 12, // a ring is never drawn smaller than this radius on screen…
  width: 1.5, // …or thinner than this many pixels
};
// When a black hole near you changes sides (you outgrow it, or it outgrows you), its ring flares for `flash`
// seconds and a tone rises or falls. The same black hole won't do it again for `cooldown` seconds of game time,
// so two holes trading places at a tie don't keep chiming.
export const SIDE_CHANGE = { flash: 1.2, cooldown: 4 };

// --- Navigation -------------------------------------------------------------------
//
// Out in open space, a compass at the screen edge points to the galaxy or structure most worth heading for, chosen
// every `every` real seconds. It must have `left` of its stars still there (rivals use the same share), and suit
// your mass: what it expects you to arrive weighing is between `fit[0]` and `fit[1]` times what you weigh, so not
// long outgrown, nor more than a tier beyond you (past STAR_CAP its stars are worth less to you). Among those, the
// score favours plenty left, a close fit and a short trip, and the one it already points at scores `stick` times
// higher, so it doesn't flicker between two. Inside a galaxy it would choose, the compass hides. Distances on it and
// the edge arrows are in seconds at your unboosted top speed (THRUST / DRAG shadow radii per second), so they read
// the same at every scale.
//
// It's chosen all the time, but only shown once you've been starving: your appetite (the feeding meter, 0–1) under
// `hungry` for `starve` seconds of game time. It goes again once your appetite tops `fed`.
export const COMPASS = { left: 0.25, fit: [0.2, 4], stick: 1.5, every: 0.5, hungry: 0.08, fed: 0.2, starve: 8 };
// The names and times beside the compass and the edge arrows show while the look key is held (KEYS.look, or a touch
// held on the mass readout for `press` seconds), and on their own for `flash` seconds the first time each thing
// they name comes up.
export const LABELS = { press: 0.3, flash: 2 };
// Holding the look key for `hold` real seconds more opens the map: the camera rises to `elevation` radians over the
// plane and pulls out to `distance` of your reach radii, easing there at `rate` per second, while game time slows to
// `slow` over `ease` real seconds. From there a wide screen shows out to just short of the 100 reach radii the cells
// around you are built to. Names show over up to `names` galaxies, structures and rivals at least `least` pixels
// across on screen (a place's radius), and places with under COMPASS.left of their stars left are dimmed. Letting go
// glides the camera back to the angle and zoom you had. Two taps of the look key, each and the gap between them under
// `tap` seconds, glide it to CAMERA_ELEVATION and CAMERA_DISTANCE: the camera reset, after you've zoomed out.
export const MAP = { hold: 0.4, tap: 0.3, elevation: 1.3, distance: 90, rate: 4, slow: 0.1, ease: 0.4, names: 24, least: 6 };

// --- Universe ---------------------------------------------------------------------

export const PALETTES = [
  ['#ff7a3d', '#2a4bd4'],
  ['#ffcf70', '#7a3dd4'],
  ['#ff6fa8', '#2ab0d4'],
  ['#ffe3a3', '#3d6dff'],
  ['#ff9a5a', '#c42a8a'],
  ['#fff0c0', '#2a8fd4'],
  ['#ffb347', '#5b2ad4'],
];
export const NEBULA_COLORS = [
  ['#ff5fa2', '#7a5cff'],
  ['#3de0c8', '#2a6bff'],
  ['#9dff6a', '#2ad4a0'],
  ['#ff8a5c', '#ff3d7a'],
  ['#c08cff', '#4fd2ff'],
];

// The main path: each galaxy one tier bigger than the last, spiralling outward.
export const MAIN_PATH = [
  'Sextans Dwarf',
  'Small Magellanic Cloud',
  'Triangulum',
  'Whirlpool',
  'Sombrero',
  'Andromeda',
  'Condor',
  'IC 1101',
];
// Side trips: [name, tier, index of the main-path galaxy they sit near].
export const SIDE_TRIPS = [
  ['Pinwheel', 0.6, 1],
  ['Sunflower', 1.5, 2],
  ['Tadpole', 2.4, 2],
  ['Cartwheel', 2.6, 3],
  ['Milky Way', 3.4, 4],
  ['Black Eye', 4.3, 5],
  ['Centaurus A', 5.5, 6],
  ['Malin 1', 6.4, 7],
];

// Black holes that have names of their own, by the galaxy they sit in. Every other core is "the <galaxy> core".
export const CORE_NAMES = { 'Milky Way': 'Sagittarius A*', Andromeda: 'M31*' };

export const UNIVERSE_SEED = 1987; // the same universe on every visit

// --- Past the opening: the endless universe ---------------------------------------
//
// Beyond the hand-made galaxies above, the plane is tiled by rings of cells (cosmos.js). Ring n starts
// `span` × radiusOf(n) from the centre and is TIER_GROWTH times wider at its outer edge, so every ring holds the same
// `sectors` cells however big it is. Each cell holds one structure of tier n, or up to `shrink` tiers smaller,
// with `stars` particles; `rivalChance` of them start with a rival. Ring 7 starts at 537, just past the opening's
// edge (464), and IC 1101's ring-mates make the bridge out.
export const COSMOS = { firstRing: 7, span: 5, sectors: 7, shrink: 0.6, stars: 24000, rivalChance: 0.3 };

// Cells are built within `build` of your galaxy radii (radiusOf your tier) and dropped beyond `drop`. Everything,
// the opening included, fades out between `fade` tiers below yours, and fully faded cells are dropped too.
export const STREAM = { build: 10, drop: 14, fade: [-3.5, -2.5] };

// What you find at each scale: from tier `from` on, cells hold `kind`, under the heading `title`. Your mass lines up
// with the real thing: tier 10 is about the Milky Way's 1.3×10¹² M☉ (dark matter included), tier 15 a rich cluster
// like Virgo or Coma (1.5×10¹⁵), and tier 18 Laniakea (10¹⁷).
export const BANDS = [
  { from: 7, kind: 'galaxy', title: 'Giant galaxies' },
  { from: 12, kind: 'group', title: 'Galaxy groups' },
  { from: 14, kind: 'cluster', title: 'Galaxy clusters' },
  { from: 17, kind: 'supercluster', title: 'Superclusters' },
  { from: 20, kind: 'wall', title: 'Great walls' },
  { from: 28, kind: 'wall', title: 'Beyond the observable universe' },
];

// You win when you outweigh all the matter in the observable universe, about 10²³ M☉ (tier 27.8).
export const UNIVERSE_MASS = 1e17;

// Black holes alive at once: you, the rivals and every core nearby. Disk particles store their black hole's slot in
// a byte, so this can't go past 256.
export const MAX_HOLES = 128;

// --- Video ------------------------------------------------------------------------
//
// The Video tab's presets (graphics.js). Fill rate is what limits a phone, so each draws less:
// - `stars`: the share of every star field drawn, the same stars each time (picked by a hash of each star's
//   index in the field shader), with the rest brightened by 1 / stars so the fields glow as much overall. Only
//   drawing changes: star counts, the seeded streams and saves don't.
// - `bloom`: the bloom's size, as a share of the draw size. At half size it blurs one mip fewer, so its widest
//   glow stays about as wide on screen.
// - `lenses`: how many black holes the lens pass draws at most (the biggest on screen), up to MAX_LENSES.
// - `resolution`: the Resolution it sets (graphics.js), which you can change on its own afterwards.
// A first launch starts on `high` (`medium` on touch screens) and steps down from how fast the first seconds run.
export const QUALITY = {
  high: { stars: 1, bloom: 1, lenses: MAX_LENSES, resolution: 'sharp' },
  medium: { stars: 0.7, bloom: 1, lenses: 16, resolution: 'balanced' },
  low: { stars: 0.45, bloom: 0.5, lenses: 8, resolution: 'fast' },
};
// The Video tab's frame cap, for battery and heat, in frames a second.
export const FRAME_CAP = 30;

// --- Sound ------------------------------------------------------------------------
//
// Everything you hear is synthesised by audio.js; there are no sound files. The levels are gains, 0–1.
// `feeding` is the feeding sound you hear until you pick another in the settings menu: 'crackle', 'tuned',
// 'drone', 'rain', 'whoosh' or 'gulps' (see FEEDS in audio.js).
export const AUDIO = { master: 0.8, music: 0.5, ambience: 0.6, effects: 0.8, feeding: 'tuned' };

// --- Hints ------------------------------------------------------------------------
//
// There's no intro: hints.js teaches the game as you play. The controls come one at a time as looping
// gestures (drift, then boost, then look around), each `wait` seconds after the one before it is done, until
// you've drifted for `drift` seconds at full thrust, boosted for `boost` seconds and turned the camera through
// `look` radians. Whatever you've already done counts, so a lesson you don't need never shows.
//
// The look key's two lessons wait for the moment they help instead. Holding it for the map is shown while the compass
// is up because you're starving, and is done once you've opened the map. Tapping it twice to reset the camera is a
// quieter cue, shown after that while you've zoomed out past `zoom` times CAMERA_DISTANCE, and done once you've used
// it. Each shows once its moment has lasted `wait` seconds, and only while no control lesson is showing.
//
// A control lesson loops on a `period` of seconds (hints.css's --period, set from here). One that has looped `loops`
// times without you doing it gives up, fading out at the end of a loop, and the next comes on: not everyone wants
// to burn mass on a boost.
export const LESSONS = { wait: 1.5, drift: 1.2, boost: 0.8, look: 0.8, zoom: 2.5, period: 4.4, loops: 4 };
// The first time you near a black hole heavier than you (within `heavier` of its danger radii while closing
// in, or half that regardless) and the first time you near a lighter one (within `lighter` of your reach
// radii, on screen), time slows to `scale` while a label explains it. In real seconds: `ease` to slow down,
// `hold`, then `recover` back to full speed.
export const SLOW_MOTION = { scale: 0.04, ease: 0.3, hold: 3.5, recover: 0.8, heavier: 6, lighter: 6 };

// Mouse: steers toward the point under the cursor, with no push within `dead` of the black hole and full
// thrust from `full`, both as shares of the screen height. The touch mode 'follow' steers the same way.
export const POINTER = { dead: 0.03, full: 0.2 };
// Touch steers one of three ways, picked in the settings menu: 'joystick', 'follow' (head for the finger) or
// 'tilt'. This is the one you get until you pick another.
export const TOUCH_MODE = 'joystick';
// Joystick: centred where the finger lands, in CSS pixels. Full thrust at `radius`, boost past `boost` × radius.
export const STICK = { radius: 56, dead: 6, boost: 1.6 };
// Follow: boost by double-tapping and holding, the second touch landing within `gap` seconds of a first one
// that lasted under `tap` seconds.
export const DOUBLE_TAP = { tap: 0.3, gap: 0.3 };
// Tilt: in degrees from how you held the phone when you picked tilt or restarted. No push within `dead`, full
// thrust from `full`. Holding a finger down boosts.
export const TILT = { dead: 3, full: 18 };

// Haptics, on phones that can vibrate (haptics.js), in milliseconds. A swallow buzzes `swallow` (on, off, on),
// scaled from 0.4 to 1 by the meal's size as the devour sound is; a ring changing sides ticks once (`tick`) as it
// becomes prey and twice as it becomes a threat. Near something heavier a pulse beats with the danger growl:
// `pulse.length` long every `pulse.every` seconds, both from the first value at the faintest threat to the second
// at the worst. Nothing pulses below `pulse.least` of the threat.
export const HAPTICS = {
  swallow: [70, 50, 40],
  tick: 12,
  pulse: { least: 0.05, length: [10, 40], every: [1.2, 0.35] },
};

export const KEYS = {
  forward: ['KeyW', 'ArrowUp'],
  back: ['KeyS', 'ArrowDown'],
  left: ['KeyA', 'ArrowLeft'],
  right: ['KeyD', 'ArrowRight'],
  boost: ['ShiftLeft', 'ShiftRight'],
  retry: ['KeyR'], // back to the last checkpoint, or the start if there isn't one: held for RETRY_HOLD while alive
  mute: ['KeyM'],
  pause: ['KeyP', 'Escape'], // Escape closes the settings menu first, if it's open
  look: ['Tab'], // held: names and times beside the compass and the edge arrows, and the compass itself
};

// Seconds R has to be held to retry while you're still alive, so a stray press mid-game doesn't throw it away.
// Once you've been swallowed, a tap does it.
export const RETRY_HOLD = 0.8;

// --- Builds ------------------------------------------------------------------------
//
// A playtest build is one made for trying a change out: the dev server, or a pull request's preview (built with
// VITE_PLAYTEST=1, see .github/workflows/deploy.yml). It takes `?tier=N` and exposes `window.blackHole`.
export const PLAYTEST = import.meta.env.DEV || import.meta.env.VITE_PLAYTEST === '1';

// What the saves and settings are stored under, in IndexedDB and localStorage. A pull request's preview gets its
// own (VITE_STORAGE), since the previews share the published game's origin, so trying one out never touches the
// published game's checkpoint or settings.
export const STORAGE = import.meta.env.VITE_STORAGE || 'black-hole';
