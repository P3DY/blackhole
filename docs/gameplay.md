# Gameplay

This document covers the rules of the game, how it scales as you grow, and how the rival black holes behave. The constants named here live in [`src/config.js`](../src/config.js). [tuning.md](tuning.md) explains how to change them.

## The goal

Outgrow the universe. You start in the **opening**, a hand-made stretch of 16 real galaxies, each with a supermassive core, and 7 rival black holes. Past it the universe goes on without end, built around you as you go (see [Past the opening](#past-the-opening-the-endless-universe)). It holds giant galaxies, then galaxy groups, clusters, superclusters and great walls, each scale bigger than the last.

You win when you outweigh all the matter in the observable universe: `UNIVERSE_MASS`, 10²³ M☉, about tier 27.8. After the victory card you can keep drifting, out beyond the observable universe.

You lose when something heavier swallows you. The game-over card shows your run's stats, and the camera follows whatever ate you. From there you can retry from your last [checkpoint](#checkpoints) or start over.

## Checkpoints

Every core or rival you swallow saves a checkpoint, as soon as it's safe: nothing heavier within 8 of its danger radii (`CHECKPOINT.safe`), nor within that of anywhere you'd coast to if you let go, and no rival hunting you. So a merger's kick toward something heavier holds the checkpoint back until it has worn off. That way a retry never puts you somewhere you can't escape. A line under your mass says "Checkpoint ·" and what you swallowed, then fades.

- **Retry** goes back to the last checkpoint: every star, black hole, accretion disk and stat as it was then. **R** does the same, as does Retry on the game-over card or in the Game tab of the settings menu. While you're alive, R has to be held for `RETRY_HOLD` (0.8 s), with a bar in the middle of the screen filling up, so a stray press next to WASD can't throw the run away. Once you've been swallowed, a press does it. With no checkpoint yet, it starts from the beginning.
- **Start over** goes back to the beginning and throws the checkpoint away. In the settings menu it asks for a second press.
- Only the last checkpoint is kept. It survives a reload: the game carries on from it, with "Carrying on ·" and its name under your mass. Start over throws it away.
- **Leaving keeps your place.** Switching away from the game or closing it stores where you are, and the next visit carries on from there, paused, with "Carrying on" under your mass. It asks for less than a checkpoint, so it works while you're eating a galaxy: nothing heavier within 2 of its danger radii (`CHECKPOINT.leaveSafe`), no rival hunting you, and you not falling. If you come back to the page without reloading, "Saved" under your mass says it was kept. Retry before a reload still goes back to the last thing you swallowed; after it, to where you left off (paused again). If you left while in danger, the next visit carries on from the last checkpoint.
- What you changed in the endless universe is kept too, even in places you've left far behind: a retry finds the stars you'd eaten there still gone, and the cores you'd swallowed still missing.

## Mass, shadow and reach

Each black hole has a **mass** *M*. The HUD shows it in units of a million suns, so 1 unit is "1.00 million M☉".

- **Shadow radius** `S = SHADOW_SIZE · ∛M`. Matter that crosses it disappears. On screen it's the black disk the lensing pass cuts out, with a photon ring around it, flattened on one side if the hole [spins](#spin).
- **Reach** `= REACH · S` (5 shadow radii). A roaming black hole captures any star within its reach, and any lighter black hole too, with one exception covered below.

Speed, gravity, the camera distance and the accretion disk are all measured in shadow radii. Growing doesn't change how the game feels. Only the universe around you changes scale, and the camera zooms out to match.

## Rules for black holes

You, the rivals and the cores all follow the same rules every frame:

1. **Everything pulls on whatever roams.** Every live black hole pulls on every moving one with `PULL · S³ / (d² + 0.25 S²)`, which is proportional to its mass. Cores never move.
2. **Crossing a heavier hole's shadow is fatal.** A black hole that comes within the shadow of a heavier one starts falling in.
3. **Reach captures lighter holes.** A roaming black hole captures any lighter or equal-mass black hole within its reach. **Only you can take a core.** Rivals can't, but they can still fall into one by crossing its shadow.

A captured black hole spirals into its eater and shrinks as it goes. At 0.6 of the eater's shadow radius it's gone and its whole mass goes to the eater. Anything still falling into it, plus its accretion disk, passes to the eater as well.

**Every merger rings out.** As the two become one, their gravitational waves play as a chirp (a sweep rising ever faster, then a short ringdown) and run out across the screen as a ripple that bends the stars behind it, with a faint sheen on its crests. Both are strongest for equal masses and weaker for a small meal, and quieter and smaller the further from you the merger is, down to nothing well out of sight (`MERGER`). Under reduced motion the ripple isn't drawn; the chirp still plays.

**Every merger kicks.** The waves carry momentum away unevenly, so the merged hole recoils, in a random direction on the plane: up to 60 of its shadow radii per second for equal masses, four times your top speed, falling with the square of how close the masses are (`KICK`, `kickSpeed()`). Drag bleeds it off within a second or two, so the hardest kick throws you about 30 shadow radii (six reach radii, more than half a galaxy you've just arrived at) if you don't steer against it, and about 18 if you do. Swallowing a rival half your mass throws you about 24, one a tenth of your mass about 3, a nudge inside your own reach. So a rival near your own size is worth thinking about before you take it, beside a heavier core most of all. Rivals that merge are kicked too. Cores aren't: they stay where their galaxy holds them.

**Every merger scatters spin.** The merged hole's [spin](#spin) is the two spins mixed by mass, then pulled toward a random spin between 0.3 and 0.9 (`SPIN.scatter`), all the way for equal masses and hardly at all for a small meal (`mergedSpin()`). So swallowing a rival your own size can throw away the spin you'd fed up to, or hand you more.

## Feeding

Stars within reach are pulled out of their galaxy into your **accretion disk**. Each one keeps the color and position it was drawn with, then settles into a Kepler-like orbit and spirals inward, heating to white and blue-white near the shadow. Mass is added only when a particle crosses your shadow, so growth lags a little behind capture.

Every disk is brighter and bluer on the side turning toward the camera, and dimmer and redder on the side turning away: **Doppler beaming**, as in the Event Horizon Telescope's image of M87\*. The inner disk moves fastest, so it shows most there, and most of all seen edge-on; from straight above there's none (`BEAMING`).

- **You keep 100%** of what you absorb. **Rivals keep 30%** (`RIVAL_APPETITE`), which is why you can outgrow them.
- The **feeding meter** under your mass shows your current growth rate. Full means growing 4% per second (`FULL_FEED`). The rate also drives how bright your photon ring is and how strongly you fire **relativistic jets** from both poles.
- **The Eddington limit.** A full meter is also as fast as any black hole can feed. Each one may take in 4% of its mass a second, and saves up half a second of that while it feeds slower (`EDDINGTON.store`), so a lone gulp isn't cut short. Matter reaching your shadow past that is blown back out as a **wind**: pale gusts flung outward from the shadow's edge, about 14 shadow radii a second, slowing over 2.5 s, out to about 11 shadow radii, past your reach. You hear it as a hiss over the feeding sound. Any other black hole the wind reaches takes it into its own disk, rivals included; whatever's left drifts back and spirals into yours, arriving later. So diving into a bulge stops paying more than feeding steadily along a galaxy's rim: either way you grow no faster than the limit, and gorging hands the excess to whoever's near. Rivals have the same limit, by their own mass. Real black holes have one too: past a point, the light from the infalling gas pushes the rest away.
- **Tidal disruption.** A star that comes close enough is torn apart by the tide before it falls in: it **flares**, bright and blue-white for half a second, and is drawn out into a **stream** along the way it's moving that lengthens as it spirals in. Only within your reach: matter coming back from the Eddington wind further out is drawn as dots until it's back in your disk. Where that happens depends on your mass: the heavier you are, the closer in, since your tide grows more slowly than your shadow. Up to about 9 million M☉ (tier 1.6), stars tear apart the moment you catch them; at the Whirlpool's tier, only just outside your shadow. Past the **Hills mass**, 100 million M☉ (`TIDE.hills`), between the Whirlpool's tier and the Milky Way's, the tide is inside your shadow, so stars cross it whole: no flare, no stream, they just go out. Real black holes do the same, and [spin](#spin) raises the limit, up to about 7 times as heavy for one spinning flat out (`hillsMass()`): spun up to 0.9, you go on tearing stars apart up to about 640 million M☉, past the Milky Way's and the Sombrero's tiers. It's only looks: a star torn apart is worth what a whole one is. Rivals' disks follow the same rule, by their own mass.
- **You're always shrinking.** You lose 0.3% of your mass per second (`DRAIN`), and boosting burns another 1.5% per second's worth (`BOOST_COST`) while you push, out of your [spin](#spin) first and your mass once that's gone. Both scale with your mass, so stop eating for long and lighter rivals and cores start to outweigh you. Rivals and cores don't drain. The drain is a game rule, not Hawking radiation: real supermassive black holes are colder than the cosmic microwave background, so they gain more from it than they radiate, and the game never calls it that.
- If more than 1,500 stars are within reach in one frame, the rest are captured over the next few frames, nearest first.

## Spin

Every black hole spins, from 0 to 0.998 (`SPIN.most`, as far as matter falling in can spin a real one up). It's a second thing to grow besides mass, and it shows in the world rather than the HUD (constants in `SPIN`):

- **Feeding spins you up.** You start with none. Matter you swallow, worth some share of your mass, takes you 1 − e^(−1.5 × share) of the way to the top (`spinUp()`), so a tier's growth from nothing leaves you at about 0.88, and feeding flat out at the Eddington limit gets you to 0.5 in about 12 s. Cores start between 0.3 and 0.95, rivals between 0.1 and 0.7, picked from their names, and spin up as they feed too.
- **It makes matter worth more.** What you swallow is worth up to 1.25 times as much spinning flat out (`spinWorth()`), since a spinning hole turns more of the infalling matter's energy into light (from about 6% at no spin to over 30% near the top). The Eddington limit counts the matter, so at the limit you grow up to 25% faster.
- **It powers the jets.** They're shot up to twice as fast, so twice as long, by spin² (`SPIN.jets`), and wider.
- **It raises the Hills mass**, so stars still flare and stream as they're torn apart at masses where a hole without spin swallows them whole (see [Feeding](#feeding)).
- **Boosting burns it first.** A spinning hole's rotation holds energy, up to 29% of its mass at the top, 13% at 0.85 and 3% at 0.5 (`spinEnergy()`), and jets really can draw on it. Boosting takes its 1.5% a second out of that before any of your mass (`spendSpin()`): at 0.9, about 10 s of boosting for nothing. So spin is something to spend: on speed now, or kept for what it's worth while you feed.
- **Mergers scatter it** (see [Rules for black holes](#rules-for-black-holes)).
- **It shows in the shadow.** Seen from the side, a spinning hole's shadow is cut flat on the side turning toward you and shifted the other way, and its photon ring is brighter on that side, as for a real one; the same side its disk's Doppler beaming lights up. The faster it spins and the more edge-on you see it, the more lopsided; from straight above it's round. The bending of the stars around it doesn't change.

## Who outweighs whom: tints, rings and the vignette

Every black hole shows which side of you it's on, in the world rather than the HUD (constants in `TINTS`, `RINGS` and `SIDE_CHANGE`):

- **Photon ring tint.** A heavier black hole's photon ring glows red, a lighter one's glows pale blue, and yours stays warm white. This works at any zoom, even where the hole is only a few pixels wide. A core sitting on a bright galactic bulge mostly shows the bulge it lenses, so its ring (below) says more.
- **Red through violet to blue.** Both colors, the photon ring's and the ring's, run by how its mass compares with yours: full red at twice your mass or more, violet at a tie, full blue at half your mass or less, in even steps of log mass (`RINGS.blend`, `sideOf()` in `holes.js`). So near a heavier core you can see how much more you need: it turns from red toward violet as you feed beside it, and once you pass it, it changes sides (below) still violet, turning blue as you keep growing.
- **Solid ring** around anything heavier. Its radius is the larger of two distances:
  - the **point of no return**, where its pull beats your full thrust: `√(PULL · S_hole³ / (THRUST · S_you))`
  - for a rival, its **reach**, inside which it captures you outright.
- **Dashed ring** around anything lighter, at 2.5 of its shadow radii (`RINGS.prey`). Solid or dashed says which side it's on without relying on color.

A danger ring is at its brightest from 3 of its radii in, and fades to a floor (`RINGS.floor`, 0.3) by 12. Prey rings stay at that floor. Both fade out between 16 and 32 of your reach radii from you (`RINGS.range`), and arrows at the screen edge take over for black holes off screen. However far you zoom out, a ring is drawn at least 12 px in radius (`RINGS.minPixels`) and 1.5 px thick (`RINGS.width`). The screen edges glow red as you get close to something heavier.

**Changing sides.** You lose mass all the time and gain it in bursts, and so do rivals, so the balance can tip either way. When a black hole within ring range changes sides, its ring flares and swells (only flares, with reduced motion) for 1.2 s (`SIDE_CHANGE.flash`), its tint crossfades, and two hummed notes play: up a fourth when it becomes prey, down a tritone when it becomes a threat. The same black hole stays quiet for 4 s of game time after that (`SIDE_CHANGE.cooldown`), so two holes trading places at a near tie don't keep chiming.

The first time you near a heavier black hole, time slows almost to a stop while its ring pulses and a label explains it. The first time you near a lighter one, the same happens with its dashed ring and a ring showing your reach (see [Hints](#hints)).

## Galaxy tiers: why the game scales

Galaxies come in **tiers**. Each tier is `TIER_GROWTH` (1.6×) wider than the one before:

| Tier | Galaxy | Radius | Stars | Core mass | Expected arrival mass |
|-----:|--------|-------:|------:|----------:|----------------------:|
| 0 | Sextans Dwarf | 4.0 | 12,000 | 1.40 | 1.00 |
| 0.6 | Pinwheel | 5.3 | 14,414 | 3.26 | 2.33 |
| 1 | Small Magellanic Cloud | 6.4 | 16,288 | 5.73 | 4.10 |
| 1.5 | Sunflower | 8.1 | 18,976 | 11.6 | 8.29 |
| 2 | Triangulum | 10.2 | 22,107 | 23.5 | 16.8 |
| 2.4 | Tadpole | 12.4 | 24,981 | 41.3 | 29.5 |
| 2.6 | Cartwheel | 13.6 | 26,555 | 54.7 | 39.1 |
| 3 | Whirlpool | 16.4 | 30,006 | 96.2 | 68.7 |
| 3.4 | Milky Way | 19.8 | 33,907 | 169 | 121 |
| 4 | Sombrero | 26.2 | 40,728 | 394 | 281 |
| 4.3 | Black Eye | 30.2 | 44,637 | 602 | 430 |
| 5 | Andromeda | 41.9 | 55,280 | 1,614 | 1,153 |
| 5.5 | Centaurus A | 53.1 | 60,000 | 3,267 | 2,333 |
| 6 | Condor | 67.1 | 60,000 | 6,611 | 4,722 |
| 6.4 | Malin 1 | 81.0 | 60,000 | 11,621 | 8,300 |
| 7 | IC 1101 | 107.4 | 60,000 | 27,080 | 19,343 |

The whole-number tiers form the **main path**, which spirals outward from where you start. The fractional tiers are **side trips** placed near a main-path galaxy. The four giants past Andromeda would hold 64,000 to 102,000 stars by the usual formula, but they're capped at 60,000. Their stars are worth as much in total, so each one is worth more. Seven **nebulae** sit beside the legs of the main path. Each is a gas cloud worth 0.3× the next galaxy's arrival mass. Faint **loose stars** fill the space between galaxies, each sized and weighted to match the nearest one.

For a galaxy of radius *G*:

- It expects you to **arrive weighing** `(G / 4)³`. At that mass your reach is a tenth of the galaxy's radius.
- Its **core** weighs `CORE_MASS` (1.4×) the arrival mass. You have to eat roughly 30% of its stars before you can take the core.
- Its **stars** are worth `STARS_MASS` (1.4×) the arrival mass in total. Eating the stars and the core leaves you at about 3.8× arrival, close to the next tier's 1.6³ ≈ 4.1×.

**Stars are worth no more than ones your size.** A star gives you at most what a star of the same kind would in a galaxy expecting `STAR_CAP` (3×) your mass (`starWorth()`). So any galaxy from your size up to a little under a tier ahead feeds you in full, but one far ahead gives you less per star the smaller you are next to it. Without the cap, a big galaxy's stars were worth many times a small one's however small you were (Cartwheel's 17× the starting galaxy's), and flying along Cartwheel's rim from the start outgrew tier 1 in under a minute without eating the home galaxy. Now that flight gains about as much as the same one through the home galaxy, and it's thinner pickings, since a bigger galaxy's stars are spread wider. Rivals follow the same rule, by their own mass.

The universe comes from a fixed seed (`UNIVERSE_SEED`), so every visit has the same layout.

The core of the Milky Way is **Sagittarius A\***, and Andromeda's is **M31\***, the names of the real black holes there (`CORE_NAMES`). Every other core is "the *galaxy* core".

## Past the opening: the endless universe

Past IC 1101 the universe keeps going, in rings around the opening. Ring *n* holds seven structures of about tier *n*, so whichever way you head outward you find things your size. Each ring is 1.6× wider than the last. The structures are built as you come near and let go once you're far away or have long outgrown them, but whatever you ate stays eaten. The details are in [architecture.md](architecture.md#the-endless-universe).

The rules don't change. Each structure is worth what a galaxy of its size is (its core `CORE_MASS`, its stars `STARS_MASS` times the arrival mass). It sometimes has a gas cloud beside it, and it's surrounded by loose stars. What changes is what you're eating. From tier 8 up, the mass that each scale expects of you lines up with the real thing:

| Rings | Scale | Looks like | Expected arrival mass | For comparison |
|------:|-------|------------|----------------------:|----------------|
| 7–11 | Giant galaxies | Spirals and ellipticals | 1.9×10¹⁰ M☉ at tier 7 | Tier 10 (1.3×10¹² M☉) is about the Milky Way with its dark matter |
| 12–13 | Galaxy groups | A handful of galaxies, a little gas | 2.2×10¹³ M☉ | Groups weigh 10¹³–10¹⁴ M☉ |
| 14–16 | Galaxy clusters | Dozens of galaxies crowding a giant, in hot gas | 3.7×10¹⁴ M☉ | Tier 15 (1.5×10¹⁵ M☉) is about the Virgo or Coma cluster |
| 17–19 | Superclusters | Knots of galaxies strung on threads | 2.6×10¹⁶ M☉ | Tier 18 (10¹⁷ M☉) is about Laniakea, our own supercluster |
| 20+ | Great walls | Long walls of knots and threads | 1.8×10¹⁸ M☉ | Tier 27.8 (10²³ M☉) is all the matter in the observable universe |

**Real names.** Each scale draws on real objects of its kind: giant galaxies (NGC 1600, Cygnus A, Rubin's Galaxy…), Stephan's Quintet and the Leo Triplet, the Virgo, Coma and Bullet clusters, Laniakea and the Shapley Supercluster, the Sloan Great Wall and the Big Ring. Cores have their real black hole's name where it has one: the Virgo Cluster's core is **M87\***, the Coma Cluster's **NGC 4889\***, the Phoenix Cluster's **Phoenix A\***, and Laniakea's is **the Great Attractor**. When a scale runs out of real names, the rest get catalogue designations from their place in the sky, like `SDSS J123456.78+123456.7`, and so does everything beyond the observable universe.

**Fading.** Things you've long outgrown fade away: anything 2.5 tiers below you starts to dim, and at 3.5 tiers it's gone and can't be eaten. The opening fades the same way once you've left it far behind.

## Rivals

| Name | Home galaxy | Starting mass |
|------|-------------|--------------:|
| Sköll | Sextans Dwarf | 0.55 |
| Hati | Small Magellanic Cloud | 2.66 |
| Apep | Triangulum | 11.7 |
| Charybdis | Whirlpool | 48.1 |
| Fenrir | Andromeda | 576 |
| Rahu | Condor | 2,833 |
| Bakunawa | IC 1101 | 9,671 |

A rival's starting mass is a share of its home galaxy's arrival mass. Sköll shares your starting galaxy, begins on the far side of it, and starts out lighter than you.

**Past the opening**, about three structures in ten come with a rival of their own, 0.5–0.7 of their arrival mass. It appears the first time the structure is built, if fewer than 7 rivals are about. These rivals are named for real quasars, black holes feeding hard enough to outshine their galaxies: TON 618, 3C 273, 3C 48, OJ 287, S5 0014+81 and more, then `QSO J…` designations. A rival that isn't hunting you is let go once you've long outgrown it and it's out of sight, or once it's far behind. That makes room for new ones, and it's how the opening's rivals go once you leave it.

### Behaviour

Each rival is always in one of four modes. Each mode moves at its own share of your unboosted thrust (`RIVAL_PACE`).

| Mode | Pace | What it does | Leaves when |
|------|-----:|--------------|-------------|
| **feed** | 0.6 | Circles its chosen galaxy in a tightening orbit, starting at 0.75 of the radius and closing in by 1.5% of the radius per second. It never gets closer than 3× the danger radius of a heavier core. | It has fed for 40 s (`FEED_TIME`), or fewer than 20% of the stars are left. It then switches to **travel**. |
| **travel** | 0.85 | Flies to the center of a newly chosen galaxy. | It is within 0.8 of that galaxy's radius, then switches to **feed**. |
| **hunt** | 1.0 | Chases you, aiming 0.4 s ahead of where you're going. | You get beyond 16 of its reach radii, 12 s pass, you reach 95% of its mass, or you die. It then rests for 10 s and switches to **travel**. |
| **flee** | 1.0 | Runs straight away from you, weaving so it's harder to run down. | You're no longer within range. It then switches to **travel**. |

Fleeing takes priority. A rival flees when you outweigh it and you're within 8 of *your* reach radii (`FLEE_RANGE`).

A rival **starts hunting** when all of these hold:

- you're alive and it isn't resting
- you weigh between 25% (`HUNT_PREY`) and 90% of its mass
- you're within 9 of *its* reach radii (`HUNT_RANGE`).

Because it only hunts prey of at least a quarter of its mass, a hunter is never more than ∛4 ≈ 1.59× your size. Speed scales with size, and your boost is 1.8×, so **boosting always outruns a hunter**. That holds even though boosting costs mass: a full 12-second hunt of boosting with no spin to burn leaves you 81% of your mass, which still keeps the hunter under 1.71× your speed, and any spin you have pays for the boost first, leaving you heavier (see [tuning.md](tuning.md#rivals)).

**Choosing a galaxy.** It skips galaxies with less than 25% of their stars left. It also skips galaxies whose arrival mass is more than 4× off its own mass in either direction. Each remaining galaxy gets a score:

```
score = left · radius / (distance + radius) · (0.3 if it's the current galaxy) · random(0.7–1.3)
```

Here `left` is the share of stars remaining. The highest score wins.

**Avoidance.** In every mode, a rival is pushed away from any heavier black hole within 4× that hole's danger radius, and the push grows as it gets closer. The danger radius is measured at the rival's current pace.

Rivals start with staggered feed timers, so they don't all leave their home galaxies at once.

## Hints

There's no introduction: the game starts straight away and teaches itself as you play.

- **Controls** are shown one at a time as looping gestures that fade in and out until you've done them: drift (the mouse, W A S D, or the touch mode's gesture), then boost (Shift, the right mouse button, or the touch mode's boost), then look around (left-drag, or two fingers). On a touch screen the drift and boost gestures follow the touch mode picked in the settings. Each waits 1.5 s after the last one is done. Anything you've already done counts, so you only see what you haven't found yet. A lesson you leave alone gives up after four loops (about 18 s), fading out as a loop ends, and the next comes on: you don't have to boost, and burning mass to make a hint go away would be a poor lesson.
- **The look key** is taught when it first helps, not with the controls. The first time the compass turns up because you're starving, a held Tab key shows low on the screen (on a touch screen, a finger held on the mass readout, drawn there) until you've opened the map. After that, the first time you zoom the camera out past 2.5× its default distance, a quieter cue shows Tab tapped twice (or two taps on the readout) until you've reset the camera that way. Each waits 1.5 s into its moment and gives way to a control lesson that's showing.
- **Weight** is explained the first time it matters. Nearing a black hole that outweighs you, or one you outweigh, slows time to 4% for about 4.5 s while a label over it says what it means: don't cross a heavier one's ring, and bring a lighter one inside your reach to swallow it.
- What you've learned stays learned when you retry, start over or reload.
- If your system asks for reduced motion, the gestures (the look key's too) are shown still, the ring a slowed moment explains glows steadily instead of pulsing, and a ring that changes sides brightens without swelling.

The thresholds are in `LESSONS` and `SLOW_MOTION` (see [tuning.md](tuning.md#hints)).

## Keeping it immersive

The game is meant to feel like drifting through space, not reading a dashboard. Check any new feature, cue or piece of interface against these, in order:

1. **Say it in the world first.** Light, color, rings, motion and sound before words. The tinted photon rings, the red vignette and the danger growl are the model: they tell you who outweighs you without a single label.
2. **Only when it matters.** A cue that shows while you're doing fine is noise. Prefer a trigger (starving, lost, in danger, something new) over showing it all the time.
3. **On request.** Information you might want but don't need, such as names, distances and the map, appears while you hold a key and goes away when you let go.
4. **Fade with familiarity.** Once you've learned something, stop telling you. The lessons already retire once used; labels and other aids should too.
5. **Keep bookkeeping out of play.** Records, progress, goals and the logbook belong on the pause screen, in the settings menu and on the end card.

Words that stay on screen during play are the exception. Before adding any, look for a way to show it in the world, or make it something you ask for. Settings and menus cost nothing here, so a feature that only adds options (volume, gamepads) needs no such care.

## HUD

The HUD is deliberately sparse. Apart from the hints, nothing pops up during play, and no words stay on screen: names and distances wait until you ask for them with the look key, and the map until you hold it longer. Weight relations show in the world itself: red photon rings and solid rings mean heavier than you, blue photon rings and dashed rings mean prey, and violet means close to your mass (see [Who outweighs whom](#who-outweighs-whom-tints-rings-and-the-vignette)).

- **Top right:** your mass and, under it, the feeding meter.
- **Edge arrows:** for each of the five nearest live black holes that is off screen, an arrow pinned to the screen edge points toward it. Blue means you outweigh it, red means it outweighs you. The arrows are always there; they're color, not words.
- **Compass:** a warm white double chevron at the screen edge that points to the galaxy or structure most worth heading for. It only turns up when you need it: once you've been starving, with the feeding meter near empty (under 8%) for 8 s of game time, so pausing and slowed moments don't count. It fades out again once you're feeding properly (the meter over 20%). It picks somewhere with at least a quarter of its stars left, that suits your mass (not long outgrown, not more than a tier beyond you, where its stars would start to be worth less to you), weighing how much is left, how well it fits and how near it is. It hides while you're inside a galaxy it would pick, while its target is on screen, and once you've been swallowed. Its settings are in `COMPASS` (see [tuning.md](tuning.md#navigation)).
- **Labels:** small, dim names beside the compass, the nearest red arrow and the nearest blue one, with how long it would take to get there at your top speed without boosting ("Sköll 14 s"; for the compass, to the edge of the galaxy). Measured in your own speed, the time means the same at every scale. They're hidden unless you ask: hold the **look key** (**Tab**, or on a touch screen, a finger on your mass in the top-right corner) and they all show, along with the compass even if you aren't starving. The first time a black hole or a place comes up on one of them, its label also shows on its own for 2 s, so something new is introduced once and then left to its arrow.
- **Fading:** the compass and the labels fade in and out over half a second rather than popping.
- **Hints:** control gestures low in the middle of the screen, and labels over a black hole while time is slowed (see [Hints](#hints)).
- **Checkpoint note:** a line under your mass for a few seconds when a checkpoint is saved: a small black hole whose ring spins beside "Saving…" while it's stored, then closes as the line turns into what you swallowed.
- **Place names:** at the top of the screen, the name of a galaxy or structure the first time you're inside it this run, and the name of a new scale ("Galaxy clusters") the first time your mass reaches it.
- **Pause screen and end card:** a thin bar of how far you are toward outweighing the observable universe, on a log scale (your tier out of 27.8), with a faint mark where each scale past the opening starts and the scale you're at named under it ("Galaxies" in the opening). The pause screen shows it for your mass, the end card for your peak mass. It never shows during play.
- **End card:** that bar, then peak mass, stars, cores swallowed, rivals swallowed, and time.
- **Look:** hold **Tab** to see the labels and the compass (see above). It's the look key; on a touch screen, hold a finger on the mass readout for a moment. Tab still moves between buttons in the settings menu and on the end card.
- **The map:** hold the look key a moment longer (0.4 s, `MAP.hold`) and the camera rises up and out over the scene, to 90 of your reach radii (`MAP.distance`), while game time slows to a tenth (`MAP.slow`). Names fade in over the galaxies, structures and rivals in view: places in the warm white of the place names, dimmed once under a quarter of their stars are left (`COMPASS.left`), rivals in the color of their side of you. The galaxy the compass points to gets a dashed warm ring and its name between chevrons, whether or not you're starving. You can still steer, and turn the camera around. Let go and the camera glides back to the angle and zoom you had; a turn or a zoom of your own during the glide takes over. On a touch screen, keep the finger on the mass readout.
- **Camera reset:** tap the look key twice quickly (each tap and the gap under 0.3 s, `MAP.tap`; on a touch screen, two taps on the mass readout) and the camera glides back to its default angle and zoom (`CAMERA_ELEVATION`, `CAMERA_DISTANCE`), after you've zoomed out or turned it to look around.
- **Pause:** **P** or **Esc** pauses the game, and so does opening the settings menu (on a phone, the back button opens it, and closes it again). Switching to another app or tab while you're alive pauses it on every device, so you never come back mid-fight; with a keyboard, switching to another window does too. Game time stops, but you can still turn the camera, and the sound goes muffled. P or Esc carries on, or on a touch screen, a tap.
- **Settings:** a faint gear in the top-left corner opens a menu with tabs:
  - **Game:** Retry (**R**), with what it goes back to, Start over, and Install (see [On the home screen](#touch-controls)).
  - **Sound:** a Sound switch (**M** toggles it), a Volume slider each for Music, Ambience (the wind, the rumble and the growl of danger) and Effects (feeding, chimes and swallows), and a choice of feeding sound. Moving the Effects slider plays the feeding sound so you can hear it. All of it is remembered.
  - **Video:** a quality preset, High, Medium or Low, which draws fewer stars (brightening the rest, so the sky glows as much), a lighter bloom and fewer lensed black holes on the lighter ones, and sets the resolution. Until you pick one, the first launch picks it from how fast its first few seconds run: High (Medium on touch screens), or lower if that's slow. A switch caps the game at 30 frames a second, for battery and heat. Then the resolution (Sharp, Balanced or Fast: up to 2, 1.5 or 1 screen pixels per CSS pixel), whether it drops while the frame rate does, a Bloom switch, and Full screen where the browser offers it. All of it is remembered.
  - **Touch** (touch screens only): how you steer (see [Touch controls](#touch-controls)), and a Vibration switch.

## Touch controls

Two fingers always orbit and zoom the camera. What one finger does is a choice in the Touch tab of the settings menu, which is remembered:

| Mode | Steer | Boost |
|------|-------|-------|
| **Joystick** (default) | Drag from where your finger lands. Further means more thrust, up to the ring | Drag past the ring |
| **Follow finger** | Touch where you want to go, as with the mouse. Further from you means more thrust | Double-tap and hold |
| **Tilt** | Tilt the phone the way you want to roll. Tipping the top away goes forward | Hold a finger down anywhere |

- The joystick's **Visible** switch hides the ring and knob. It still works the same, from wherever your finger lands.
- **The look key** on a touch screen is a finger held on your mass, in the top-right corner, for 0.3 s: the labels and the compass show until you lift it, and held 0.4 s more, the map opens (see [HUD](#hud)). It's its own spot rather than a long press anywhere, because a finger held still already steers or boosts in every mode. So you can hold it with one thumb and keep steering with the other.
- Tilt is measured from how you held the phone when you picked it. Retrying, starting over, or picking Tilt again takes that again (re-centres it). On iOS the browser asks for permission to use the motion sensors the first time. Tilt needs a motion sensor and a page served over https; without them it's greyed out and the joystick is used.
- **The screen stays awake** while you play and aren't paused, so steering by tilt never lets it dim and lock.
- **The back button** (Android's) opens the settings menu, which pauses, and closes it again. A third press in a row, without touching the screen between, leaves the page as usual.
- **Vibration.** Where the browser can vibrate (Android, not iOS), the phone buzzes when you swallow a core or a rival (more for a bigger meal), ticks once as a nearby black hole becomes prey and twice as one becomes a threat, and pulses with the danger growl near anything heavier, longer and faster the closer you are. It's the world talking through your hand rather than the HUD, like the sound. It's quiet while paused and under reduced motion, and the Touch tab's **Vibration** switch turns it off (`HAPTICS` in `config.js`).
- **On the home screen.** The game has a web manifest and icons, so a phone browser can install it; from there it opens full-screen, without the browser's bars. The browser's own way is buried in its menu, so the Game tab has an **Install** button: in Chrome and other Chromium browsers it opens their install dialog (on a desktop too). Where the browser offers no dialog, phones get **Add to home screen** instead, which says how: Safari's Share menu on iOS, the browser's menu elsewhere. The button goes once the game is installed, and isn't there when it's running installed.

## Sound

Sound also carries information, so the screen can stay quiet:

- **Wind** gets brighter the faster you drift, and a low **rumble** gets heavier as you grow.
- **Feeding** sounds like a swirl over a sound you pick in the settings: tuned breath (the default), a drone, rain, a circling whoosh, gulps, or the original crackle. Each star crossing your shadow also plays a soft low hum. Past the Eddington limit, the wind blowing out of your disk hisses over it, louder the more you're blowing out.
- **Danger:** as you near something heavier, a low growl rises and throbs faster, and the music backs off. It tracks the same `danger` value as the red vignette.
- **Changing sides:** when a black hole near you becomes prey, two hummed notes rise a fourth. When it comes to outweigh you, they fall a tritone.
- **Swallowing** a core or rival: a rush as it starts to fall in, then a deep thud, the merger's chirp and a rising chord.
- **Being swallowed:** a falling, wavering tone. Then the chirp, the world goes muffled and the music slows to a crawl until you retry or start over.
- **Somewhere else,** when two other black holes merge, you hear a muffled thud and their chirp, panned toward it and quieter the further away it is.
