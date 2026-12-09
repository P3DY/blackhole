import { COMPASS, arrivalMass } from './config.js';
import { planarDistance } from './holes.js';

// How well a galaxy that expects you to arrive weighing `fit` times your mass suits you: 1 when it's your size,
// half when it's a tier and a half smaller or bigger.
const suitOf = (fit) => 1 / (1 + (Math.log(fit) / Math.log(4)) ** 2);

// Where the compass points you to feed, and whether you're starving enough for it to show (see "The compass" in
// docs/architecture.md). `player` is you, and `eachGalaxy(visit)` calls `visit` with every galaxy record: the
// opening's, then the streamer's. All of this is worked out from the game's state, so none of it is in a
// checkpoint: reset() forgets it, and it's chosen afresh.
export function createCompass({ player, eachGalaxy }) {
  // The galaxy or structure the compass points you toward, chosen now and then by choose().
  let target = null;
  let due = 0; // real seconds until it's chosen again
  // Game seconds your appetite has been under COMPASS.hungry, back to 0 once it tops COMPASS.fed. The compass shows
  // from COMPASS.starve on, so it only turns up when you've run out of things to eat.
  let hunger = 0;

  // Where you should head to feed, much as a rival judges it (pickGalaxy() in rivals.js), but without the
  // randomness and with the one already chosen favoured (COMPASS.stick). If you're inside one that would do, it's
  // that one, and the compass hides. Null if nothing near suits you.
  function choose() {
    const current = target?.dropped ? null : target;
    let best = null;
    let bestScore = 0;
    let home = null;
    let homeScore = 0;
    eachGalaxy((galaxy) => {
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
    });
    target = home ?? best;
  }

  return {
    // Forgets the target and your hunger, for a fresh start or a retry.
    reset() {
      target = null;
      due = 0;
      hunger = 0;
    },

    // While you're alive: chooses the target again every COMPASS.every real seconds, or at once if its record
    // was dropped.
    update(frameDelta) {
      due -= frameDelta;
      if (due <= 0 || target?.dropped) {
        choose();
        due = COMPASS.every;
      }
    },

    // After feeding, with the frame's game time: counts how long you've gone hungry.
    digest(delta) {
      if (player.state !== 'alive' || player.appetite > COMPASS.fed) hunger = 0;
      else if (player.appetite < COMPASS.hungry) hunger += delta;
    },

    // Whether you've gone hungry long enough for the compass to show.
    get starving() {
      return hunger >= COMPASS.starve;
    },

    // The target for the HUD, or null while it should hide: you aren't alive, or you're inside it.
    shown() {
      if (player.state !== 'alive' || !target || target.dropped) return null;
      return planarDistance(target, player.position) < target.radius ? null : target;
    },
  };
}
