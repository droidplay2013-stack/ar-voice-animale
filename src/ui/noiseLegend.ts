import type { GameContext } from '@/app/GameContext';
import type { DisposableStore } from '@/core/Disposable';
import { noisesCanShareMicrophone } from '@/voice/sharesMicrophone';
import { el } from './Screen';

/**
 * The three noises the dog answers, and what each one makes it do.
 *
 * **The dog's tricks were undiscoverable.** A whistle calls it over, a clap or
 * a snap puts it to sleep and a breath rolls it — and nothing on the screen
 * said so. The letter modes have an effects bar with
 * buttons on it, so a child there finds out by pressing; the dog's screen has
 * only the spoken commands, so the four noises existed for whoever had been
 * told about them and for nobody else. Asked for directly, in the same breath
 * as the tricks themselves: «أضف المؤثرات المتاحة وما تفعله».
 *
 * **Not buttons.** The letter modes' bar presses *are* the effect — the button
 * emits the same event the microphone would. These cannot be: the dog's tricks
 * are driven by what the room actually sounds like, read from the microphone
 * frame by frame, and a button here would have to reach into that. A control
 * that looks like the ones next to it and does nothing is worse than no control
 * at all, so this says what to do with your own mouth and hands, and the child
 * does it.
 *
 * It names the sound first and the trick second, because that is the order the
 * child needs them in: they are looking for something to try, not reading a
 * reference table.
 */
const NOISES: readonly (readonly [string, string])[] = [
  ['🎵 صفير', 'يأتي إليك'],
  ['👏 تصفيقة أو فرقعة', 'ينام'],
  ['💨 نفخة', 'يتدحرج'],
];

/** Shown instead on a phone whose browser will not share the microphone. */
const NEEDS_SERVER: typeof NOISES = [
  ['🎙️ ليسمع الصفير والتصفيق والنفخ', 'اختر «خدمة ElevenLabs» من صفحة البداية'],
];

/**
 * Shown once the animal is actually there.
 *
 * During the opening show the dog is still inside the dust and the child is
 * being asked the name of a letter; a row of tricks beside that question is an
 * invitation to stop listening to it. The same reasoning that keeps «كلّمه»
 * off the microphone chip until there is a him.
 */
export function createNoiseLegend(
  context: GameContext,
  resources: DisposableStore,
): HTMLElement {
  const legend = el(
    'ul',
    { className: 'noises', attrs: { 'aria-label': 'أصوات يفهمها الكلب' } },
    (noisesCanShareMicrophone() ? NOISES : NEEDS_SERVER).map(([noise, does]) =>
      el('li', { className: 'noises__row' }, [
        el('span', { className: 'noises__noise', text: noise }),
        el('span', { className: 'noises__does', text: does }),
      ]),
    ),
  );

  resources.add(
    context.bus.on('guide:intro-started', () => legend.classList.remove('noises--visible')),
  );
  resources.add(
    context.bus.on('guide:intro-finished', () => legend.classList.add('noises--visible')),
  );
  // **And the first command the dog understands, whatever the show did.** A
  // mode entered without an opening show — or one whose show failed somewhere
  // between the dust and the hand-over — still has a dog on the table that
  // answers every noise, and a legend that waits for a beat that never fires
  // is a legend nobody ever sees.
  resources.add(context.bus.on('command:heard', () => legend.classList.add('noises--visible')));

  return legend;
}
