import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el } from './Screen';

/**
 * The one instruction on the screen while the scene is being put down.
 *
 * Three screens each grew their own copy of a single line that appeared when a
 * surface was found and disappeared when the scene was placed. Three problems
 * came with that shape, and all three were visible on a real phone:
 *
 * 1. **The first ten seconds said nothing.** The line waited for
 *    `ar:surface-found`, so the child holding a phone at a wall — the moment
 *    they most need telling what to do — saw an empty screen and no reason to
 *    move.
 * 2. **It could outlive the scene.** The hint is dismissed by
 *    `ar:animal-placed`; the patience path that reveals the scene after twelve
 *    seconds without a surface never emitted it, and a later `ar:surface-found`
 *    could bring the line back over a lesson already under way.
 * 3. **It never said what was happening**, only what to do, so a phone that
 *    was failing to find anything looked the same as one that had not been
 *    pointed anywhere yet.
 *
 * So this is a small state machine with a latch: **searching → ready → gone,
 * and gone is permanent.** Once the lesson starts nothing about setting it up
 * belongs on the screen, whichever way it got there.
 */

/** What the scene is being put on, which is the only wording that differs. */
export type CoachSurface = 'table' | 'floor';

/**
 * **A table or any flat surface, and «الكاميرا» rather than «جوّالك».**
 *
 * Two corrections in one line, both of them about telling the truth. The game
 * stands its scene on whatever the hit test lands on — a desk, a carpet, the
 * floor, a windowsill — and only the party is fussy, because a two-metre dance
 * floor over a dining table is a tablecloth. Naming the table alone told a child
 * at a bed or on a rug that the game was not for them, which is a false
 * instruction and the most expensive kind: it is given at the one moment they
 * have nothing else to go on.
 *
 * And the thing being moved is the camera. On a laptop running the simulator
 * there is no «جوّال» at all, and the instruction read as nonsense to the one
 * audience most likely to be reading it.
 */
const WORDS: Record<CoachSurface, { searching: string; ready: string }> = {
  table: {
    searching: 'حرّك الكاميرا ببطء فوق طاولة أو أيّ سطح مستوٍ',
    ready: 'انقر على السطح لتبدأ',
  },
  floor: {
    searching: 'حرّك الكاميرا ببطء نحو الأرض',
    ready: 'انقر على الأرض لتبدأ',
  },
};

/**
 * Which fact the mode actually publishes about having found the room.
 *
 * Not a style choice: the two are not interchangeable. `surface` is a hit test
 * landing on something the scene can stand on, which is what the quiz, the
 * studio and the party wait for. `tracking` is only "the device knows where it
 * is", which arrives seconds earlier — the dog's screen is driven by it,
 * because its state machine is, and telling a quiz child to tap a table the
 * moment the phone found its own pose would point them at nothing.
 */
export type CoachSignal = 'surface' | 'tracking';

export interface ArCoach {
  readonly element: HTMLElement;
  dispose(): void;
}

export function createArCoach(
  context: GameContext,
  surface: CoachSurface,
  signal: CoachSignal = 'surface',
): ArCoach {
  const resources = new DisposableStore();
  const words = WORDS[surface];

  // Three dots that travel while it is looking, and stop when it has found
  // something. A child cannot read «أبحث عن سطح», but they can see that the
  // phone is busy — and that it stopped being busy the moment they aimed it
  // at the table, which is the thing being taught.
  const scanner = el('span', { className: 'coach__scanner' }, [
    el('span', { className: 'coach__dot' }),
    el('span', { className: 'coach__dot' }),
    el('span', { className: 'coach__dot' }),
  ]);
  const text = el('span', { className: 'coach__text', text: words.searching });
  const coach = el('div', { className: 'coach coach--visible coach--searching' }, [scanner, text]);

  let placed = false;

  const show = (ready: boolean): void => {
    if (placed) return;
    coach.classList.toggle('coach--ready', ready);
    coach.classList.toggle('coach--searching', !ready);
    text.textContent = ready ? words.ready : words.searching;
  };

  /**
   * The latch, and the reason this is a module rather than four lines in each
   * screen. Every later event is ignored, so nothing can put setting-up
   * instructions back over a lesson in progress.
   */
  const finish = (): void => {
    if (placed) return;
    placed = true;
    coach.classList.remove('coach--visible');
    // Taken out of the layout once the fade is done, so it cannot catch a tap
    // meant for the scene underneath it.
    window.setTimeout(() => coach.remove(), 400);
  };

  if (signal === 'surface') {
    resources.add(context.bus.on('ar:surface-found', () => show(true)));
    resources.add(context.bus.on('ar:surface-lost', () => show(false)));
  } else {
    resources.add(context.bus.on('ar:tracking-changed', ({ tracking }) => show(tracking)));
  }
  resources.add(context.bus.on('ar:animal-placed', finish));
  // Belt and braces: whatever else happened, the genie speaking means the
  // lesson has started, and an instruction about aiming the camera is then
  // simply wrong.
  resources.add(context.bus.on('guide:line', finish));

  return {
    element: coach,
    dispose: () => resources.dispose(),
  };
}
