import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { StudioScreen } from './StudioScreen';

/**
 * The genie's HUD: whether asking out loud is on offer, and why it is not.
 *
 * This mode is the one the fault was reported in, four times, and it had no
 * screen test at all — so every check was «the matcher handles that phrase»
 * and none was «the screen would have said so». The chip is the only surface
 * between a recogniser that cannot run and a parent holding the phone.
 *
 * The screen touches nothing but `context.bus`, so this needs no renderer.
 */
function mount(): { root: HTMLElement; bus: EventBus<GameEvents> } {
  const bus = new EventBus<GameEvents>();
  const root = new StudioScreen().mount({ bus } as unknown as GameContext);
  return { root, bus };
}

const mic = (root: HTMLElement): HTMLElement => root.querySelector('.mic') as HTMLElement;
const micText = (root: HTMLElement): string => root.querySelector('.mic__text')?.textContent ?? '';
const heard = (root: HTMLElement): HTMLElement => root.querySelector('.heard') as HTMLElement;

describe('the studio HUD', () => {
  it('invites the child to ask, once something is listening', () => {
    const { root, bus } = mount();
    expect(mic(root).classList.contains('mic--visible')).toBe(false);

    bus.emit('voice:listening-changed', { listening: true });

    expect(mic(root).classList.contains('mic--visible')).toBe(true);
    expect(mic(root).classList.contains('mic--asleep')).toBe(false);
    expect(micText(root)).toContain('ارسم');
  });

  it('writes down what it heard', () => {
    const { root, bus } = mount();

    bus.emit('voice:partial', { transcript: 'ارسم لي قطة', isFinal: true });

    // Three faults look identical from outside this mode — nothing heard, the
    // wrong words heard, the right words heard and refused — and the words
    // written down are what tells them apart.
    expect(heard(root).classList.contains('heard--visible')).toBe(true);
    expect(root.querySelector('.heard__text')?.textContent).toBe('ارسم لي قطة');
  });

  it('says why when there is no route to the recogniser', () => {
    const { root, bus } = mount();

    // Chrome does not recognise speech on the device. A phone on a dev server
    // over the local network, with no route out, hears perfectly and
    // transcribes nothing — and the genie simply never answers.
    bus.emit('voice:error', { code: 'network', message: 'network' });

    expect(micText(root)).toContain('الإنترنت');
    expect(mic(root).classList.contains('mic--broken')).toBe(true);
  });

  it("passes the browser's own word through for a failure it cannot name", () => {
    const { root, bus } = mount();

    bus.emit('voice:error', { code: 'unknown', message: 'audio-capture' });

    expect(micText(root)).toContain('audio-capture');
  });

  it('leaves the invitation alone for a quiet room', () => {
    const { root, bus } = mount();
    bus.emit('voice:listening-changed', { listening: true });

    bus.emit('voice:error', { code: 'no-speech', message: 'no-speech' });

    expect(mic(root).classList.contains('mic--broken')).toBe(false);
    expect(micText(root)).toContain('ارسم');
  });
});
