import { describe, expect, it } from 'vitest';
import {
  COSMOS,
  DRAG,
  HAWKING,
  REACH,
  START_MASS,
  STAR_CAP,
  THRUST,
  arrivalMass,
  radiusOf,
  shadowOf,
  starWorth,
} from '../src/config.js';
import { cellAt } from '../src/cosmos.js';
import { buildCellParts, buildOpening } from '../src/fields.js';
import { queryGrid } from '../src/grid.js';

const { plan, parts } = buildOpening();

// What a share of a field's arrival mass a star of it should be worth: its mass over the arrival mass of the place
// it belongs to (the galaxy, the galaxy a nebula leads to, or the galaxy loose stars sit nearest).
const expectShare = (part, arrival) => {
  for (const mass of [part.masses[0], part.masses[part.masses.length - 1]]) {
    expect((part.share * arrival) / mass).toBeCloseTo(1, 6); // masses are float32
  }
};

// Flies a new player (from START_MASS, unboosted at top speed) around one of the opening's galaxies `fraction` of
// the way out, starting on the side facing the start, for `seconds`, eating every star within reach on the spot.
// Ignores the galaxy's turning and the disk's delay, which only slow you down. Returns the mass at the end.
function flyAround(name, fraction, seconds, worth = (mass, part, eater) => starWorth(mass, part.share, eater)) {
  const index = plan.galaxies.findIndex((galaxy) => galaxy.name === name);
  const galaxy = plan.galaxies[index];
  const part = parts[index];
  const field = { grid: part.grid, positions: part.particles.positions, alive: new Float32Array(part.masses.length).fill(1) };
  const home = plan.galaxies[0];
  const radius = fraction * galaxy.radius;
  const dt = 1 / 30;
  let angle = index === 0 ? 0 : Math.atan2(home.z - galaxy.z, home.x - galaxy.x);
  let mass = START_MASS;
  for (let t = 0; t < seconds; t += dt) {
    let gain = 0;
    queryGrid(field, Math.cos(angle) * radius, Math.sin(angle) * radius, REACH * shadowOf(mass), (i) => {
      field.alive[i] = 0;
      gain += worth(part.masses[i], part, mass);
      return true;
    });
    mass = (mass + gain) * Math.exp(-HAWKING * dt);
    angle += ((THRUST / DRAG) * shadowOf(mass) * dt) / radius;
  }
  return mass;
}

describe('what a star is worth', () => {
  it('is worth in full in a galaxy that expects up to STAR_CAP times your mass, and capped beyond', () => {
    const share = 1e-4;
    const arrival = 10;
    const mass = share * arrival;
    expect(starWorth(mass, share, arrival)).toBe(mass);
    expect(starWorth(mass, share, arrival / STAR_CAP)).toBeCloseTo(mass, 12);
    expect(starWorth(mass, share, arrival / (2 * STAR_CAP))).toBeCloseTo(mass / 2, 12);
  });

  it('knows each of the opening’s fields’ share', () => {
    plan.galaxies.forEach((galaxy, i) => expectShare(parts[i], arrivalMass(galaxy.radius)));
    plan.nebulae.forEach((nebula, i) => expectShare(parts[plan.galaxies.length + i], arrivalMass(radiusOf(nebula.tier))));
    // Loose stars are each weighted by the galaxy they're nearest, but all by the same share.
    const loose = parts.at(-1);
    const arrivals = new Set(plan.galaxies.map((galaxy) => Math.fround(loose.share * arrivalMass(galaxy.radius))));
    for (const mass of loose.masses) expect(arrivals.has(mass)).toBe(true);
  });

  it('knows each of a cell’s fields’ share', () => {
    // The first with a gas cloud, so all three kinds are checked.
    let cell = null;
    for (let n = 0; !cell?.nebula; n++) cell = cellAt(COSMOS.firstRing + Math.floor(n / COSMOS.sectors), n % COSMOS.sectors);
    const cellParts = buildCellParts(cell);
    expect(cellParts).toHaveLength(3);
    for (const part of cellParts) expectShare(part, arrivalMass(cell.radius));
  });

  it('leaves the main path alone: every galaxy feeds you in full from its arrival mass down to a third of it', () => {
    plan.galaxies.forEach((galaxy, i) => {
      const part = parts[i];
      for (const eater of [arrivalMass(galaxy.radius), arrivalMass(galaxy.radius) / STAR_CAP]) {
        expect(starWorth(part.masses[0], part.share, eater) / part.masses[0]).toBeCloseTo(1, 6);
      }
    });
  });

  // The shortcut (docs/improvements.md had it): Cartwheel (tier 2.6) is under 5 from the starting galaxy's rim, and
  // its stars were worth 17 times the home galaxy's, so a new player flying along its rim for a minute outgrew
  // tier 1 without eating the home galaxy.
  it('closes the shortcut along Cartwheel’s rim', () => {
    const tierOne = arrivalMass(radiusOf(1));
    const uncapped = (mass) => mass;
    for (const fraction of [0.3, 0.6, 0.9]) {
      expect(flyAround('Cartwheel', fraction, 60, uncapped)).toBeGreaterThan(tierOne); // as it was
      const skipping = flyAround('Cartwheel', fraction, 60);
      expect(skipping).toBeLessThan(1.5);
      // No better than the same flight through the home galaxy.
      expect(skipping).toBeLessThan(flyAround('Sextans Dwarf', fraction, 60) + 0.05);
    }
  });
});
