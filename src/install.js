// Installing the game to the home screen (or as a desktop app), from a button in the settings menu's Game tab, since
// the browser's own way is buried in its menu. Chromium browsers hand the page a `beforeinstallprompt` event, and
// the button shows their install dialog. iOS has no such event, so there the button says how to do it from Safari's
// Share menu, and on other touch screens, from the browser's menu. It hides once the game is installed, and when
// it's running installed.

// Chromium may fire the event before the game has loaded, so it's caught as soon as this module is.
let offer = null;
const onOffer = (event) => {
  offer = event;
  for (const callback of waiting) callback();
};
const waiting = new Set();
if (typeof window !== 'undefined') window.addEventListener('beforeinstallprompt', onOffer);

const IOS = typeof navigator !== 'undefined' && (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));
const HOW_IOS = 'In Safari, tap Share (the square with an arrow), then Add to Home Screen.';
const HOW_MENU = "Open your browser's menu and pick Install app or Add to home screen.";

// Whether the game is running installed, from the home screen.
const installed = () =>
  navigator.standalone === true || (window.matchMedia?.('(display-mode: fullscreen), (display-mode: standalone)').matches ?? false);

// `page` is the Game tab; `touch` whether this is a touch screen.
export function createInstall({ settings, page, touch }) {
  const button = settings.addButton(page, 'Install', '', press);
  let done = installed();

  function draw() {
    // Without an offer, only phones get the button: there it's worth explaining, and a desktop browser without
    // one probably can't install at all.
    const shown = !done && (offer !== null || IOS || touch);
    button.button.hidden = !shown;
    if (!shown) return;
    button.label.textContent = offer || !touch ? 'Install' : 'Add to home screen';
    button.note.textContent = 'Opens full-screen from your home screen, like an app.';
  }

  async function press() {
    if (!offer) {
      button.note.textContent = IOS ? HOW_IOS : HOW_MENU;
      return;
    }
    const prompt = offer;
    offer = null; // each offer can be shown once
    try {
      await prompt.prompt();
      const { outcome } = await prompt.userChoice;
      if (outcome === 'accepted') done = true;
    } catch {
      // the browser wouldn't show it now; it offers again later
    }
    draw();
  }

  const onInstalled = () => {
    done = true;
    offer = null;
    draw();
  };

  waiting.add(draw);
  window.addEventListener('appinstalled', onInstalled);
  settings.onClose(draw); // puts the note back after the instructions were shown
  draw();

  return {
    dispose() {
      waiting.delete(draw);
      window.removeEventListener('appinstalled', onInstalled);
    },
  };
}
