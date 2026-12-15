import type { GameContext } from '@/app/GameContext';
import type { DisposableStore } from '@/core/Disposable';
import { el } from './Screen';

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

  let volume = 0;
  let ramp: ReturnType<typeof setInterval> | undefined;
  const emit = (): void => context.bus.emit('audio:level', { volume, bass: volume });

  const startShout = (event: Event): void => {
    // Stops the press turning into a scroll or a text selection on a phone,
    // which would cancel the pointerup and leave the shape stuck large.
    event.preventDefault();
    hold(event);
    if (ramp) return;
    // Loud from the first instant, then louder. It used to start at nothing and
    // climb by six hundredths every fiftieth of a second, so a tap — which is
    // what a button invites — moved the letter by a seventh and let it fall
    // straight back. Nobody could see it, and the effect was reported as not
    // working at all. A shout starts loud.
    volume = ONSET;
    emit();
    ramp = setInterval(() => {
      volume = Math.min(volume + 0.06, 1);
      emit();
    }, 50);
  };
  const stopShout = (): void => {
    if (ramp) clearInterval(ramp);
    ramp = undefined;
    volume = 0;
    emit();
  };

  shout.addEventListener('pointerdown', startShout);
  // `pointercancel` matters as much as `pointerup`: a press the browser takes
  // over — a scroll, a back gesture — never sends an up, and the shape would
  // stay big for ever. `pointerleave` used to be here too and had to go: now
  // that the pointer is captured it fires on the slightest drift, which is
  // precisely the press it was meant to preserve.
  const enders = ['pointerup', 'pointercancel'] as const;
  for (const done of enders) shout.addEventListener(done, stopShout);
  resources.addFn(() => {
    shout.removeEventListener('pointerdown', startShout);
    for (const done of enders) shout.removeEventListener(done, stopShout);
    if (ramp) clearInterval(ramp);
  });

  const clap = el(
    'button',
    { className: 'effect effect--clap', attrs: { type: 'button', 'aria-label': 'صفّق ليقفز الشكل' } },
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
  // A hold, like the blow, because a whistle lasts — and the letter stays up
  // for as long as it does.
  const whistle = el(
    'button',
    {
      className: 'effect effect--whistle',
      attrs: { type: 'button', 'aria-label': 'صفّر ليرتفع الحرف' },
    },
    [
      el('span', { className: 'effect__icon', text: '😗' }),
      el('span', { className: 'effect__label', text: 'صفّر' }),
    ],
  );
  const pipe = (strength: number): void => context.bus.emit('audio:whistle', { strength });
  const startWhistle = (event: Event): void => {
    event.preventDefault();
    hold(event);
    pipe(1);
  };
  const stopWhistle = (): void => pipe(0);
  whistle.addEventListener('pointerdown', startWhistle);
  for (const done of enders) whistle.addEventListener(done, stopWhistle);
  resources.addFn(() => {
    whistle.removeEventListener('pointerdown', startWhistle);
    for (const done of enders) whistle.removeEventListener(done, stopWhistle);
    // Put the letter down on the way out, or it hangs in the air over
    // whatever screen comes next.
    pipe(0);
  });

  // A tap, like the clap, because a snap is an instant too. The one thing it
  // shows that nothing else does: the letter has a back. It is fourteen layers
  // deep and spends the rest of its life face on.
  const snap = el(
    'button',
    {
      className: 'effect effect--snap',
      attrs: { type: 'button', 'aria-label': 'فرقع ليدور الحرف' },
    },
    [
      el('span', { className: 'effect__icon', text: '🤌' }),
      el('span', { className: 'effect__label', text: 'فرقعة' }),
    ],
  );
  const onSnap = (): void => context.bus.emit('audio:snap', {});
  snap.addEventListener('click', onSnap);
  resources.addFn(() => snap.removeEventListener('click', onSnap));

  // because breath lasts: the dust scatters for as long as it is held and
  // settles the moment it is let go.
  const blow = el(
    'button',
    {
      className: 'effect effect--blow',
      attrs: { type: 'button', 'aria-label': 'انفخ ليتطاير الغبار' },
    },
    [
      el('span', { className: 'effect__icon', text: '💨' }),
      el('span', { className: 'effect__label', text: 'انفخ' }),
    ],
  );

  const breathe = (strength: number): void => context.bus.emit('audio:blow', { strength });
  const startBlow = (event: Event): void => {
    event.preventDefault();
    hold(event);
    breathe(1);
  };
  const stopBlow = (): void => breathe(0);

  blow.addEventListener('pointerdown', startBlow);
  for (const done of enders) blow.addEventListener(done, stopBlow);
  resources.addFn(() => {
    blow.removeEventListener('pointerdown', startBlow);
    for (const done of enders) blow.removeEventListener(done, stopBlow);
    // Let go of the wind on the way out, or the dust stays scattered over
    // whatever screen comes next.
    breathe(0);
  });

  return el('nav', { className: 'effects', attrs: { 'aria-label': 'مؤثرات' } }, [
    shout,
    clap,
    snap,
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
