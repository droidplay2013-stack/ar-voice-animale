import type { GameEventBus } from '@/app/GameContext';
import { DisposableStore, type Disposable } from '@/core/Disposable';
import { GameStateId } from '@/app/GameState';
import { MAX_SCENE_SCALE, MIN_SCENE_SCALE, readSceneScale } from '@/world/sceneScale';

/**
 * Sliders for the sizes that can only be judged by looking at them.
 *
 * How big the guide should be, how fine the dust, how tall a letter, how large
 * the animal — none of these have a right answer that can be derived. They are
 * decisions about how the thing reads on screen, and the only honest way to
 * make one is to move a slider while watching.
 *
 * On the laptop and on the deployed site alike. It emits `dev:tuning-changed` and nothing else: the
 * panel never touches the scene, so a session that never mounts it behaves
 * exactly as if the panel did not exist. The numbers it produces are meant to
 * be copied back into `config/animals.ts` and the effect classes once settled.
 *
 * It mounts into `document.body`, outside the UI layer, because `UIManager`
 * replaces that layer's children on every screen change and would take the
 * panel with it.
 */

// Keeps the project's old name on purpose. The name changed; this string is
// a key in a child's browser, and renaming it would silently discard what
// they had already chosen.
const STORAGE_KEY = 'ar-voice-animals:tuning';

interface Control {
  readonly key: keyof Tuning;
  readonly label: string;
  readonly min: number;
  readonly max: number;
}

export interface Tuning {
  /** The whole scene, so it can be matched to a real desk. */
  scene: number;
  guide: number;
  particles: number;
  letters: number;
  animal: number;
  nebula: number;
  guideHeight: number;
  spread: number;
  /** How much can be seen through the drawn stone: 0 solid, 1 barely there. */
  gemGlass: number;
  /**
   * How much light the stone throws into the air, 1 being the built-in amount.
   *
   * A slider rather than a constant because it is the one part of that effect
   * nobody can settle from a desk chair: a bright kitchen swallows it and a dim
   * bedroom can be washed out by it. 0 removes it.
   */
  gemGlow: number;
  /** The party's dance floor, independent of everything else. */
  stage: number;
  /** The genie at the party, which is a different creature from the desk one. */
  partyGuide: number;
}

const DEFAULTS: Tuning = {
  scene: 1,
  guide: 1,
  particles: 1,
  letters: 1,
  animal: 1,
  nebula: 1,
  guideHeight: 1,
  spread: 1,
  gemGlass: 0,
  gemGlow: 1,
  stage: 1,
  partyGuide: 1,
};

/**
 * Everything that decides whether the scene looks like it belongs on the desk.
 *
 * Sizes *and* positions, because on a surface barely half a metre across the
 * two questions are the same one: a genie that is slightly too high or slightly
 * too far to the left stops looking like it is standing on the table.
 */
const CONTROLS: readonly Control[] = [
  // The ends match `sceneScale`'s own, because this slider and the pinch are
  // one control: a pinch that reached 4 while the slider stopped at 3 would
  // leave the handle parked at its end showing a number the scene was not at.
  { key: 'scene', label: 'حجم المشهد كله', min: MIN_SCENE_SCALE, max: MAX_SCENE_SCALE },
  { key: 'guide', label: 'حجم المساعد', min: 0.3, max: 3 },
  { key: 'guideHeight', label: 'ارتفاع المساعد', min: 0.2, max: 3 },
  { key: 'spread', label: 'المسافة بينهما', min: 0.3, max: 2.5 },
  { key: 'nebula', label: 'اتساع السديم', min: 0.3, max: 2.5 },
  { key: 'letters', label: 'حجم الحروف', min: 0.3, max: 3 },
  { key: 'gemGlass', label: 'شفافية الحجر', min: 0, max: 1 },
  { key: 'gemGlow', label: 'توهّج الحرف', min: 0, max: 2 },
  { key: 'stage', label: 'حجم المسرح', min: 0.3, max: 3 },
  { key: 'partyGuide', label: 'حجم المساعد في الحفلة', min: 0.3, max: 3 },
  { key: 'particles', label: 'حجم الجزيئات', min: 0.3, max: 4 },
  { key: 'animal', label: 'حجم الكلب', min: 0.3, max: 3 },
];

