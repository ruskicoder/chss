import 'chessground/assets/chessground.base.css';
import 'chessground/assets/chessground.cburnett.css';
import './ui/pieces-chss-modern.css';
import './ui/pieces-chss-classic.css';
import './ui/pieces-chss-flat.css';
import './ui/pieces-chss-outline.css';
import './style.css';
import { MAIA_DOWNLOAD_SIZE } from './engine/maia';
import { FLAVOUR } from './flavour';
import { startApp } from './ui/app';
import { initLayout } from './ui/layout';

const app = startApp();
initLayout();

// The Android apps say what they are in Settings, About.
if (FLAVOUR !== 'web') {
  const credits = document.getElementById('appCredits');
  if (credits) {
    credits.textContent =
      (FLAVOUR === 'offline'
        ? 'Android app, offline edition: everything is inside the app, and it never uses the internet.'
        : `Android app, lite edition: the human model and ONNX Runtime (${MAIA_DOWNLOAD_SIZE}) are downloaded from the CHSS site when first used, and kept on this device.`) +
      ' Built with Capacitor (MIT).';
    credits.hidden = false;
  }
}

// The Android apps have no service worker: their files are on the device.
if (FLAVOUR === 'web' && 'serviceWorker' in navigator && import.meta.env.PROD) {
  const sw = navigator.serviceWorker;
  // When a new worker takes over after a deploy, reload once into the new
  // version, keeping the game. On a first visit the first worker claiming
  // the page is not an update, so that one change is skipped.
  let hadController = !!sw.controller;
  let reloading = false;
  const reload = () => {
    if (reloading) return;
    reloading = true;
    app.saveForReload();
    location.reload();
  };
  sw.addEventListener('controllerchange', () => {
    if (!hadController) {
      hadController = true;
      return;
    }
    if (reloading) return;
    if (app.canReloadNow()) reload();
    else app.notice('A new version of CHSS is ready.', { label: 'Reload', run: reload });
  });

  window.addEventListener('load', () => {
    sw.register(import.meta.env.BASE_URL + 'sw.js', { scope: import.meta.env.BASE_URL, updateViaCache: 'none' })
      .then((reg) => {
        // Long-open tabs: look for a new deploy when the tab comes back.
        document.addEventListener('visibilitychange', () => {
          if (document.visibilityState === 'visible') reg.update().catch(() => {});
        });
      })
      .catch((e) => {
        console.error('[chss] service worker:', e);
      });
  });
}
