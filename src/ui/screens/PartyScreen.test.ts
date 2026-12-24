import { describe, expect, it } from 'vitest';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { PartyScreen } from './PartyScreen';

describe('the microphone among the songs', () => {
  it('asks for it, shows it open, and lets a song take over', () => {
    const bus = new EventBus<GameEvents>();
    const asked: string[] = [];
    bus.on('ui:music-listen', () => asked.push('listen'));
    const screen = new PartyScreen();
    const root = screen.mount({ bus } as unknown as GameContext);
    const button = (name: string): HTMLButtonElement =>
      [...root.querySelectorAll('button')].find((b) => b.textContent?.includes(name))!;
    const microphone = button('الميكروفون');

    microphone.click();
    expect(asked).toEqual(['listen']);
    expect(microphone.getAttribute('aria-pressed')).toBe('false');

    bus.emit('music:microphone', { open: true });
    expect(microphone.getAttribute('aria-pressed')).toBe('true');

    button('أغنية ١').click();
    expect(microphone.getAttribute('aria-pressed')).toBe('false');

    bus.emit('music:microphone', { open: false });
    expect(root.textContent).toContain('لم يُفتح الميكروفون');
    screen.dispose();
  });
});
