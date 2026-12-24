import { describe, expect, it } from 'vitest';
import { ENGINES, ENGINE_LABELS } from '@/voice/hearingPreference';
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
  it('calls them local and cloud, in that order, and names the service', () => {
    // «اجعل الاول التعرف المحلي … والثاني اجعله التعرف السحابي مع ذكر اسم
    // الخدمة». The words are the owner's, so they are held as words.
    expect(ENGINES).toEqual(['device', 'server']);
    expect(ENGINE_LABELS.device.where).toBe('التعرّف المحلي');
    expect(ENGINE_LABELS.device.name).toBe('Web Speech API');
    expect(ENGINE_LABELS.server.where).toBe('التعرّف السحابي');
    expect(ENGINE_LABELS.server.name).toBe('ElevenLabs');
  });

  it('says of the local one that it is free and quick, and that it chimes', () => {
    for (const fact of ['كروم', 'مجّانية', 'سريعة', 'طنطنة', 'أندرويد', 'تقطع صوت اللاعب']) {
      expect(ENGINE_LABELS.device.detail, `«${fact}» is missing`).toContain(fact);
    }
  });

  it('says of the cloud one that it is silent, and what it costs', () => {
    // The connection, the subscription and the second of waiting: what somebody
    // is entitled to know before choosing it.
    for (const fact of ['سحابية', 'لا تُصدر طنطنة', 'إنترنت', 'اشتراك شهري', 'ثانية']) {
      expect(ENGINE_LABELS.server.detail, `«${fact}» is missing`).toContain(fact);
    }
  });

  it('leaves every source row with words as well as a picture', () => {
    for (const source of SOURCES) {
      expect(SOURCE_LABELS[source].where.length).toBeGreaterThan(3);
      expect(SOURCE_LABELS[source].detail.length).toBeGreaterThan(20);
    }
  });
});
