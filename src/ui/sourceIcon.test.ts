import { describe, expect, it } from 'vitest';
import { ENGINE_LABELS } from '@/voice/hearingPreference';
import { SOURCE_LABELS, type RoomSenseSource } from '@/audio/roomSensePreference';
import { createSourceIcon } from './sourceIcon';

/**
 * The pictures and the names in «حالة الجهاز والمحاكي».
 *
 * Both were asked for in the same breath — «بدل خادم اللعبة اكتب شي واضح…
 * والتوصيف اكتب توصيف واضح. ضع صورة أو رمز للأردوينو» — and both are the kind
 * of thing that rots quietly: a drawing that stops being drawn, a label that
 * goes back to naming the wrong owner.
 */
const SOURCES: readonly RoomSenseSource[] = ['phone', 'board', 'simulated'];

describe('the drawing beside each sound source', () => {
  it('draws one for every source, with nothing missing', () => {
    for (const source of SOURCES) {
      const icon = createSourceIcon(source);
      expect(icon.querySelector('svg'), `no drawing for ${source}`).not.toBeNull();
      expect(icon.className).toBe('asr__icon');
    }
  });

  it('draws the simulated board as the same board, broken', () => {
    // The one stroke that tells the whole truth about it: that shape, with
    // nothing there. If the two ever come out identical the row is claiming a
    // board is plugged in.
    const real = createSourceIcon('board').innerHTML;
    const fake = createSourceIcon('simulated').innerHTML;

    expect(fake).toContain('stroke-dasharray');
    expect(real).not.toContain('stroke-dasharray');
    expect(fake.replace(/ stroke-dasharray="[^"]*"/g, '')).toBe(real);
  });

  it('says nothing to a screen reader the row does not already say', () => {
    expect(createSourceIcon('board').getAttribute('aria-hidden')).toBe('true');
  });

  it('takes its colour from the row, so the chosen one lights up too', () => {
    expect(createSourceIcon('board').innerHTML).toContain('currentColor');
  });
});

describe('what the two hearing engines are called', () => {
  it('does not call somebody else’s service «the game’s server»', () => {
    // The game has no server of its own; it has a proxy to one. A parent
    // reading «our server» cannot tell what their child's voice reaches, nor
    // why it costs anything.
    expect(ENGINE_LABELS.server.where).not.toMatch(/خادم اللعبة/);
    expect(ENGINE_LABELS.server.where).toContain('ElevenLabs');
  });

  it('says the one thing that decides between them', () => {
    // Arabic. It is why the paid one exists, and it was nowhere on the screen.
    expect(ENGINE_LABELS.server.detail).toMatch(/العربية/);
    // And the cost, which a parent is entitled to before choosing it.
    expect(ENGINE_LABELS.server.detail).toMatch(/تكلفة/);
  });

  it('does not promise the browser works on the device', () => {
    // Chrome records and sends to Google. The label said «على الجهاز» once and
    // the first person offline got «لا يصل الإنترنت» on a fine connection.
    expect(ENGINE_LABELS.device.where).not.toMatch(/على الجهاز/);
    expect(ENGINE_LABELS.device.detail).toMatch(/غوغل|إنترنت/);
  });

  it('leaves every source row with words as well as a picture', () => {
    for (const source of SOURCES) {
      expect(SOURCE_LABELS[source].where.length).toBeGreaterThan(3);
      expect(SOURCE_LABELS[source].detail.length).toBeGreaterThan(20);
    }
  });
});
