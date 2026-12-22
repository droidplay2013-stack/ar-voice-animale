import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import type { Screen } from './Screen';
import { ARScreen } from './screens/ARScreen';
import { EnglishScreen } from './screens/EnglishScreen';
import { PartyScreen } from './screens/PartyScreen';
import { StudioScreen } from './screens/StudioScreen';

/**
 * The dials, in every mode that has a room to adjust.
 *
 * **Why this test exists.** They were built into the dog mode's HUD and nowhere
 * else, so an adult playing «احزر الحرف» — which is most of the game, and the
 * mode where a noisy room actually ruins the question — had no way to reach
 * them at all, reported as «لا ارى التحكم بالمايكروفون». Nothing failed. The
 * button simply was not on the screen they were looking at, and no test could
 * see that, because each screen's tests only know about their own screen.
 */
const mount = (screen: Screen): HTMLElement =>
  screen.mount({ bus: new EventBus<GameEvents>() } as unknown as GameContext);

const dials = (root: HTMLElement): HTMLElement | null => root.querySelector('.dials__open');
const sliders = (root: HTMLElement): HTMLElement[] => [
  ...root.querySelectorAll<HTMLElement>('.dials__slider'),
];

describe('the dials, in every mode that hears the room', () => {
  it('are on the letter quiz, which is where the noisy room was reported', () => {
    const root = mount(new EnglishScreen());

    expect(dials(root)).not.toBeNull();
    // Both of them: the room is heard here and the dust is drawn here.
    expect(sliders(root)).toHaveLength(2);
    expect(root.querySelector('.dials__mute')).not.toBeNull();
  });

  it('are in «ارسم لي», where the effects are the whole interaction', () => {
    const root = mount(new StudioScreen());

    expect(dials(root)).not.toBeNull();
    expect(sliders(root)).toHaveLength(2);
  });

  it('are in the dog mode', () => {
    const root = mount(new ARScreen());

    expect(dials(root)).not.toBeNull();
    expect(sliders(root)).toHaveLength(2);
  });

  it('offer the party only the dial that does something there', () => {
    // The party follows the music file and never opens the microphone. A
    // sensitivity slider there would be a control that changes nothing — worse
    // than an absent one, because an adult who moves it and sees no effect
    // concludes the whole panel is broken.
    const root = mount(new PartyScreen());

    expect(dials(root)).not.toBeNull();
    expect(sliders(root)).toHaveLength(1);
    expect(root.querySelector('.dials__mute')).toBeNull();
  });

  it('is released by every screen that mounts it', async () => {
    // Read from the sources: a listener left behind is invisible on screen, and
    // each screen's own tests only know about their own screen — which is the
    // same blind spot that let the dials ship in one mode out of four.
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');

    for (const name of ['EnglishScreen', 'StudioScreen', 'PartyScreen', 'ARScreen']) {
      const source = readFileSync(
        join(process.cwd(), `src/ui/screens/${name}.ts`),
        'utf8',
      );

      expect(source, name).toContain('createRoomControls(');
      expect(source, name).toContain('this.resources.addFn(() => dials.dispose())');
    }
  });

  it('sits in the header, beside the way back, in every one of them', () => {
    // Not floating over the scene: the one place a thumb already goes, and the
    // one place that is not where the letter and the dust are.
    for (const screen of [new EnglishScreen(), new StudioScreen(), new ARScreen()]) {
      const root = mount(screen);
      const bar = root.querySelector('.hud__bar') as HTMLElement;

      expect(bar).not.toBeNull();
      expect(bar.querySelector('.dials__open')).not.toBeNull();
    }
  });
});
