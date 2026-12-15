import { App } from '@/app/App';
import './ui/styles/main.css';

// Before the App, and before any renderer: three.js decides which XR path to
// take when it is constructed, and capability detection runs at boot.
//
// On a laptop this makes AR work from the ordinary URL, with no separate link;
// on a phone it does nothing at all, because a real device is always the better
// device. `import.meta.env.DEV` is tested here, inline, so the bundler can see
// the whole branch is dead in a production build and drop the dynamic import
// with it — gating it on a runtime flag alone still ships the simulator as a
// chunk that can never load.
if (import.meta.env.DEV) {
  const { installXRSimulatorIfUseful } = await import('@/dev/XRSimulator');
  if (await installXRSimulatorIfUseful()) {
    console.info('[dev] AR is simulated — drag to look, WASD to walk, Q/E height, T tracking');
  }
}

const root = document.getElementById('app');

if (!root) {
  throw new Error('Missing #app root element in index.html');
}

const app = new App(root);

try {
  await app.start();
  if (import.meta.env.DEV) {
    // **Inside** the UI layer, and after `app.start()` on purpose.
    //
    // WebXR composites exactly one element over the camera — the overlay root —
    // so a panel anywhere else is invisible in AR, which is the one place the
    // sizes it calibrates actually matter. It used to sit on `document.body`
    // for fear of `UIManager` wiping it, but the manager clears that layer only
    // in `start()` and removes only its own screen element afterwards. Mounting
    // after start is therefore safe, and screen changes leave the panel alone.
    const { mountTuningPanel } = await import('@/dev/TuningPanel');
    mountTuningPanel(app.events, app.overlayRoot ?? document.body);
  }
} catch (error: unknown) {
  // Last-resort boundary: if bootstrapping itself fails there is no UI to show it in.
  console.error('[bootstrap] failed to start', error);
  root.innerHTML =
    '<section class="screen message"><div class="message__emoji">😿</div>' +
    '<h2 class="message__title">تعذّر تشغيل اللعبة</h2>' +
    '<p class="message__text">حدّث المتصفح وحاول مرة أخرى.</p></section>';
}

// Clean teardown on hot reload keeps listeners from stacking up during development.
if (import.meta.hot) {
  import.meta.hot.dispose(() => app.dispose());
}
