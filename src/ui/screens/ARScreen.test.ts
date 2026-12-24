import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { ARScreen } from './ARScreen';

/**
 * The dog mode's HUD, and the letter the genie asks before the dog arrives.
 *
 * The tiles are the way through that is not the microphone. The animal is on
 * the far side of the question, so a refused microphone, a noisy room or an
 * accent the engine will not take must not be able to leave a child standing
 * in front of it — and this is the mode where exactly that has gone wrong the
 * most. These tests are about the way out, not about the letter.
 *
 * The screen touches nothing but `context.bus`, so this needs no renderer.
 */
function mount(): { root: HTMLElement; bus: EventBus<GameEvents> } {
  const bus = new EventBus<GameEvents>();
  const root = new ARScreen().mount({ bus } as unknown as GameContext);
  return { root, bus };
}

const tiles = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('.choices .choice'),
];
const clips = (root: HTMLElement): HTMLElement => root.querySelector('.hud__clips') as HTMLElement;
const caption = (root: HTMLElement): string =>
  (root.querySelector('.mic__text') as HTMLElement).textContent ?? '';

describe('the dog mode HUD', () => {
  // «لا اريد مونيتور محاكي فيها».
  it('carries no board monitor', () => {
    expect(mount().root.querySelector('.board')).toBeNull();
  });

  it('shows no question until the genie asks one', () => {
    const { root } = mount();
    expect(tiles(root)).toHaveLength(0);
  });

  it('offers a tile for every letter, each naming itself', () => {
    const { root, bus } = mount();
    bus.emit('guide:intro-asked', { letter: 'ك', choices: ['ب', 'ك', 'م', 'س'] });

    expect(tiles(root).map((tile) => tile.textContent)).toEqual(['ب', 'ك', 'م', 'س']);
    // A glyph alone tells a screen reader nothing, and the letter is the whole
    // question — so each tile says which one it is.
    expect(tiles(root).map((tile) => tile.getAttribute('aria-label'))).toEqual([
      'ب',
      'ك',
      'م',
      'س',
    ]);
  });

  it('reports which letter was pressed, not which tile', () => {
    const { root, bus } = mount();
    const answered: string[] = [];
    bus.on('ui:intro-answered', ({ letter }) => answered.push(letter));

    bus.emit('guide:intro-asked', { letter: 'ك', choices: ['ب', 'ك', 'م', 'س'] });
    tiles(root)[1]?.click();

    // Position is shuffled on purpose, so an index would be the one thing the
    // handler must not carry.
    expect(answered).toEqual(['ك']);
  });

  it('takes the question away when it is over', () => {
    const { root, bus } = mount();
    bus.emit('guide:intro-asked', { letter: 'ك', choices: ['ب', 'ك'] });
    expect(tiles(root)).toHaveLength(2);

    bus.emit('guide:intro-asked', { letter: 'ك', choices: [] });
    expect(tiles(root)).toHaveLength(0);
  });

  it('stands the dog toys down while the question is up', () => {
    // The dog is not there yet. A row of buttons that command an animal nobody
    // can see is a row of controls for nothing, and pressing one is the child
    // finding out that buttons sometimes lie.
    const { root, bus } = mount();
    expect(clips(root).classList.contains('hud__clips--away')).toBe(false);

    bus.emit('guide:intro-asked', { letter: 'ك', choices: ['ب', 'ك'] });
    expect(clips(root).classList.contains('hud__clips--away')).toBe(true);

    bus.emit('guide:intro-asked', { letter: 'ك', choices: [] });
    expect(clips(root).classList.contains('hud__clips--away')).toBe(false);
  });

  it('does not tell the child to talk to a dog that is not there yet', () => {
    // Reported as «تظهر كلمة كلمه انا اسمعك في فقرة الترحيب وليس وقتها». The
    // ears open after every line the genie says, the greeting included, and
    // during the greeting the dog is still inside the dust — the thing being
    // asked for is the name of a letter.
    const { root, bus } = mount();
    bus.emit('guide:intro-started', undefined as never);
    bus.emit('voice:listening-changed', { listening: true });

    expect(caption(root)).not.toContain('كلّمه');
    expect(caption(root)).toContain('أجب بصوتك');
  });

  it('names the dog once the genie has handed him over', () => {
    const { root, bus } = mount();
    bus.emit('guide:intro-started', undefined as never);
    bus.emit('guide:intro-finished', undefined as never);
    bus.emit('voice:listening-changed', { listening: true });

    expect(caption(root)).toContain('كلّمه');
  });

  it('repaints the caption when the phase ends with the ears already open', () => {
    // The phase and the ears move independently, so the chip has to be
    // repainted on both — not only when the ears change. Without it the child
    // keeps reading «أجب بصوتك» at a dog that has already arrived.
    const { root, bus } = mount();
    bus.emit('guide:intro-started', undefined as never);
    bus.emit('voice:listening-changed', { listening: true });
    bus.emit('guide:intro-finished', undefined as never);

    expect(caption(root)).toContain('كلّمه');
  });

  it('asks for a press on a screen that opened after the mode did', () => {
    // **Named in the report alongside the quiz: «وفي فقرة الكلب لا يطلبها
    // ايضا».** `startAR` announces what the game can hear, and `state:changed`
    // mounts this screen afterwards — so on the browser's recogniser, where
    // nothing opens the ears but this chip, no announcement ever reached the
    // screen and the chip was never there to press. The comment a few lines
    // into `ARScreen` had already named the hazard; the bus now carries the
    // fact instead of each screen working around it.
    const bus = new EventBus<GameEvents>();
    bus.remember('voice:listening-changed', 'voice:availability');
    bus.emit('voice:availability', { available: true });
    bus.emit('voice:listening-changed', { listening: false, reopens: false });

    const root = new ARScreen().mount({ bus } as unknown as GameContext);
    const chip = root.querySelector('.mic') as HTMLElement;

    expect(chip.classList.contains('mic--visible'), 'the chip never appeared').toBe(true);
    expect(caption(root)).toContain('اضغط');
  });
});
