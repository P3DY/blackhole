import { describe, expect, it } from 'vitest';
import {
  CHECKPOINT,
  COMPASS,
  BOOST,
  BOOST_COST,
  CAMERA_DISTANCE,
  CAMERA_FARTHEST,
  CORE_MASS,
  DRAIN,
  EDDINGTON,
  FULL_FEED,
  HUNT_PREY,
  HUNT_TIME,
  LESSONS,
  MAX_HOLES,
  MAX_LENSES,
  MAX_WARPS,
  MAP,
  QUALITY,
  REACH,
  RIVAL_PACE,
  SPIN,
  STARS_MASS,
  STAR_CAP,
  STREAM,
  TIER_GROWTH,
  arrivalMass,
  hillsMass,
  radiusOf,
  shadowOf,
  spinEnergy,
  spinWorth,
  tidalRadius,
} from '../src/config.js';
import { spendSpin } from '../src/holes.js';

// The balance rules and capacity limits CLAUDE.md and docs/tuning.md state.
describe('config', () => {
  it('keeps a galaxy worth about one tier of growth', () => {
    expect((1 + STARS_MASS + CORE_MASS) / TIER_GROWTH ** 3).toBeCloseTo(1, 0);
  });

  // The map pulls the camera out to MAP.distance reach radii (map.js). From there, a 16:9 screen (with main.js's 60°
  // field of view) has to show no further than the cells built around you (STREAM.build galaxy radii, each ten of
  // your reach radii once you're their size), and the camera has to stay well short of the far plane (600 reach
  // radii, in game.js) and above the plane by less than OrbitControls allows (its minPolarAngle of 0.15 from
  // straight down, in game.js).
  it('keeps the map within what is built and drawn', () => {
    const halfWidth = MAP.distance * Math.tan(Math.PI / 6) * (16 / 9);
    for (const tier of [0, 7, 20]) {
      const reach = REACH * shadowOf(arrivalMass(radiusOf(tier)));
      expect(halfWidth).toBeLessThan((STREAM.build * radiusOf(tier)) / reach);
    }
    expect(MAP.distance).toBeLessThan(600 / 2);
    expect(MAP.elevation).toBeLessThanOrEqual(Math.PI / 2 - 0.15);
    // A tap toward the camera reset has to end before the map would open.
    expect(MAP.tap).toBeLessThan(MAP.hold);
  });

  // The camera reset's lesson (hints.js) shows once you've zoomed out past LESSONS.zoom times the default distance,
  // so that has to be further out than the default and within how far you can zoom out yourself.
  it('lets you zoom out far enough to be shown the camera reset', () => {
    expect(LESSONS.zoom).toBeGreaterThan(1);
    expect(LESSONS.zoom * CAMERA_DISTANCE).toBeLessThan(CAMERA_FARTHEST * 0.8);
  });

  // A control lesson nobody acts on (hints.js) gives up after LESSONS.loops loops: long enough to be seen, short
  // enough that someone who won't boost isn't stuck with it.
  it('gives up on an unanswered control lesson after a while, at the end of a loop', () => {
    expect(Number.isInteger(LESSONS.loops)).toBe(true);
    expect(LESSONS.loops).toBeGreaterThanOrEqual(2);
    expect(LESSONS.loops * LESSONS.period).toBeGreaterThanOrEqual(10);
    expect(LESSONS.loops * LESSONS.period).toBeLessThanOrEqual(30);
  });

  // Boosting burns spin before mass (spendSpin()), so the worst case is a hole with no spin, where it all comes out
  // of your mass, as the inequality assumes. With any spin, a whole hunt of boosting leaves you at least as heavy.
  it('lets you escape every hunt by boosting', () => {
    const slowest = Math.cbrt(1 / HUNT_PREY) * Math.exp(((DRAIN + BOOST_COST) * HUNT_TIME) / 3) * RIVAL_PACE.hunt;
    expect(slowest).toBeLessThan(BOOST);
    const dt = 1 / 60;
    for (const start of [0, 0.3, 0.7, SPIN.most]) {
      let spin = start;
      let mass = 1;
      for (let t = 0; t < HUNT_TIME; t += dt) {
        const spent = spendSpin(spin, BOOST_COST * dt);
        spin = spent.spin;
        mass *= Math.exp(-DRAIN * dt - spent.cost);
      }
      expect(mass).toBeGreaterThanOrEqual(Math.exp(-(DRAIN + BOOST_COST) * HUNT_TIME) - 1e-9);
    }
  });

  it('keeps the Eddington limit above the drain, and paces a tier at it', () => {
    // Feeding at the limit outgrows the drain even while boosting.
    expect(FULL_FEED).toBeGreaterThan(DRAIN + BOOST_COST);
    // The fastest a galaxy's worth of growth can go: about 38 s at the defaults. Under half a minute the limit
    // hardly bites; over a minute, a tier drags. Spinning flat out makes it worth more, but not much faster.
    const fastestTier = Math.log(TIER_GROWTH ** 3) / (FULL_FEED - DRAIN);
    expect(fastestTier).toBeGreaterThan(30);
    expect(fastestTier).toBeLessThan(60);
    const fastestSpun = Math.log(TIER_GROWTH ** 3) / (FULL_FEED * spinWorth(SPIN.most) - DRAIN);
    expect(fastestSpun).toBeGreaterThan(25);
    // Even the slowest, shortest gust of the wind carries matter out past your reach, where something else can take it.
    const slowest = EDDINGTON.speed * (1 - EDDINGTON.spread);
    const shortest = EDDINGTON.life * (1 - EDDINGTON.spread);
    expect((slowest / EDDINGTON.drag) * (1 - Math.exp(-EDDINGTON.drag * shortest))).toBeGreaterThan(REACH);
    // Matter back from the wind starts falling in slower than the disk, and eases into it.
    expect(EDDINGTON.fall).toBeGreaterThan(0);
    expect(EDDINGTON.fall).toBeLessThan(1);
  });

  // Tidal disruption (TIDE): stars stop flaring around the Milky Way's tier, a little past the Whirlpool's, and in
  // the first galaxies they're torn apart as soon as they're caught.
  it('stops tearing stars apart around the Milky Way’s tier, later the faster a hole spins', () => {
    expect(hillsMass()).toBeGreaterThan(arrivalMass(radiusOf(3)));
    expect(hillsMass()).toBeLessThan(arrivalMass(radiusOf(3.4)));
    expect(tidalRadius(hillsMass())).toBeCloseTo(1);
    expect(tidalRadius(arrivalMass(radiusOf(1)))).toBeGreaterThan(REACH);
    expect(tidalRadius(arrivalMass(radiusOf(5)))).toBeLessThan(1);
    expect(hillsMass(0.5)).toBeGreaterThan(hillsMass(0));
    expect(hillsMass(1)).toBeGreaterThan(hillsMass(0.5));
    expect(tidalRadius(arrivalMass(radiusOf(4)), 1)).toBeGreaterThan(1);
  });

  // Spin (SPIN): a real black hole's spin stops just short of 1, its energy is at most 29% of its mass, and spin is
  // worth having but doesn't upend the balance of a galaxy's worth (1 + STARS_MASS + CORE_MASS).
  it('keeps spin within what a real black hole can have, and worth a little', () => {
    expect(SPIN.most).toBeLessThan(1);
    expect(spinEnergy(1)).toBeCloseTo(1 - Math.SQRT1_2, 12);
    expect(spinEnergy(0)).toBe(0);
    for (const range of [SPIN.cores, SPIN.rivals, SPIN.scatter]) {
      expect(range[0]).toBeGreaterThanOrEqual(0);
      expect(range[1]).toBeLessThanOrEqual(SPIN.most);
    }
    expect(spinWorth(SPIN.most)).toBeLessThanOrEqual(1.3);
    // The shadow stays a shadow: cut no further in than its middle's side of the shift.
    expect(SPIN.flatten + SPIN.shift).toBeLessThan(1);
    expect(SPIN.beam).toBeLessThan(1);
  });

  it('fits slots in the disk pool and warps in the slots', () => {
    expect(MAX_HOLES).toBeLessThanOrEqual(256); // disk owners are a Uint8Array
    expect(MAX_WARPS).toBeLessThanOrEqual(MAX_HOLES);
    expect(MAX_LENSES).toBeLessThanOrEqual(MAX_HOLES);
  });

  it('keeps every Video preset within what the renderer can draw', () => {
    const presets = Object.values(QUALITY);
    for (const { stars, bloom, lenses } of presets) {
      expect(stars).toBeGreaterThan(0);
      expect(stars).toBeLessThanOrEqual(1);
      expect(lenses).toBeGreaterThanOrEqual(1);
      expect(lenses).toBeLessThanOrEqual(MAX_LENSES);
      // Halvings only, and no more than the bloom's five mips allow.
      expect(Number.isInteger(Math.log2(1 / bloom))).toBe(true);
      expect(Math.log2(1 / bloom)).toBeLessThan(5);
    }
    // Each preset draws no more than the one above it.
    for (let i = 1; i < presets.length; i++) {
      expect(presets[i].stars).toBeLessThanOrEqual(presets[i - 1].stars);
      expect(presets[i].lenses).toBeLessThanOrEqual(presets[i - 1].lenses);
      expect(presets[i].bloom).toBeLessThanOrEqual(presets[i - 1].bloom);
    }
  });

  it('stores where you are on leaving by a looser rule than a checkpoint, but not too loose', () => {
    // Under `safe`, so it works while you're eating a galaxy; well over 1 danger radius, where you can't get away.
    expect(CHECKPOINT.leaveSafe).toBeLessThan(CHECKPOINT.safe);
    expect(CHECKPOINT.leaveSafe).toBeGreaterThanOrEqual(1.5);
    expect(CHECKPOINT.leaveGap).toBeGreaterThan(0);
  });

  // The compass shouldn't send you where stars are worth much less to you (starWorth()): at the furthest it points,
  // they still give three quarters of their worth. And it still reaches a whole tier up, the next ring past the
  // opening, once you've nearly eaten your way to it.
  it('points the compass no further ahead than stars still feed you', () => {
    expect(STAR_CAP / COMPASS.fit[1]).toBeGreaterThanOrEqual(0.75);
    expect(COMPASS.fit[1]).toBeGreaterThanOrEqual(TIER_GROWTH ** 3 * 0.95);
    expect(STAR_CAP).toBeGreaterThan(1);
  });
});
