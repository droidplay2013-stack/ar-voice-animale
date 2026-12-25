import { App } from '@/app/App';
import { supportsImmersiveAR } from '@/platform/Capabilities';
import { startFresh } from '@/platform/freshStart';
import { mountSimulatorLegend } from '@/ui/simulatorLegend';
import './ui/styles/main.css';

// Before the App, and before any renderer: three.js decides which XR path to
// take when it is constructed, and capability detection runs at boot.
//
// **Shipped to production, not only to the dev server.** It used to be gated on
// `import.meta.env.DEV` so the bundler could drop the whole branch, which meant
// the deployed site handed every desktop visitor the «no AR here» screen while
// the same code on the laptop ran the game perfectly. The only people who can
// open the link and try the game at all are, for now, on a desktop — so that
// gate was turning the deployment into a brochure. Reported as «على صفحة vercal
// عند اختيار اللعبة لا تظهر كما في vite».
//
// A phone still never downloads it: the probe runs first and the dynamic
// import is reached only when the browser has no `immersive-ar` to offer, so
// the simulator stays a separate chunk that a real device never asks for. And
// simulating over a working device would hide every bug the phone exists to
// find, so a device that answers yes is left completely alone.
//
// `?xr=off` opts out, to see the real «no AR here» fallback from a desktop.
const simulatorWanted =
  typeof location === 'undefined' || new URLSearchParams(location.search).get('xr') !== 'off';
let simulated = false;

if (simulatorWanted && !(await supportsImmersiveAR())) {
  const { installXRSimulator } = await import('@/dev/XRSimulator');
  installXRSimulator();
  simulated = true;
}

const root = document.getElementById('app');

if (!root) {
  throw new Error('Missing #app root element in index.html');
}

const reload = (): void => location.reload();
const app = new App(root, { reload });

try {
  await app.start();
  // The keys exist whether or not anyone is told about them, and a visitor who
  // is not told has a scene they cannot walk around in. Mounted into the
  // overlay for the same reason the tuning panel is: WebXR composites exactly
  // one element over the camera, so a panel anywhere else is invisible in AR.
  if (simulated) mountSimulatorLegend(app.overlayRoot ?? document.body);
  // **On the deployed site too.** It was for development builds only, so sizes
  // could be set on the laptop and nowhere else: «لماذا قائمة الاحجام غير
  // موجودة؟ اليس الموقع مثل الكود الذي هنا؟».
  //
  // **Inside** the UI layer, and after `app.start()` on purpose.
  //
  // WebXR composites exactly one element over the camera — the overlay root —
  // so a panel anywhere else is invisible in AR, which is the one place the
  // sizes it calibrates actually matter. It used to sit on `document.body`
  // for fear of `UIManager` wiping it, but the manager clears that layer only
  // in `start()` and removes only its own screen element afterwards. Mounting
  // after start is therefore safe, and screen changes leave the panel alone.
  //
  // A panel that cannot be fetched costs the panel. It used to land in the
  // boundary below and replace a game that was already running with its cat.
  try {
    const { mountTuningPanel } = await import('@/dev/TuningPanel');
    mountTuningPanel(app.events, app.overlayRoot ?? document.body);
  } catch (error: unknown) {
    console.warn('[bootstrap] the sizing panel did not load', error);
  }
} catch (error: unknown) {
  // Last-resort boundary: if bootstrapping itself fails there is no UI to show it in.
  console.error('[bootstrap] failed to start', error);
  if (!startFresh({ reload })) {
    root.innerHTML =
    '<section class="screen message"><div class="message__emoji">😿</div>' +
    '<h2 class="message__title">تعذّر تشغيل اللعبة</h2>' +
    '<p class="message__text">حدّث المتصفح وحاول مرة أخرى.</p>' +
    '<button type="button" class="menu__button menu__button--secondary">إعادة المحاولة</button></section>';
    root.querySelector('button')?.addEventListener('click', reload);
  }
}

// Clean teardown on hot reload keeps listeners from stacking up during development.
if (import.meta.hot) {
  import.meta.hot.dispose(() => app.dispose());
}