/** Mounts the panel and starts publishing. Dispose to remove it entirely. */
export function mountTuningPanel(bus: GameEventBus, root: HTMLElement = document.body): Disposable {
  const resources = new DisposableStore();
  const tuning = load();

  const panel = document.createElement('aside');
  panel.className = 'tuning';
  panel.dir = 'rtl';

  const header = document.createElement('button');
  header.type = 'button';
  header.className = 'tuning__toggle';
  header.setAttribute('aria-expanded', 'false');

  const body = document.createElement('div');
  body.className = 'tuning__body';

  const publish = (): void => {
    bus.emit('dev:tuning-changed', { ...tuning });
    save(tuning);
  };

  /**
   * The rows whose slider is the live scene size, so a pinch moves them.
   *
   * «حجم المشهد كله» and a two-finger pinch are the same number — the stage's
   * scale — reached two ways. A slider that kept a private copy would show a
   * value the scene was not at the moment anybody pinched, and the next touch
   * of it would yank the scene back to that stale number.
   */
  const sceneRows: Array<{ slider: HTMLInputElement; value: HTMLElement }> = [];

  for (const control of CONTROLS) {
    const row = document.createElement('label');
    row.className = 'tuning__row';

    const name = document.createElement('span');
    name.className = 'tuning__label';
    name.textContent = control.label;

    const value = document.createElement('span');
    value.className = 'tuning__value';
    value.textContent = tuning[control.key].toFixed(2);

    const slider = document.createElement('input');
    slider.type = 'range';
    slider.className = 'tuning__slider';
    slider.min = String(control.min);
    slider.max = String(control.max);
    slider.step = '0.05';
    slider.value = String(tuning[control.key]);

    if (control.key === 'scene') {
      // Opened at the size the scene is actually standing at, not at whatever
      // this panel last stored: the pinch and the automatic fit both move it
      // without this panel being open.
      slider.value = String(readSceneScale());
      value.textContent = Number(slider.value).toFixed(2);
      sceneRows.push({ slider, value });
    }

    const onInput = (): void => {
      tuning[control.key] = Number(slider.value);
      value.textContent = tuning[control.key].toFixed(2);
      // The scene's size has one owner, and this slider is one of three things
      // that ask it to change. See `Game.setSceneScale`.
      if (control.key === 'scene') bus.emit('ar:scene-scale', { value: Number(slider.value) });
      publish();
    };
    slider.addEventListener('input', onInput);
    resources.addFn(() => slider.removeEventListener('input', onInput));

    row.append(name, value, slider);
    body.appendChild(row);
  }

  // Follows the scene rather than telling it: a pinch is the same number.
  resources.add(
    bus.on('ar:scene-scale', ({ value: scale }) => {
      for (const row of sceneRows) {
        row.slider.value = String(scale);
        row.value.textContent = scale.toFixed(2);
      }
    }),
  );

  const reset = document.createElement('button');
  reset.type = 'button';
  reset.className = 'tuning__reset';
  reset.textContent = 'إرجاع';
  const onReset = (): void => {
    Object.assign(tuning, DEFAULTS);
    for (const [index, control] of CONTROLS.entries()) {
      const row = body.children[index] as HTMLElement | undefined;
      const slider = row?.querySelector('input');
      const value = row?.querySelector('.tuning__value');
      if (slider) slider.value = String(tuning[control.key]);
      if (value) value.textContent = tuning[control.key].toFixed(2);
    }
    publish();
    // Last, so that the size it answers with is what the slider is left showing.
    bus.emit('ar:scene-refit', {});
  };
  reset.addEventListener('click', onReset);
  resources.addFn(() => reset.removeEventListener('click', onReset));
  body.appendChild(reset);

  // A live readout of the microphone, under the sliders.
  //
  // The sizes above can be judged by looking at the screen. What the room
  // sounds like cannot: when a child says blowing does not work, the three
  // explanations — nothing reaching the page, reaching it too quietly, or
  // reaching it and being judged a voice — look identical from outside. These
  // three numbers tell them apart in a second, and they are the numbers the
  // thresholds in `MicLevel` and `blowDetector` are set from.
  // **The frame counter, which used to sit in the HUD's own bar.**
  //
  // It was on screen in every mode, over the camera, in a game played by a
  // five-year-old: a number that means nothing to the child, nothing to the
  // parent holding the phone, and everything to whoever is tuning the thing.
  // It belongs with the other developer readouts, behind one press, and the
  // panel now stands where it used to.
  const frames = document.createElement('div');
  frames.className = 'tuning__sound tuning__frames';
  frames.textContent = '— fps';
  resources.add(
    bus.on('perf:sample', ({ fps, frameMs }) => {
      // Our own cost per frame beside the rate: the rate says whether it is
      // smooth, and this says whether there is any headroom left.
      frames.textContent = `${Math.round(fps)} fps · ${frameMs.toFixed(1)} ms js`;
    }),
  );

  const sound = document.createElement('div');
  sound.className = 'tuning__sound';
  sound.textContent = 'الصوت: —';
  body.appendChild(frames);
  body.appendChild(sound);
  let lastShown = 0;
  resources.add(
    bus.on('audio:room', ({ level, blow }) => {
      // Four times a second. Sixty would be unreadable and would also make the
      // panel the most expensive thing on screen.
      const now = performance.now();
      if (now - lastShown < 250) return;
      lastShown = now;
      sound.textContent = `صوت ${level.toFixed(2)} · نفخ ${blow.toFixed(2)}`;
    }),
  );
  resources.add(
    bus.on('voice:room-open', ({ open }) => {
      sound.textContent = open ? 'الميكروفون مفتوح' : 'الميكروفون مرفوض';
    }),
  );

  // A log of what the recogniser actually produced.
  //
  // Five rounds of this were spent guessing at a device nobody here can hold,
  // and each guess fixed something real and left the symptom in place. The
  // three remaining explanations need three different answers and look
  // identical from outside: the engine returns nothing, it returns the wrong
  // words, or it returns the right ones and the matcher refuses them. Written
  // down, the next round is a fix rather than a sixth guess.
  const heard = document.createElement('div');
  heard.className = 'tuning__heard';
  heard.textContent = 'لم يُسمع شيء بعد';
  body.appendChild(heard);

  const lines: string[] = [];
  const note = (text: string): void => {
    lines.unshift(text);
    if (lines.length > 6) lines.pop();
    heard.textContent = lines.join(String.fromCharCode(10));
  };

  resources.add(
    bus.on('voice:partial', ({ transcript, isFinal }) => {
      const said = transcript.trim();
      if (said) note(`${isFinal ? '✓' : '…'} ${said}`);
    }),
  );
  resources.add(bus.on('voice:error', ({ code }) => note(`✕ ${code}`)));

  // Counted rather than logged. A silent round ends roughly every second and a
  // half, so six of them in the log above would push out every word the child
  // actually said — which is the one thing worth reading there.
  const rounds = document.createElement('div');
  rounds.className = 'tuning__rounds';
  rounds.textContent = 'جولات فارغة: 0';
  body.appendChild(rounds);

  let empty = 0;
  resources.add(
    bus.on('voice:round', ({ code }) => {
      empty += 1;
      rounds.textContent = `جولات فارغة: ${empty} · ${code}`;
    }),
  );
  resources.add(
    bus.on('voice:listening-changed', ({ listening }) =>
      note(listening ? '— يسمع' : '— توقّف'),
    ),
  );
  resources.add(bus.on('voice:not-understood', () => note('؟ لم يُفهم')));

  /**
   * Says which state it is in, rather than only what it is.
   *
   * It read «الأحجام ⚙» in both states, so an open panel offered no
   * visible way to shut it: the one control that closes it looked like a title.
   * The close mark is the whole fix — with the header now pinned and on screen
   * at every height the panel can reach, there is always something to press.
   */
  const paint = (open: boolean): void => {
    header.textContent = open ? 'الأحجام ✕' : 'الأحجام ⚙';
    header.setAttribute('aria-expanded', open ? 'true' : 'false');
  };
  paint(false);

  /**
   * **Out of sight wherever there is nothing to tune.**
   *
   * It is mounted once on the overlay layer and lives there for the whole
   * session, so it sat over the start menu as well — a sliver of developer
   * chrome across a screen whose whole job is three large buttons. Every
   * control in it sizes something in a 3D scene, and on the menu there is no
   * scene: the panel is not merely untidy there, it is inert.
   *
   * Hidden rather than unmounted, so a tuning being watched survives a trip
   * back to the menu and is still there, open, on the way in again.
   */
  const SCENE_STATES = new Set<string>([
    GameStateId.Preview,
    GameStateId.Scanning,
    GameStateId.Playing,
    GameStateId.Drawing,
    GameStateId.Party,
    GameStateId.English,
    GameStateId.Arabic,
  ]);
  resources.add(
    bus.on('state:changed', ({ to }) => {
      panel.classList.toggle('tuning--away', !SCENE_STATES.has(to));
    }),
  );

  /** What this panel calls itself on `ui:tool-opened`. */
  const TUNING = 'tuning';

  const shut = (): void => {
    if (!panel.classList.contains('tuning--open')) return;
    panel.classList.remove('tuning--open');
    paint(false);
    root.classList.remove('tuning-open');
  };

  // **Only one sheet of controls over the game at a time.** This panel and the
  // microphone and lamp dials hang from the bar's two opposite corners, and
  // between them they are wider than a phone: on a 360px screen a dial's tray
  // runs 260px from one gutter and this panel 192px from the other, so they
  // overlap by about a hundred however they are arranged.
  //
  // **Closing was not enough, and that is why it was reported twice.** Folded,
  // this panel is still its header strip — and the strip sits exactly where an
  // open tray goes, so «قائمة الأحجام وتعديلها لا تزال تتداخل مع مؤشر المايك
  // والإضاءة» was an adult reaching for a header under a tray. While another
  // tool holds the space this one leaves it entirely, and comes back when the
  // space is given up.
  resources.add(
    bus.on('ui:tool-opened', ({ tool }) => {
      if (tool === TUNING) return;
      shut();
      panel.classList.add('tuning--yielded');
    }),
  );
  resources.add(
    bus.on('ui:tool-closed', ({ tool }) => {
      if (tool !== TUNING) panel.classList.remove('tuning--yielded');
    }),
  );

  const onToggle = (): void => {
    const open = panel.classList.toggle('tuning--open');
    if (open) bus.emit('ui:tool-opened', { tool: TUNING });
    paint(open);
    // Marked on the layer that holds both the panel and the screen, so the
    // setting-up card can stand down while the panel is over its half of the
    // screen. See `.tuning-open .coach` in the stylesheet for why one of the
    // two has to.
    root.classList.toggle('tuning-open', open);
  };
  header.addEventListener('click', onToggle);
  resources.addFn(() => header.removeEventListener('click', onToggle));

  panel.classList.add('tuning--away');
  panel.append(header, body);
  root.appendChild(panel);
  resources.addFn(() => {
    panel.remove();
    root.classList.remove('tuning-open');
  });

  // Publish once so a stored tuning is applied to the world that just started,
  // not only after the first slider is touched.
  publish();

  return resources;
}

function load(): Tuning {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    if (!stored) return { ...DEFAULTS };
    const parsed = JSON.parse(stored) as Partial<Tuning>;
    const tuning = { ...DEFAULTS };
    for (const control of CONTROLS) {
      const value = parsed[control.key];
      if (typeof value === 'number' && Number.isFinite(value)) tuning[control.key] = value;
    }
    // The old default, saved by a panel nobody touched it on: the letters are
    // one solid body now, and seeing through them is a choice again.
    if (tuning.gemGlass === 0.25) tuning.gemGlass = DEFAULTS.gemGlass;
    return tuning;
  } catch {
    // A corrupt or unavailable store is not worth a broken panel.
    return { ...DEFAULTS };
  }
}

function save(tuning: Tuning): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(tuning));
  } catch {
    // Private mode, quota, or no storage at all: tuning simply will not persist.
  }
}
