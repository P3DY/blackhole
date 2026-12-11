# Tuning

All gameplay and rendering constants are in [`src/config.js`](../src/config.js), and each one has a short comment there. This page covers how the constants **depend on each other**: which ones you can change alone, and which need a matching change elsewhere to keep the game balanced.

S stands for a black hole's shadow radius throughout.

## Movement and gravity

| Constant | Default | Effect |
|----------|--------:|--------|
| `THRUST` | 30 | Acceleration in S/s². |
| `DRAG` | 2 | Linear drag in 1/s. **Top speed = `THRUST / DRAG`** = 15 S/s. |
| `BOOST` | 1.8 | Thrust multiplier while boosting (Shift, the right mouse button, or dragging past the joystick ring), for a boosted top speed of 27 S/s. |
| `DRAIN` | 0.003 | The drain: the share of your mass you lose every second, boosting or not (0.3%/s, so idling halves you in about 4 minutes). A game rule, not Hawking radiation (see [Spin](gameplay.md#spin)). |
| `BOOST_COST` | 0.015 | What boosting and pushing costs per second, as a share of your mass: out of your spin's energy first (`spendSpin()`), then your mass (1.8%/s in total with the drain). |
| `PULL` | 187 | Gravity strength, applied as `PULL · S³ / d²`. |
| `KICK` | 60 | A merger's kick to the merged hole, in its S/s, for equal masses. `kickSpeed()` scales it by (4m₁m₂/(m₁ + m₂)²)²: 0.79 of it at 1:2, 0.41 at 1:4, 0.11 at 1:10. Cores aren't kicked. |

The **point of no return** against a black hole your own size is `√(PULL / THRUST)` ≈ 2.5 S. Danger rings use the general form, `√(PULL · S_hole³ / (THRUST · S_you))`.

- Scale `PULL` and `THRUST` together to change how fast things feel while keeping the same escape distances.
- Raise `PULL` alone and the rings get bigger, so getting close to heavier holes becomes riskier.
- Change `DRAG` to make movement floatier (lower) or snappier (higher) without changing gravity.
- **A kick coasts `kickSpeed() / DRAG` S** on drag alone: 30 S for equal masses, six reach radii, about 18 S if you thrust against it. `test/merger.test.js` keeps the hardest past three reach radii, so it's felt, and within the radius of a galaxy you've just arrived at (50 S), and a 1:10 meal within your reach. Lower `DRAG` and kicks carry further. The square makes small meals barely matter; the real kick for holes that don't spin goes more like η²√(1 − 4η), which is zero at equal masses, but with spins the largest kicks come near equal masses (see [Kicks that follow spin](roadmap.md#physics-that-plays)).

## Size and scale

| Constant | Default | Effect |
|----------|--------:|--------|
| `SHADOW_SIZE` | 0.08 | Shadow radius of a mass-1 black hole, in world units. |
| `REACH` | 5 | Capture radius, in S. It also sets the warp radius, rival ranges and the camera distance. |
| `START_MASS` | 1 | Your starting mass. |
| `TIER_GROWTH` | 1.6 | How much wider each galaxy tier is than the one before. |
| `CORE_MASS` | 1.4 | A core's mass, as a multiple of its galaxy's arrival mass. |
| `STARS_MASS` | 1.4 | The combined mass of a galaxy's stars, as a multiple of its arrival mass. |
| `STAR_CAP` | 3 | A star gives at most what it would in a place expecting `STAR_CAP` × the eater's mass (`starWorth()`). |

These constants keep progression balanced across tiers:

- At arrival mass, **your reach is `SHADOW_SIZE · REACH / 4` of a galaxy's radius**, which is 10%. `arrivalMass()` uses `(G / 4)³` because galaxy radii start at 4. If you change `SHADOW_SIZE` or `REACH`, you change how big you are relative to each galaxy.
- **How many stars you must eat before you can take the core:** `(CORE_MASS − 1) / STARS_MASS` ≈ 29%.
- **What one full galaxy is worth:** `1 + STARS_MASS + CORE_MASS` ≈ 3.8× arrival. That should be close to **`TIER_GROWTH³`** ≈ 4.1×, the next tier's arrival mass. If you change `TIER_GROWTH`, rebalance `STARS_MASS` and `CORE_MASS` so the two stay close. Otherwise you'll arrive at the next galaxy too small (a grind) or too big (it's trivial).
- **`STAR_CAP` is how far ahead it pays to skip.** Per area, a galaxy's stars are worth about `STARS_MASS · arrival / G²`, which grows with its radius *G*, so without a cap the biggest galaxy within reach always fed you best. With it, the best is one expecting `STAR_CAP` × your mass (3×, about 0.8 of a tier ahead), and beyond that a star's worth falls in proportion. Every main-path galaxy feeds you in full from its arrival mass down to a third of it, so nothing changes for a player on the main path. Below 1 it would cut into the galaxy you're meant to be eating; much above 4 the shortcut opens again (at 39, Cartwheel's stars are worth their full 17× to a mass-1 player again). `test/worth.test.js` flies Cartwheel's rim from the start and checks it stays shut. `COMPASS.fit[1]` should stay close to it (below).
- **Each field knows its `share`:** what one of its stars is worth as a share of the arrival mass of its place (`fields.js`): `STARS_MASS / count` for a galaxy or structure, the gas cloud's 0.3 / its particle count for a nebula (of the galaxy it leads to, in the opening), and `LOOSE_WORTH` (0.0008) for loose stars, which are each weighted by the galaxy they're nearest. A new kind of field needs its own.

## The endless universe

| Constant | Default | Effect |
|----------|--------:|--------|
| `COSMOS` | firstRing 7 · span 5 · sectors 7 · shrink 0.6 · stars 24,000 · rivalChance 0.3 | How the universe past the opening is laid out (see [architecture.md](architecture.md#the-endless-universe)). Ring *n* starts `span` × `radiusOf(n)` from the centre and holds `sectors` cells, each with a structure of tier *n* down to *n* − `shrink`, made of `stars` particles. `rivalChance` of cells start with a rival. |
| `STREAM` | build 10 · drop 14 · fade −3.5 to −2.5 | Cells are built within `build` of your galaxy radii and dropped beyond `drop`. Everything fades out between `fade` tiers below yours. |
| `BANDS` | galaxy 7 · group 12 · cluster 14 · supercluster 17 · wall 20 · beyond 28 | The ring each scale starts at, and its heading. |
| `UNIVERSE_MASS` | 1e17 (10²³ M☉) | Outweigh it and you win. |
| `CORE_NAMES` | Milky Way → Sagittarius A\*, Andromeda → M31\* | Proper names for the opening's cores. |

These depend on each other:

- **Cells must fit in their rings.** A ring is 0.6 × `span` × `radiusOf(n)` deep, and a cell's structure is up to 2 × `radiusOf(n)` across, plus margins of 0.08 × `radiusOf(n)` on each side. So `span` must stay above about 3.6, or structures don't fit. At 5 there's 0.84 radii to spare. Fewer `sectors` give more room around, and more give more structures per ring.
- **Ring 7 must clear the opening.** It starts at `span` × 107.4 = 537, and the opening ends at 464. A smaller `span` or a bigger opening needs `firstRing` moved out.
- **Keep `build` and `drop` apart**, so cells at the edge don't flicker in and out. `drop` must be more than the view reaches at 40 of your reach radii (4 galaxy radii), plus the furthest you can see toward the horizon.
- **`fade` sets what you can still eat.** Lower `fade[0]` and smaller things stay longer, which costs memory: each tier further down adds a ring of cells.
- **Memory** grows with `sectors` × `stars` × the rings built (about 21 cells, 1.5 million particles in all, at tier 15). Check `renderer.info` and the JS heap (about 100 MB at tier 15) if you raise them.
- **Changing what `cellAt()` draws from a cell's stream** reshuffles every cell. Change the geometry instead, in `fields.js`, and only the particles move: they come from a separate stream.

## Rivals

| Constant | Default | Effect |
|----------|--------:|--------|
| `RIVALS` | 7 entries | `[name, home galaxy name, mass as a share of that galaxy's arrival mass]`. The home name must match a galaxy in `MAIN_PATH` or `SIDE_TRIPS`. |
| `RIVAL_APPETITE` | 0.3 | The share of absorbed mass a rival keeps. Raise it and rivals keep up with you; lower it and you outgrow them sooner. |
| `RIVAL_PACE` | feed 0.6 · travel 0.85 · hunt 1 · flee 1 | Thrust per mode, as a share of your unboosted thrust. |
| `FEED_TIME` | 40 s | How long a rival feeds on one galaxy before moving on. |
| `HUNT_PREY` | 0.25 | The smallest prey a rival will hunt, as a share of its own mass. |
| `HUNT_RANGE` / `HUNT_GIVE_UP` | 9 / 16 | Distances at which a rival starts and abandons a hunt, in its reach radii. |
| `HUNT_TIME` / `HUNT_REST` | 12 s / 10 s | The longest a hunt lasts, and the cooldown after it. |
| `FLEE_RANGE` | 8 | Rivals flee a heavier you within this many of your reach radii. |

**Keep hunts escapable.** A hunter is at most `∛(1 / HUNT_PREY)` times your size, and speed scales with size. So you can always outrun a hunter when this holds:

```
∛(1 / HUNT_PREY) · RIVAL_PACE.hunt < BOOST        defaults: 1.59 · 1 < 1.8 ✓
```

Boosting costs mass once your spin has run out, and a smaller you is slower, so the margin shrinks the longer you boost. The worst case is a hole with no spin, where all of it comes out of your mass: over a whole hunt (`HUNT_TIME`) of boosting you keep `e^−(DRAIN + BOOST_COST) · HUNT_TIME` of your mass, and the stricter form is:

```
∛(1 / HUNT_PREY) · e^((DRAIN + BOOST_COST) · HUNT_TIME / 3) · RIVAL_PACE.hunt < BOOST
                                                  defaults: 1.59 · 1.075 · 1 = 1.71 < 1.8 ✓
```

Any spin pays for the boost first, so you end a hunt at least that heavy; `test/config.test.js` checks the inequality and boosts through a whole hunt from several spins to make sure. If you raise `RIVAL_PACE.hunt`, `HUNT_TIME`, `DRAIN` or `BOOST_COST`, or lower `HUNT_PREY`, check this inequality or some hunts become unwinnable. Rivals don't boost, so their spin doesn't enter it.

## Navigation

| Constant | Default | Effect |
|----------|--------:|--------|
| `COMPASS` | left 0.25 · fit 0.2–4 · stick 1.5 · every 0.5 | The compass points to a galaxy or structure with at least `left` of its stars left, whose arrival mass is between `fit[0]` and `fit[1]` times yours. The one it already points to scores `stick` times higher. It's chosen again every `every` real seconds. |
| `COMPASS` (showing it) | hungry 0.08 · fed 0.2 · starve 8 | It's chosen all the time, but only shown once your appetite (the feeding meter, 0–1) has stayed under `hungry` for `starve` seconds of game time. Back over `fed`, the count starts again and it fades out. |
| `LABELS` | press 0.3 · flash 2 | The labels show while the look key is held: Tab, or a touch held on the mass readout for `press` seconds. Each also shows for `flash` real seconds on its own the first time something new comes up on it. |
| `MAP` | hold 0.4 · tap 0.3 · elevation 1.3 · distance 90 · rate 4 · slow 0.1 · ease 0.4 · names 24 · least 6 | Held `hold` real seconds longer, the look key opens the map: the camera rises to `elevation` radians and pulls out to `distance` reach radii at `rate` per second, and game time slows to `slow` over `ease` seconds. Up to `names` places and rivals are named, if at least `least` pixels in radius on screen. Two taps of the look key, each and the gap between them under `tap` seconds, reset the camera. |
| `KEYS.look` | Tab | The look key. |

- **`fit` is in mass, so it spans tiers.** Each tier is `TIER_GROWTH³` ≈ 4.1× heavier, so 0.2–4 reaches about 1.1 tiers below you and one above. Past the opening that's the ring you're in and one either side: a ring further out (16×) would put you among cores and rivals far heavier than you. The top is set by `STAR_CAP`: at 4× your mass a galaxy's stars still give you ¾ of their worth, and `test/config.test.js` checks it stays there, while still reaching the next ring (4.1×) once you've nearly grown into it. Lower `fit[0]` much and the compass sends you back to galaxies whose stars barely feed you.
- **`left` matches `pickGalaxy()`'s 25% (in `rivals.js`),** so the compass and the rivals agree on what's worth feeding on. Raise it and you're sent on sooner from a galaxy you've half eaten, since being inside one that no longer qualifies shows the compass again.
- **`stick` is the hysteresis.** At 1 the arrow can swap between two similar targets as you move. Much higher and it keeps pointing to a far one after a better one has come into reach.
- `every` only sets how quickly a new target is noticed; the marker itself moves every frame.
- **`hungry` and `fed` are apart on purpose.** Drifting through open space you still catch a stray star now and then, and each one nudges the meter up by a few percent for a moment. With a single threshold those blips would keep restarting the count. Between the two, the count holds where it is. Raise `hungry` past about 0.1 and the compass turns up while you're grazing a galaxy's thin outskirts; lower `fed` towards `hungry` and it flickers.
- **`starve` is in game time,** so it doesn't run while you're paused or during a slowed moment. At 8 s it's long enough that crossing the gap between two neighbouring galaxies doesn't trigger it, and short enough that you aren't left drifting lost for long.
- **`LABELS.press`** only needs to be long enough that brushing the readout doesn't flash the labels. Nothing else listens there, so it can be short.
- **`MAP.distance` is bounded by what's built.** Cells are built within `STREAM.build` (10) galaxy radii of you, which is 100 of your reach radii when you're their size. From 90 reach radii a 16:9 screen shows about 92 to either side, so a wider screen or a larger `distance` would show the empty edge past the built cells (raise `STREAM.build` with it, at a cost in cells). The far plane, 600 reach radii, is well beyond either. `test/config.test.js` checks both.
- **`MAP.elevation`** can't pass π/2 − 0.15 (1.42), OrbitControls' `minPolarAngle` in `game.js`. A little short of straight down keeps a "forward" to steer by while the map is open.
- **`MAP.tap` has to stay under `MAP.hold`,** or a slow tap would open the map before it counted. On a touch screen a tap is measured from the finger landing on the readout, not from when the labels show.
- **`MAP.slow`** is gentler than a slowed moment's 0.04 (`SLOW_MOTION.scale`): the map is for looking, and things should still be seen to move. Holding it for ten seconds costs a second of game time, drain included.

## Checkpoints

| Constant | Default | Effect |
|----------|--------:|--------|
| `CHECKPOINT` | safe 8, leaveSafe 2, leaveGap 2 | Each core or rival you swallow saves a checkpoint once nothing heavier is within `safe` of its danger radii, and no rival is hunting you. Hiding or closing the page stores where you are for the next visit if nothing heavier is within `leaveSafe` of its danger radii and no rival is hunting you, unless something was stored less than `leaveGap` seconds of game time ago. |

- **Lower `safe` and a retry can start you too close.** Retrying puts you back at full speed, with no slowed moment to warn you (you've already seen it). At 8 danger radii you have room to turn away even if you were boosting straight at it (see [Hints](#hints) for the distances).
- Raise it and checkpoints wait longer, so one might not be saved before you're swallowed. While you're feeding beside a heavier core, a checkpoint can't be saved until you leave it.
- **Both tests measure from where you'd coast to,** not only where you are: the nearest point to the heavier hole along `velocity / DRAG` ahead of you (`coastingDistance()` in `holes.js`). So a merger's kick toward something heavier can't be saved into a checkpoint that a retry would carry across its shadow. At unboosted top speed that looks 7.5 S ahead, boosted 13.5 S, after the hardest kick 30 S.
- **`leaveSafe` is low because the next visit starts paused.** It has to be under about 8 to work while you're eating a galaxy (at `safe`'s 8, nothing is stored anywhere inside about 0.9 of a tier-4 galaxy's radius, with its core 50× your mass). At 2 you're put back with a quarter of your thrust's worth of pull on you at most, and time to choose a way out. Much lower and a retry from there, which also starts paused, puts you where escaping is a matter of luck.
- **`leaveGap`** only stops a save from being stored twice for nothing: hiding then closing the page, or switching away just after a checkpoint. Saving takes a few milliseconds, so it can be short, but it must stay above the time a reload takes in the smoke test's first pass (which saves, then reloads at once), or the save on leaving would replace the checkpoint it compares.

## Accretion and effects

| Constant | Default | Effect |
|----------|--------:|--------|
| `ORBIT_SPEED` | 4 | Angular speed (rad/s) at the shadow's edge. It falls off as r^−1.5. |
| `INFLOW`, `INFLOW_MIN` | 0.35, 0.4 | Inward drift per unit of radius, plus a minimum in S/s. Higher values feed you faster. Lower values give longer-lived, prettier disks with more delay before the mass lands. |
| `SETTLE` | 4 | How quickly a captured star's own velocity blends into the orbit. |
| `FULL_FEED` | 0.04 | The growth rate (mass per second, as a share of your mass) that counts as feeding flat out. It sets the meter, the photon ring glow and the jets, and it's the Eddington limit: no black hole takes in more than this. |
| `EDDINGTON` | store 0.5 · speed 14 · spread 0.4 · lift 0.15 · drag 1.2 · life 2.5 · fall 0.15 · swirl 3 · settle 3 | The Eddington wind. `store`: seconds of feeding at the limit a hole saves up while it feeds slower. Then how matter past the limit is blown out, in shadow radii per second (`speed`, ± `spread` of it, `lift` of it up or down), slowed by `drag` (1/s) for `life` seconds (± `spread`). And how it comes back: falling in at `fall` of the disk's inflow and turning 1 + `swirl` times as fast as the disk there, easing into the disk's own flow over `settle` seconds. |
| `TIDE` | hills 100 · spun 7 · flare 3 · fade 0.5 · arc 0.45 · grow 1.2 · most 48 · fadeOut 1.4 | Tidal disruption. A sun-like star is torn apart (hills / M)^⅔ shadow radii out (`tidalRadius()`), so `hills` is the mass where that reaches the shadow: the Hills mass, 10⁸ M☉. Spin multiplies it by up to `spun` (`hillsMass(spin)`). A torn star flares to 1 + `flare` times as bright and bluer, fading over `fade` s, and is drawn as a stream along its motion, up to `arc` radians of its orbit long (counting no further out than your reach), reaching 63% of that after `grow` s, and at most `most` CSS pixels. Streams shorten from the edge of reach to nothing at `fadeOut` times it, so the Eddington wind falling back from further out isn't drawn as long strokes that don't follow its motion. See [Where stars are torn apart](#where-stars-are-torn-apart). |
| `JET_SPEED`, `JET_LIFE` | 12 S/s, 0.8 s | Jet length is about speed × life, times 1 + `SPIN.jets` × spin². |
| `SPIN` | most 0.998 · gain 1.5 · worth 0.25 · jets 1 · scatter 0.3–0.9 · cores 0.3–0.95 · rivals 0.1–0.7 · flatten 0.4 · shift 0.15 · beam 0.8 | Spin. Matter worth `share` of a hole's mass takes its spin 1 − e^(−`gain` · share) of the way to `most` (`spinUp()`): about 0.88 after a tier from none, 0.5 after 12 s at the Eddington limit. It makes what's swallowed worth 1 + `worth` × spin (`spinWorth()`), jets 1 + `jets` × spin² as fast, and the Hills mass up to `TIDE.spun` times as heavy. Boosting burns `spinEnergy()` (up to 29% of the mass) before mass. A merger mixes the spins by mass and pulls the result toward a random spin in `scatter` by 4m₁m₂/(m₁ + m₂)² (`mergedSpin()`). Cores and rivals start in `cores` and `rivals`, from a hash of their key, so no seeded stream changes. In the lens pass the shadow is cut flat `flatten` × spin of its radius in on the side turning toward you, shifted `shift` × spin the other way, and its ring is 1 ± `beam` × spin as bright toward and away, each times how edge-on it's seen. See [Spin](#spin). |
| `WARP` | outer 2.2 · shrink 0.25 · twist 0.5 · flatten 0.5 | How stars near a roaming hole are drawn. The shader and `warpToward()` both read these, so they stay in sync. |
| `STAR_SIZE` | 14 | Base point size, multiplied by the pixel ratio. |
| `EINSTEIN` | 1.3 | Einstein-ring radius in S. Higher values give stronger lensing. |
| `BEAMING` | speed 0.35 · most 3 · shift 0.25 | Doppler beaming in the disks: orbital speed at the shadow's edge as a share of light's (falling off as r^−0.5), the brightest it makes a particle, and the color shift per doubling of the Doppler factor. At the default camera elevation the inner disk's approaching side is about 1.7× as bright and its receding side about 0.45×; edge-on, 3× (the cap) and 0.33×. |
| `MERGER` | speed 20 · width 3 · bend 0.5 · sheen 0.015 · life 2 · floor 0.35 · hear 12 · quiet 0.03 | A merger's ripple and chirp. The ripple's front runs out at `speed` S/s of the merged hole, `width` S wide, bending the image by up to `bend` of its width, for `life` s of game time: 40 S, past the edge of the default view. `sheen` lights its crests (small, since the output pass's sRGB curve lifts it a lot). Strength is `floor` + (1 − `floor`) · 4m₁m₂/(m₁ + m₂)², so 1 for equal masses, 0.71 at 1:5 and 0.38 at 1:100, times `heardFrom()`: 1/(1 + (d / (`hear` · REACH · S))²) with S yours, half at 12 reach radii. Under `quiet` nothing plays or shows. The distant thud uses `heardFrom()` too. |

### How the Eddington limit paces each tier

`FULL_FEED` caps how fast anything feeds, so it sets the shortest time a tier can take. Everything is in shares of your mass, so it's the same at every tier:

```
fastest tier = ln(TIER_GROWTH³) / (FULL_FEED − DRAIN)      defaults: ln 4.096 / 0.037 ≈ 38 s
boosting all the while: ln(TIER_GROWTH³) / (FULL_FEED − DRAIN − BOOST_COST)  ≈ 64 s
spinning flat out: ln(TIER_GROWTH³) / (FULL_FEED · spinWorth(SPIN.most) − DRAIN)  ≈ 30 s
```

`test/config.test.js` checks that `FULL_FEED` stays above `DRAIN + BOOST_COST` (feeding at the limit outgrows the drain even while boosting), that the fastest tier stays between 30 s and a minute, and over 25 s spinning flat out, and that even the slowest gust carries matter past your reach (`speed · (1 − spread) / drag · (1 − e^(−drag · life))` > `REACH`; about 6.6 against 5, and 11 for an average gust).

- **What it changes.** Feeding steadily along a galaxy's rim stays under the limit, so nothing changes there. Diving into a tier-3 galaxy's bulge used to reach about 6% a second for a few seconds; now it holds at 4% (5.5% for the first second, while the saved half second goes), and a 12 s dive through the middle measured 2.2% a second overall, with up to about 1,900 particles in the wind at once.
- **`store`** lets a burst through: at 0.5 s, a hole that's been idle can take 2% of its mass at once before the wind starts. Raise it and the limit only bites on long gorges; at 0 every frame is capped and the wind flickers on and off with each lump of stars.
- **Rivals** have the same limit and keep `RIVAL_APPETITE` of it, so they grow at most 1.2% a second, 1.6× over a `FEED_TIME` (40 s) stint. They feed circling a galaxy's outskirts at `RIVAL_PACE.feed`, so they rarely reach it, and `FEED_TIME` is unchanged.
- **The disk pool** holds the backlog: matter in the wind and on its way back stays in the pool longer, so a gorging hole holds more particles than it used to. That's well inside `DISK_CAPACITY`, but if the pool fills, capture waits for room.
- **The wind's reach** (`speed`, `drag`, `life`) decides who can take it. Shorten it below `REACH` and it falls back inside your own reach, where nothing else gets to it.
- **The way back** (`fall`, `swirl`, `settle`) is only looks, and the mass gets in a little later the slower it is. The disk's inflow grows with radius while its turn falls as r^−1.5, so matter dropped into the plain flow at 11 shadow radii falls nearly straight in, and the whole wind shrank back as one blob. Falling at 15% and turning 4× as fast makes it spiral in instead. Its `life` is spread too, so a burst of wind doesn't all turn back at once.

### Where stars are torn apart

The tidal radius is the real ratio of a sun-like star's tidal radius to a black hole's horizon, (`hills` / M)^⅔, measured in shadow radii. The game's shadow grows as ∛M rather than M, but everything in the disk is in shadow radii, so this is what sets the look at each tier:

| Tier | Arrival mass | Tidal radius | So |
|-----:|-------------:|-------------:|----|
| 0 | 1 | 21.5 S | torn as soon as caught (reach is 5 S) |
| 1 | 4.1 | 8.4 S | the same, up to 8.9 million M☉ (tier 1.6), where it's 5 S |
| 2 | 16.8 | 3.3 S | torn partway in |
| 3 | 68.7 | 1.3 S | torn just outside the shadow, flaring at its edge |
| 3.4 | 121 | 0.88 S | swallowed whole |
| 5 | 1,153 | 0.20 S | swallowed whole |

`test/config.test.js` keeps the Hills mass between the Whirlpool's and the Milky Way's arrival masses, every star torn at once at tier 1, none at tier 5, and spin raising it. Spun up to 0.9 it's 640 million M☉, so a hole fed up to that goes on tearing stars apart through tier 4. A stream is a stretched point sprite, so on screen it costs fill like a sprite up to `most` pixels across; lower `most` if that shows on phones. A stream's light is spread along it rather than added to, so long streams don't brighten the disk.

Bloom is set where `UnrealBloomPass` is created in `post.js`: strength 0.75, radius 0.4, threshold 0.55.

### Spin

Spin is a second thing to grow, so its constants trade how much it's worth against how fast it comes and goes:

- **`gain`** sets how fast feeding spins you up. At 1.5, half a tier's growth (ln 2 of your mass) takes you from none to about 0.65, and a whole tier to 0.88, so you see your shadow change within a galaxy. Much higher and every hole sits near the top, so it stops being a choice; much lower and it hardly moves in a tier.
- **`worth`** is what spin is worth while feeding. It multiplies the mass gained, not the matter the Eddington limit counts, so at the limit it raises the growth rate by up to `worth`: `test/config.test.js` keeps a tier spinning flat out over 25 s (30 s at 0.25), and spin worth no more than 1.3. It also slightly breaks the rule that a galaxy is worth a tier of growth (1 + `STARS_MASS` + `CORE_MASS` ≈ `TIER_GROWTH³`, which counts mass at no spin): spinning at 0.88, a galaxy's stars are worth 1.22 times as much, about a twentieth of a tier more, which a few seconds of boosting spends.
- **Boosting against spin** uses the real energy of a hole's rotation, `spinEnergy()` = 1 − √((1 + √(1 − spin²)) / 2) of its mass. It goes as spin²/8 at low spin, so a little spin buys almost no boosting (at 0.5, about 2 s), and most of it is near the top (at 0.9, about 10 s; at 0.998, 18 s). Boosting spends it fast: 10 s from 0.9 to nothing, while feeding at the limit takes about 40 s to put it back.
- **`scatter`** is where an equal-mass merger leaves the spin, whatever the two had. Real mergers of holes without spin end near 0.69; the range around it keeps a merger a gamble. The pull toward it goes by the symmetric mass ratio, so a 1:10 meal moves it a third of the way, a 1:100 one 4%.
- **`flatten`, `shift` and `beam`** are only looks. `flatten` + `shift` must stay under 1 or the flat side would cut past the shadow's middle (`test/config.test.js` checks it), and `beam` under 1 so the far side of the ring never goes negative. Seen from the default camera elevation (0.9 radians), a hole shows 0.62 of its spin, so the cut there is a quarter of the radius at full spin.

### The Video tab's presets

`QUALITY` in `config.js` sets what each preset draws. Fill rate is what limits a phone, so each one down draws fewer pixels. `test/config.test.js` checks that each stays within what the renderer can draw and draws no more than the one above it.

| Preset | `stars` | `bloom` | `lenses` | `resolution` |
|--------|--------:|--------:|---------:|--------------|
| High | 1 | 1 | 32 | Sharp (up to 2 pixels per point) |
| Medium | 0.7 | 1 | 16 | Balanced (1.5) |
| Low | 0.45 | 0.5 | 8 | Fast (1) |

- **`stars`** is the share of every star field drawn, brightened by `1 / stars`, so the fields give as much light overall: in the smoke test's software rendering, Medium keeps 0.8–0.95 of High's light and Low 0.7–0.85, short of 1 only because the canvas clips the brightest at white. Fewer means fewer, brighter points: much below 0.45 and the gas puffs read as separate blobs.
- **`bloom`** is the bloom's size as a share of the draw size, in halvings, since each halving blurs one mip fewer of the five. A quarter would leave three mips and a blocky glow.
- **`lenses`** caps the lens pass, at most `MAX_LENSES`. The biggest on screen are drawn, and past the first few they're mostly small.
- **`resolution`** is the Resolution the preset sets, which you can change afterwards.
- **`FRAME_CAP`** (30) is the frame rate the Video tab's switch caps at. The resolution scaler and the first launch's pick judge frame times against it (halved at 30), so a steady 30 isn't taken for slow.
- **`FIRST_LOOK`** in `pacer.js`: the first launch times frames for 4 s from 3 s in, and steps down one preset if the median is slower than 45 fps, two if slower than 28 fps.

## Who outweighs whom

| Constant | Default | Effect |
|----------|--------:|--------|
| `TINTS` | you `#ffddad` · heavier `#ff6a50` · tie `#c49cff` · lighter `#9ad8ff` | Photon ring colors: yours, and the three others' are blended between by mass. |
| `RINGS` | heavier `#ff4040` · tie `#b060ff` · lighter `#5ee7ff` · blend 0.5–2 · prey 2.5 · dashes 24 · floor 0.3 · range 16–32 · minPixels 12 · width 1.5 | Ring colors. `blend` is the mass ratio (theirs over yours) at which both a ring and a photon ring are fully `lighter` and fully `heavier`; between them the color runs through `tie` at 1, in even steps of log mass on each side. `prey` is the dashed ring's radius around a lighter hole, in its shadow radii, and `dashes` how many dashes it has. `floor` is a prey ring's opacity and the least a danger ring fades to. `range` is where rings fade out, in your reach radii from you. `minPixels` and `width` are the smallest radius and stroke a ring is drawn with, in CSS pixels. |
| `SIDE_CHANGE` | flash 1.2 · cooldown 4 | When a black hole within ring range changes sides, its ring flares for `flash` real seconds. After that it can't flare or chime again for `cooldown` seconds of game time. |

- **Tints compete with bloom.** These are sRGB colors, and the lens pass works in linear light, where `#ff6a50` is much darker than the warm `#ffddad`. Threats' photon rings therefore bloom less than yours. Pick a brighter red and it drifts toward orange, which is harder to tell from your own ring.
- **Narrowing `blend` makes the violet harder to catch.** At 0.5–2 a heavier core is still red when you arrive (most expect two or three times your mass) and passes violet as you feed beside it. Narrow it to 0.8–1.25 and it stays red until you're nearly there. The ring and photon ring colors are blended in linear light, so the midpoints lean bright; the `tie` colors are picked to read as violet beside both ends.
- **Keep `range` past what the default view shows.** By default the camera sits `CAMERA_DISTANCE` (8) reach radii from you, and the tilted view reaches further than that toward the horizon. Fade rings out much closer and black holes on screen lose them again. Fade them out much further and a zoomed-out view (up to `CAMERA_FARTHEST`, 40 reach radii) fills with rings around distant cores.
- Lower `SIDE_CHANGE.cooldown` and a hole that hovers right at your mass (you shrink between meals, it grows as it feeds) chimes more often.

## Sound

| Constant | Default | Effect |
|----------|--------:|--------|
| `AUDIO` | master 0.8 · music 0.5 · ambience 0.6 · effects 0.8 · feeding `'tuned'` | Gains for each bus at the top of its Volume slider (see [architecture.md](architecture.md#audio-audiojs)); a slider below the top scales its gain by the square of its level. Music and ambience both pass through the horizon filter. Effects include the feeding sounds and star chimes. `feeding` is the feeding sound you hear until you pick another in the settings menu: `'crackle'`, `'tuned'`, `'drone'`, `'rain'`, `'whoosh'` or `'gulps'`. |

- The music is normalised to a 0.9 peak before `AUDIO.music` is applied, so changing the score doesn't change its loudness.
- A limiter sits after the master gain, so pushing levels up squashes the loudest moments (being swallowed, a big meal) rather than clipping them.
- The score itself (chords, loop length, melody density), the feeding sounds' levels and how each layer follows the game are set in `audio.js`, next to the code that uses them.

### Haptics

| Constant | Default | Effect |
|----------|--------:|--------|
| `HAPTICS.swallow` | 70, 50, 40 ms | A swallow's buzz, on-off-on. The buzzes scale from 0.4 to 1 by the meal's size, as the devour sound does, so a small rival gives 28 and 16 ms. |
| `HAPTICS.tick` | 12 ms | A side change: one tick for prey, two 70 ms apart for a threat. |
| `HAPTICS.pulse` | least 0.05 · length 10–40 ms · every 1.2–0.35 s | The danger pulse, from the faintest threat to the worst. The threat is the growl's and the vignette's own (`smoothstep(danger, 0.2, 1)`), so all three start together. |

- **Keep buzzes short and sparse.** A pulse should stay under a quarter of its beat (tested), or it reads as one long buzz rather than a heartbeat, and a phone's motor is slow to start and stop, so anything under about 10 ms may not be felt at all.

## Hints

| Constant | Default | Effect |
|----------|--------:|--------|
| `LESSONS` | wait 1.5 · drift 1.2 · boost 0.8 · look 0.8 · zoom 2.5 · period 4.4 · loops 4 | `wait` is the seconds between one control lesson being done and the next appearing (and before the first), and how long the look key's lessons wait into their moment. `drift`, `boost` and `look` say when each control lesson is done: seconds drifting at full thrust, seconds boosting, and radians of camera turn. `zoom` is how far out, in multiples of `CAMERA_DISTANCE`, the camera has to be for the camera reset's cue. `period` is the seconds of one loop of a lesson's gesture (`hints.css`'s `--period`), and a control lesson that has shown for `loops` of them without being done gives up, so 4 × 4.4 ≈ 18 s of play. |
| `SLOW_MOTION` | scale 0.04 · ease 0.3 · hold 3.5 · recover 0.8 · heavier 6 · lighter 6 | `scale` is the game speed during a slowed moment. `ease`, `hold` and `recover` are real seconds. `heavier` is how many danger radii from a heavier black hole the moment starts (while you're closing in; at half that it starts regardless), and `lighter` is how many of your reach radii from a lighter one. |

- **Leave room to react.** The heavier moment has to start far enough out that you can still turn away, because time slows but doesn't stop. Easing in and recovering cost about `0.5 · (ease + recover)` ≈ 0.55 s of game time, and the hold another `scale · hold` ≈ 0.14 s. Boosting straight in at 27 S/s, that's about 19 S. The starting galaxy's core has a danger radius of about 3 S, so its moment starts about 18 S out. Reverse as soon as the label appears and you still stop outside the ring. Lower `heavier`, or lengthen `ease` or `recover`, and you won't.
- **`LESSONS.zoom` has to be reachable.** You can zoom out to `CAMERA_FARTHEST` (40) reach radii yourself, and the cue shows past `zoom × CAMERA_DISTANCE` (20). `test/config.test.js` keeps it under 80% of the way, so a zoom out well past the default view shows it.
- Raising `scale` makes the moments less of a freeze. Even at 0.04, a 3.5 s hold is 0.14 s of game time.
- The labels' wording, the order of the control lessons and the look key's lessons' moments are set in `hints.js`. The ring a moment lights up is the hole's own ring (see [Who outweighs whom](#who-outweighs-whom)). The gestures' timing within their 4.4 s period is in `hints.css`.
- **`LESSONS.loops` is patience.** Too few and a new player looking around misses the boost lesson; too many and someone who'd rather not burn mass has it pulsing in the middle of the screen for good. `test/config.test.js` keeps the wait between 10 and 30 s.

## Capacity limits

Check these before adding content:

| Limit | Default | What happens when exceeded |
|-------|--------:|----------------------------|
| `MAX_WARPS` | 8 | The number of roaming holes that warp **and capture** stars. Only the first 8 live roamers (you plus 7 rivals) do either, so new rivals past the opening only appear while fewer than 7 are about. It's a shader loop bound, so raising it costs little. |
| `MAX_RIPPLES` | 4 | Mergers' ripples running at once. A new one replaces the oldest. A shader loop bound, like `MAX_LENSES`. |
| `MAX_LENSES` | 32 | The number of black holes the lens pass can draw at once. Past the opening there can be more than 32 about, so the 32 biggest on screen are drawn. The Video tab's lighter presets draw fewer (`lenses` in `QUALITY`, at most this). |
| `DISK_CAPACITY` | 32,768 | Captured stars in flight across all disks. When the pool is full, capture pauses until particles are absorbed. |
| `CAPTURES_PER_FRAME` | 1,500 | Spreads big captures over several frames. Raising it gives faster feeding on fast machines, but frame spikes on slow ones. |
| `JET_CAPACITY` | 4,096 | Jet particles. When full, the oldest are overwritten. |
| `MAX_HOLES` | 128 | Black holes with a slot at once: you, the rivals, the opening's 16 cores and the cores of the cells built (about 30 at most). If it's full, a new core or rival isn't made. It can't go past 256: `disk.js` stores owners in a `Uint8Array`. |

## Content

- **Universe layout:** change `UNIVERSE_SEED` for a different arrangement. In the opening, any change to the planning code or the content lists also reshuffles everything generated after it, because the layout and the geometry share one random stream. Past the opening, each cell has streams of its own (see [The endless universe](#the-endless-universe)).
- **Names past the opening** are lists in `names.js`, one per scale, plus the quasars rivals are named for. A list shorter than its band's cells (`sectors` × rings) leaves the rest to designations. Cluster entries can name their core's black hole (`core: 'M87*'`).
- **Galaxies:** add a name to `MAIN_PATH` to get the next whole tier, or add `[name, tier, nearIndex]` to `SIDE_TRIPS`. Here `nearIndex` is the main-path galaxy to place it beside. Colors are picked from `PALETTES`.
- **Star counts** are set in `universe.js` and `fields.js`:
  - galaxies: `12000 · (radius / 4)^0.65`, capped at 60,000 (`MAX_GALAXY_STARS` in `universe.js`). The cap only affects the four galaxies past Andromeda.
  - nebulae: 2,400 each
  - loose stars: 0.2 per square unit over the box around the galaxies, outside 1.15 radii of every galaxy. Beside a galaxy of radius R wider than 42 (about Andromeda's), only `(42 / R)²` of them are kept. You see those parts of the universe from further away, so this keeps a view there from holding more loose stars than one beside Andromeda. That comes to about 21,500.
  - each cell past the opening: `COSMOS.stars` (24,000) in its structure, drawn `√(60,000 / 24,000)` bigger to match the opening's giants, 2,400 in a nebula, and loose stars at the same density as beside the opening's biggest galaxies, about 5,000.
  These counts drive both GPU load and how many captures there are to make. Each galaxy's stars are worth `STARS_MASS` × its arrival mass however many there are, so the counts don't change the balance.
- **Universe size:** the opening's main path gets wider by `TIER_GROWTH` per step and the spacing grows with it, so each tier you add makes it about 1.7× wider. If it grows past 537, move `COSMOS.firstRing` out. The camera's clip planes scale with your reach (near 0.25×, far 600×, at least `main.js`'s 5000), so they cover what's around you at any size.
- **Controls:** `KEYS` maps actions to `KeyboardEvent.code` values. If you change the keys, update the keycaps drawn by the lessons in `hints.js` (`TAB` for the look key). Every listed code has its default browser action suppressed.
  - `POINTER` sets the mouse dead zone and the distance for full thrust, as shares of the screen height (defaults 0.03 and 0.2). The `follow` touch mode uses it too.
  - `TOUCH_MODE` is the touch mode you get until you pick another in the settings menu: `'joystick'` (the default), `'follow'` or `'tilt'`.
  - `STICK` sizes the touch joystick in CSS pixels: full thrust at `radius` (56), a dead zone of `dead` (6), and boost beyond `boost` × the radius (1.6). If you change `radius`, update the ghost ring in `hints.css` (`.bh-ring`), which is drawn at that size.
  - `DOUBLE_TAP` is the follow mode's boost gesture: a touch that lands within `gap` (0.3 s) of a tap shorter than `tap` (0.3 s) boosts for as long as it's held.
  - `TILT` is in degrees from the level reading: no push within `dead` (3°), full thrust from `full` (18°). A smaller `full` makes it twitchier.
