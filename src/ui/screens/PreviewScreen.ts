import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { COMMAND_BUTTONS, createClipButton, createCommandButton } from '../clipControls';
import { createMissionBar } from '../missionBar';
import { el, type Screen } from '../Screen';

/**
 * Transparent overlay shown while the 3D world runs: a back button, a live
 * frame-rate badge, loading progress, and — until the command system lands in
 * phase 9 — one button per available animation so the clips can be inspected.
 *
 * It reads facts (`perf:sample`, `assets:*`) and emits intents. It never
 * measures, loads or animates anything itself.
 */
export class PreviewScreen implements Screen {
  readonly id = 'preview';
  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const back = el('button', {
      className: 'hud__back',
      text: '‹ رجوع',
      attrs: { type: 'button', 'aria-label': 'رجوع إلى القائمة' },
    });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    const status = el('p', { className: 'hud__caption', text: 'جاري تحميل الكلب…' });
    const clipBar = el('nav', { className: 'hud__clips' });

    // What the guide is saying, shown as well as spoken — many devices have no
    // Arabic voice, and the line must never be audio-only.
    const guideLine = el('p', { className: 'guide-line' });
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        guideLine.textContent = text;
        guideLine.classList.add('guide-line--visible');
      }),
    );
    this.resources.add(
      context.bus.on('guide:intro-finished', () => {
        guideLine.classList.remove('guide-line--visible');
      }),
    );

    this.resources.add(
      context.bus.on('assets:progress', ({ ratio }) => {
        status.textContent =
          ratio >= 0 ? `جاري تحميل الكلب… ${Math.round(ratio * 100)}%` : 'جاري تحميل الكلب…';
      }),
    );
    const scrubber = el('div', { className: 'hud__scrubber' });
    this.resources.add(
      context.bus.on('assets:ready', ({ actions, timelineDuration }) => {
        status.textContent = 'جرّب الحركات:';
        clipBar.replaceChildren(
          ...actions.map((clip) =>
            createClipButton(context, clip, (fn) => this.resources.addFn(fn)),
          ),
          // This screen has no microphone chip, so a mission that asks for one
          // of these can only be answered by a button.
          ...COMMAND_BUTTONS.map((entry) =>
            createCommandButton(context, entry, (fn) => this.resources.addFn(fn), 'extra'),
          ),
          this.createIntroButton(context),
        );
        if (timelineDuration > 0) {
          scrubber.replaceChildren(...this.createScrubber(context, timelineDuration));
        }
      }),
    );
    this.resources.add(
      context.bus.on('assets:failed', () => {
        status.textContent = 'تعذّر تحميل النموذج — يظهر شكل مؤقّت.';
      }),
    );

    // Small, and up under the top bar: the animal is the subject and stands in
    // the middle of the frame, so a caption anywhere lower covers it.
    return el('section', { className: 'screen screen--overlay hud' }, [
      el('header', { className: 'hud__bar' }, [back]),
      guideLine,
      createMissionBar(context, this.resources),
      el('footer', { className: 'hud__footer' }, [status, clipBar, scrubber]),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }

  /**
   * Slider across the model's whole animation timeline. Temporary tooling: it
   * is how the real boundaries between actions get read off, so the ranges in
   * `config/animals.ts` stop being guesses. Removed once the clips are settled.
   */
  private createScrubber(context: GameContext, duration: number): HTMLElement[] {
    const readout = el('span', { className: 'hud__time', text: `0.00 / ${duration.toFixed(2)} s` });
    const slider = el('input', {
      className: 'hud__slider',
      attrs: {
        type: 'range',
        min: '0',
        max: duration.toFixed(2),
        step: '0.05',
        value: '0',
        'aria-label': 'الخط الزمني للحركة',
      },
    });

    const onInput = (): void => {
      const seconds = Number(slider.value);
      readout.textContent = `${seconds.toFixed(2)} / ${duration.toFixed(2)} s`;
      context.bus.emit('ui:scrub-requested', { seconds });
    };
    slider.addEventListener('input', onInput);
    this.resources.addFn(() => slider.removeEventListener('input', onInput));

    return [el('label', { className: 'hud__scrub-row' }, [readout, slider])];
  }

  private createIntroButton(context: GameContext): HTMLElement {
    const button = el('button', {
      className: 'hud__clip hud__clip--magic',
      text: '✨ العرض',
      attrs: { type: 'button' },
    });
    const onClick = (): void => context.bus.emit('ui:intro-requested', {});
    button.addEventListener('click', onClick);
    this.resources.addFn(() => button.removeEventListener('click', onClick));
    return button;
  }
}
