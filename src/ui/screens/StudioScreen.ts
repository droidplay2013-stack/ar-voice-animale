import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el, type Screen } from '../Screen';
import { createEffectsBar } from '../effectsBar';

/**
 * The genie's studio HUD: what it just said, and what the child can pick.
 *
 * It decides nothing. The offer arrives as a fact (`guide:offer`) and a press
 * leaves as an intent (`ui:choice-made`); which letters exist, whether a choice
 * is allowed right now, and what happens next are all somebody else's business.
 * That is what lets the same buttons be replaced by a spoken word later without
 * touching anything below them.
 */
export class StudioScreen implements Screen {
  readonly id = 'studio';
  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const fps = el('span', { className: 'hud__fps', text: '— fps' });
    this.resources.add(
      context.bus.on('perf:sample', (sample) => {
        fps.textContent = `${sample.fps} fps · ${sample.cpuMs.toFixed(1)} ms js`;
      }),
    );

    const back = el('button', {
      className: 'hud__back',
      text: '‹ خروج',
      attrs: { type: 'button', 'aria-label': 'رجوع إلى القائمة' },
    });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    // What the genie is saying, shown as well as spoken: most devices have no
    // Arabic voice, and the line must never be audio-only.
    const line = el('p', { className: 'guide-line' });
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        line.textContent = text;
        line.classList.add('guide-line--visible');
      }),
    );

    // Until the scene is on a surface there is nothing to choose from, only
    // somewhere to put it. The hint appears when a surface is under the aim and
    // goes for good once the child has tapped.
    const hint = el('p', { className: 'ar-hint', text: 'وجّه الكاميرا إلى الطاولة ثم انقر 👆' });
    this.resources.add(
      context.bus.on('ar:surface-found', () => hint.classList.add('ar-hint--visible')),
    );
    this.resources.add(
      context.bus.on('ar:surface-lost', () => hint.classList.remove('ar-hint--visible')),
    );
    this.resources.add(
      context.bus.on('ar:animal-placed', () => hint.classList.remove('ar-hint--visible')),
    );

    const choices = el('nav', {
      className: 'choices',
      attrs: { 'aria-label': 'اختر ما يرسمه المساعد' },
    });
    this.resources.add(
      context.bus.on('guide:offer', ({ offer }) => {
        // An empty offer is not an error: it is the genie saying "not now",
        // while it draws. The row empties rather than going grey, because a
        // greyed button still invites the press it is about to refuse.
        choices.replaceChildren(
          ...offer.map((drawable) => this.createChoice(context, drawable)),
        );
      }),
    );

    // What the child does *to* the shape once it is there, as opposed to what
    // they ask for. Hidden until there is something to play with — an inert
    // control teaches a child that controls are sometimes lies.
    const effects = createEffectsBar(context, this.resources);
    this.resources.add(
      context.bus.on('guide:phase', ({ phase }) => {
        const playable = phase === 'drawing' || phase === 'admiring';
        effects.classList.toggle('effects--visible', playable);
      }),
    );

    // The genie starts talking as soon as its world is built, which is before
    // this screen exists. Announce that someone is listening now, and it will
    // say it again.
    context.bus.emit('ui:studio-ready', {});

    return el('section', { className: 'screen screen--overlay hud' }, [
      el('header', { className: 'hud__bar' }, [back, fps]),
      line,
      hint,
      el('footer', { className: 'hud__footer' }, [effects, choices]),
    ]);
  }



  dispose(): void {
    this.resources.dispose();
  }

  private createChoice(
    context: GameContext,
    drawable: { id: string; glyph: string; name: string },
  ): HTMLElement {
    const button = el(
      'button',
      {
        className: 'choice',
        attrs: { type: 'button', 'aria-label': drawable.name },
      },
      [
        el('span', { className: 'choice__glyph', text: drawable.glyph }),
        el('span', { className: 'choice__name', text: drawable.name }),
      ],
    );
    const onClick = (): void => context.bus.emit('ui:choice-made', { id: drawable.id });
    button.addEventListener('click', onClick);
    this.resources.addFn(() => button.removeEventListener('click', onClick));
    return button;
  }
}
