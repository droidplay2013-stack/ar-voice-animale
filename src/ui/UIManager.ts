import type { GameContext } from '@/app/GameContext';
import { GameStateId } from '@/app/GameState';
import { DisposableStore, type Disposable } from '@/core/Disposable';
import { describeArBlocker } from '@/platform/Capabilities';
import type { Logger } from '@/core/Logger';
import { el, type Screen } from './Screen';
import { ARScreen } from './screens/ARScreen';
import { MenuScreen } from './screens/MenuScreen';
import { EnglishScreen } from './screens/EnglishScreen';
import { PartyScreen } from './screens/PartyScreen';
import { StudioScreen } from './screens/StudioScreen';
import { MessageScreen } from './screens/MessageScreen';
import { PreviewScreen } from './screens/PreviewScreen';

const TOAST_DURATION_MS = 3200;

/**
 * The only module allowed to touch the DOM.
 *
 * It maps game state to a screen and renders notices. It contains no game rules:
 * it never decides *whether* something may happen, only how it looks.
 */
export class UIManager implements Disposable {
  private readonly logger: Logger;
  private readonly resources = new DisposableStore();
  private readonly screens = new Map<GameStateId, () => Screen>();
  private readonly toastLayer: HTMLElement;
  private active: { screen: Screen; element: HTMLElement } | undefined;
  private toastTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly root: HTMLElement,
    private readonly context: GameContext,
  ) {
    this.logger = context.logger.child('UIManager');
    this.toastLayer = el('div', { className: 'toast-layer' });
    this.registerScreens();
  }

  start(): void {
    this.root.replaceChildren(this.toastLayer);
    this.resources.add(this.context.bus.on('state:changed', ({ to }) => this.showScreenFor(to)));
    this.resources.add(
      this.context.bus.on('app:notice', ({ message, tone }) => this.showToast(message, tone)),
    );
    this.resources.add(
      this.context.bus.on('app:error', ({ message }) => this.showToast(message, 'warn')),
    );
    this.showScreenFor(GameStateId.Boot);
  }

  dispose(): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    this.active?.screen.dispose();
    this.active = undefined;
    this.resources.dispose();
    this.root.replaceChildren();
  }

  private registerScreens(): void {
    this.screens.set(GameStateId.Boot, () => new MessageScreen({
      id: 'boot',
      emoji: '🐾',
      title: 'لحظة من فضلك…',
      describe: () => 'نجهّز اللعبة.',
    }));

    this.screens.set(GameStateId.Menu, () => new MenuScreen());

    this.screens.set(GameStateId.Preview, () => new PreviewScreen());

    this.screens.set(GameStateId.Drawing, () => new StudioScreen());
    this.screens.set(GameStateId.Party, () => new PartyScreen());
    this.screens.set(GameStateId.English, () => new EnglishScreen());
    this.screens.set(GameStateId.Arabic, () => new EnglishScreen());

    this.screens.set(GameStateId.Starting, () => new MessageScreen({
      id: 'starting',
      emoji: '📷',
      title: 'نفتح الكاميرا…',
      describe: () => 'اسمح باستخدام الكاميرا حتى يظهر الحيوان في غرفتك.',
    }));

    // Registered for `Scanning` only. `Playing` and `Paused` deliberately have
    // no screen of their own, so this one stays mounted across a tracking blip
    // instead of being rebuilt — see `showScreenFor`.
    this.screens.set(GameStateId.Scanning, () => new ARScreen());

    this.screens.set(GameStateId.Unsupported, () => new MessageScreen({
      id: 'unsupported',
      emoji: '📵',
      title: 'الجهاز غير مدعوم',
      describe: (context) =>
        describeArBlocker(context.capabilities) ?? 'لا يمكن تشغيل الواقع المعزّز على هذا الجهاز.',
      actionLabel: 'رجوع',
    }));

    this.screens.set(GameStateId.Error, () => new MessageScreen({
      id: 'error',
      emoji: '😿',
      title: 'حدث خطأ',
      describe: () => 'صار خطأ غير متوقع. جرّب مرة أخرى.',
      actionLabel: 'إعادة المحاولة',
    }));
  }

  private showScreenFor(state: GameStateId): void {
    const factory = this.screens.get(state);
    if (!factory) {
      // States without a dedicated screen keep the current view — that is how
      // the AR HUD survives `playing` and `paused`.
      this.logger.debug(`no screen registered for state "${state}"`);
      return;
    }

    // Several states legitimately map to the same screen (scanning and playing
    // are both the AR HUD). Rebuilding it would throw away its controls and
    // flash the display every time tracking blinks, so the cheap, un-mounted
    // instance is built, compared and dropped instead.
    const screen = factory();
    if (this.active?.screen.id === screen.id) {
      screen.dispose();
      return;
    }

    this.active?.element.remove();
    this.active?.screen.dispose();

    const element = screen.mount(this.context);
    this.root.insertBefore(element, this.toastLayer);
    this.active = { screen, element };
  }

  private showToast(message: string, tone: 'info' | 'warn'): void {
    if (this.toastTimer) clearTimeout(this.toastTimer);
    const toast = el('div', { className: `toast toast--${tone}`, text: message });
    this.toastLayer.replaceChildren(toast);
    this.toastTimer = setTimeout(() => this.toastLayer.replaceChildren(), TOAST_DURATION_MS);
  }
}
