import type { GameContext } from '@/app/GameContext';
import type { DisposableStore } from '@/core/Disposable';
import { el } from './Screen';
import { createSnapIcon } from './snapIcon';

/**
 * The two things a child can do to a shape that is already on the table.
 *
 * Shared by the studio and both letter quizzes, because it is the same gesture
 * meaning the same thing in all three: the shape the genie made is *yours* now,
 * and you can shout at it and clap at it. Copying it per screen would have meant
 * three places to keep the pointer handling right, and the pointer handling is
 * the part that is easy to get wrong.
 *
 * Both controls emit the **audio events** rather than any button-shaped event
 * of their own — so when voice lands it replaces the *input* and not the
 * feature. Nothing downstream learns which produced them.
 *
 * Shouting is a **hold**: press and the shape swells for as long as you hold,
 * release and it settles. That is what makes it read as a dial the child is
 * turning rather than a switch — a shout is louder or quieter, not on or off.
 * Clapping is a **tap**, because a clap is an instant.
 */
/**
 * How loud the shout is the instant the button goes down, 0 to 1.
 *
 * Half. Enough that a tap plainly moves the letter, and short of full so that
 * holding it still has somewhere to go.
 */
const ONSET = 0.5;

/** How much a held button climbs every `RAMP_MS`. */
const RAMP_STEP = 0.06;
const RAMP_MS = 50;

/**
 * A button that is **held** — a shout, a whistle, a breath.
 *
 * All three are things the child keeps doing, and the microphone reports all
 * three as a *level*: how loud, how hard, continuously. Two of them used to
 * emit a flat 1 the instant they went down and 0 on release, which is a
 * switch, not a sound — so pressing them could never mean the same thing as
 * doing them, and «اجعلها تفعل عمل المؤثر الصوتي» is exactly that gap.
 *
 * Loud from the first instant and then louder, which is the lesson the shout
 * learned the hard way: starting from nothing made a tap — which is what a
 * button invites — move the letter by a seventh and let it fall straight back,
 * and the effect was reported as not working at all.
 */
function heldDial(
  button: HTMLElement,
  resources: DisposableStore,
  send: (strength: number) => void,
): void {
  let strength = 0;
  let ramp: ReturnType<typeof setInterval> | undefined;

  const down = (event: Event): void => {
    // Stops the press turning into a scroll or a text selection on a phone,
    // which would cancel the pointerup and leave the effect stuck on.
    event.preventDefault();
    hold(event);
    if (ramp) return;
    strength = ONSET;
    send(strength);
    ramp = setInterval(() => {
      strength = Math.min(strength + RAMP_STEP, 1);
      send(strength);
    }, RAMP_MS);
  };
  const up = (): void => {
    if (ramp) clearInterval(ramp);
    ramp = undefined;
    strength = 0;
    send(strength);
  };

  button.addEventListener('pointerdown', down);
  // `pointercancel` matters as much as `pointerup`: a press the browser takes
  // over — a scroll, a back gesture — never sends an up, and the effect would
  // stay on for ever. `pointerleave` used to be here too and had to go: now
  // that the pointer is captured it fires on the slightest drift, which is
  // precisely the press it was meant to preserve.
  for (const done of ENDERS) button.addEventListener(done, up);
  resources.addFn(() => {
    button.removeEventListener('pointerdown', down);
    for (const done of ENDERS) button.removeEventListener(done, up);
    if (ramp) clearInterval(ramp);
    // Let go on the way out, or the letter hangs in the air — or leans, or
    // stays swollen — over whatever screen comes next.
    send(0);
  });
}

const ENDERS = ['pointerup', 'pointercancel'] as const;

export function createEffectsBar(
  context: GameContext,
  resources: DisposableStore,
): HTMLElement {
  const shout = el(
    'button',
    {
      className: 'effect effect--shout',
      attrs: { type: 'button', 'aria-label': 'اصرخ ليكبر الشكل' },
    },
    [
      el('span', { className: 'effect__icon', text: '🗣️' }),
      el('span', { className: 'effect__label', text: 'آآآ' }),
    ],
  );

  heldDial(shout, resources, (volume) =>
    context.bus.emit('audio:level', { volume, bass: volume }),
  );

  const clap = el(
    'button',
    { className: 'effect effect--clap', attrs: { type: 'button', 'aria-label': 'صفّق مرّة واحدة ليقفز الشكل' } },
    [
      el('span', { className: 'effect__icon', text: '👏' }),
      el('span', { className: 'effect__label', text: 'صفّق' }),
    ],
  );
  const onClap = (): void =>
    context.bus.emit('audio:beat', { intensity: 1, timeMs: performance.now() });
  clap.addEventListener('click', onClap);
  resources.addFn(() => clap.removeEventListener('click', onClap));

  // The stand-in for breath, for a device that will not give up a microphone —
  // and for showing the effect at all without one. A hold, like the shout,
  // A hold, like the blow, because a whistle lasts — and the letter dances
  // for as long as it does.
  const whistle = el(
    'button',
    {
      className: 'effect effect--whistle',
      attrs: { type: 'button', 'aria-label': 'صفّر ليرقص الحرف وتتغيّر ألوانه' },
    },
    [
      el('span', { className: 'effect__icon', text: '😗' }),
      el('span', { className: 'effect__label', text: 'صفّر' }),
    ],
  );
  heldDial(whistle, resources, (strength) => context.bus.emit('audio:whistle', { strength }));

  // A tap, like the clap, because a click is an instant too. The one thing it
  // shows that nothing else does: the letter has a back. It is fourteen layers
  // deep and spends the rest of its life face on.
  const tongue = el(
    'button',
    {
      className: 'effect effect--tongue',
      attrs: { type: 'button', 'aria-label': 'صفّق أو فرقع مرّتين بسرعة ليدور الحرف' },
    },
    [
      el('span', { className: 'effect__icon' }, [createSnapIcon()]),
      el('span', { className: 'effect__label', text: 'فرقعة' }),
    ],
  );
  const onTongue = (): void => context.bus.emit('audio:tongue', {});
  tongue.addEventListener('click', onTongue);
  resources.addFn(() => tongue.removeEventListener('click', onTongue));

  // because breath lasts: the dust scatters for as long as it is held and
  // settles the moment it is let go.
  const blow = el(
    'button',
    {
      className: 'effect effect--blow',
      attrs: { type: 'button', 'aria-label': 'انفخ ليميل الحرف ويتطاير الغبار' },
    },
    [
      el('span', { className: 'effect__icon', text: '💨' }),
      el('span', { className: 'effect__label', text: 'انفخ' }),
    ],
  );

  heldDial(blow, resources, (strength) => context.bus.emit('audio:blow', { strength }));

  return el('nav', { className: 'effects', attrs: { 'aria-label': 'مؤثرات' } }, [
    shout,
    clap,
    tongue,
    whistle,
    blow,
  ]);
}

/**
 * Keeps the pointer on the button it started on.
 *
 * Without it a press ends the moment a child's finger drifts a few pixels,
 * which on a phone is most presses — the effect twitches and stops, and looks
 * broken rather than merely missed.
 */
function hold(event: Event): void {
  if (!(event instanceof PointerEvent) || !(event.target instanceof Element)) return;
  try {
    event.target.setPointerCapture(event.pointerId);
  } catch {
    // Some browsers refuse capture for a pointer that has already gone. The
    // press still works; only the sliding finger is lost.
  }
}
