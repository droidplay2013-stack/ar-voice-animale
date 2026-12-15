import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el, type Screen } from '../Screen';

export interface MessageScreenOptions {
  readonly id: string;
  readonly emoji: string;
  readonly title: string;
  /** Resolved at mount time so it can include live details (e.g. why AR is blocked). */
  readonly describe: (context: GameContext) => string;
  readonly actionLabel?: string;
}

/**
 * Shared screen for "boot", "unsupported device" and "something went wrong".
 * All three are the same layout, so they share one implementation instead of three.
 */
export class MessageScreen implements Screen {
  readonly id: string;
  private readonly resources = new DisposableStore();

  constructor(private readonly options: MessageScreenOptions) {
    this.id = options.id;
  }

  mount(context: GameContext): HTMLElement {
    const children: HTMLElement[] = [
      el('div', { className: 'message__emoji', text: this.options.emoji }),
      el('h2', { className: 'message__title', text: this.options.title }),
      el('p', { className: 'message__text', text: this.options.describe(context) }),
    ];

    if (this.options.actionLabel) {
      const button = el('button', {
        className: 'menu__button menu__button--secondary',
        text: this.options.actionLabel,
        attrs: { type: 'button' },
      });
      const onClick = (): void => context.bus.emit('ui:exit-requested', {});
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));
      children.push(button);
    }

    return el('section', { className: 'screen message' }, children);
  }

  dispose(): void {
    this.resources.dispose();
  }
}
