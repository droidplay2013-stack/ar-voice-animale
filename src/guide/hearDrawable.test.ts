import { describe, expect, it } from 'vitest';
import { DRAWABLES, getDrawable } from '@/config/drawables';
import { hearDrawable, hearDrawableAmong } from './hearDrawable';

/**
 * Asking the genie out loud for something to draw.
 *
 * The whole catalogue is live in every one of these: forty candidates, not the
 * three on the buttons. That is the point of the feature and it is also what
 * makes it the harder match, so the false positives below matter as much as the
 * hits — each one was measured against the real table before it was written
 * here, and each one changed a rule in the matcher.
 */
const said = (phrase: string): string | undefined => hearDrawable(phrase, DRAWABLES)?.id;

describe('hearing what to draw', () => {
  it('hears a shape named inside a sentence', () => {
    // Nobody says «قطة». A child says what they want in a sentence, so
    // containment is the ordinary case here rather than a concession.
    expect(said('ارسم لي قطة')).toBe('cat');
    expect(said('ارسملي قطة')).toBe('cat');
    expect(said('بدي قطة')).toBe('cat');
    expect(said('قطة')).toBe('cat');
  });

  it('hears the other spellings the table already carried', () => {
    // `phrases` has been on every entry since the table was written, for this.
    expect(said('ارسملي بسة')).toBe('cat');
    expect(said('بدي زهرة')).toBe('flower');
    expect(said('ارسم لي منزل')).toBe('house');
    expect(said('ارسملي هلال')).toBe('moon');
  });

  it('reaches past the three on the buttons', () => {
    // The reason the mode needed ears at all: the offer is three, the
    // catalogue is forty, and speaking is the only way to the other
    // thirty-seven.
    for (const [phrase, id] of [
      ['ارسم شجرة', 'tree'],
      ['ارسملي نجمة', 'star'],
      ['ارسم لي شمس', 'sun'],
      ['ارسملي عصفور', 'bird'],
      ['ارسم قلب', 'heart'],
      ['بدي سيارة', 'car'],
      ['ارسملي سمكة', 'fish'],
      ['ارسم لي كلب', 'dog'],
    ] as const) {
      expect(said(phrase), phrase).toBe(id);
    }
  });

  it('hears a letter asked for by name', () => {
    expect(said('جيم')).toBe('jeem');
    expect(said('ارسم حرف جيم')).toBe('jeem');
    expect(said('ارسملي سين')).toBe('seen');
  });

  it('does not hear a letter in a word that merely resembles its name', () => {
    // «بدي مي» — a child asking their mother for water — is one character from
    // «ميم», and the quiz's own band for a half-said word put it over the
    // floor. The letters' names are ordinary Arabic before they are entries in
    // this table, so a letter has to be named exactly.
    expect(said('بدي مي')).toBeUndefined();
    expect(said('انا تعبان')).toBeUndefined();
    expect(said('ماما وين انتي')).toBeUndefined();
  });

  it('is not confused by the child addressing the genie', () => {
    // This one drew nothing before the rule that a one or two character name
    // must be the whole utterance: «يا» is ياء with its hamza dropped, so it
    // scored as high as «سيارة», and a tie is not a request. «يا فوفو» is how
    // a child talks to the genie, in nearly every sentence.
    expect(said('بدي سيارة يا فوفو')).toBe('car');
    expect(said('ارسملي قطة يا فوفو')).toBe('cat');
  });

  it('still hears a short letter name said on its own', () => {
    // The rule above withholds short names from sentences, not from the child
    // who simply says the letter.
    expect(said('يا')).toBe('yaa');
    expect(said('با')).toBe('baa');
  });

  it('draws nothing for something the table does not have', () => {
    // Heard perfectly; there is no horse. Drawing the nearest thing would put
    // a house in front of a child who asked for a horse, and teach them that
    // speaking does not work. The genie says so instead — see `declineAloud`.
    expect(said('ارسملي حصان')).toBeUndefined();
    expect(said('ارسم لي ديناصور')).toBeUndefined();
    expect(said('بدي طائرة')).toBeUndefined();
  });

  it('draws nothing when two things are named equally well', () => {
    // «قطة ولا كلب؟» is a question, not a request.
    expect(said('قطة ولا كلب')).toBeUndefined();
  });

  it('draws nothing for silence', () => {
    expect(said('')).toBeUndefined();
    expect(said('   ')).toBeUndefined();
  });

  it('forgives the consonants a phone confuses', () => {
    // The second pass, as in the quiz: Android writes «زيم» for «جيم» often
    // enough that the quiz needed a phonetic fold, and the same engine is
    // listening here.
    expect(said('ارسملي سجرة')).toBe('tree');
  });

  it('returns the drawable itself, so the caller can draw it', () => {
    const asked = hearDrawable('ارسم لي قطة', DRAWABLES);

    expect(asked).toBe(getDrawable('cat'));
    expect(asked?.glyph).toBe('🐱');
  });

  describe('across every reading the engine offered', () => {
    const among = (...readings: string[]): string | undefined =>
      hearDrawableAmong(readings, DRAWABLES)?.id;

    it('finds the request a rank below the top guess', () => {
      // The defect this exists for. Chrome returns five readings because its
      // first is often an ordinary sentence asking for nothing, and the studio
      // was reading only that one and declining out loud.
      expect(among('ارسم لي خطة', 'ارسم لي قطة')).toBe('cat');
    });

    it('keeps the better evidence when two readings disagree', () => {
      // The engine ranks by confidence, so the earlier reading wins rather
      // than the later one overwriting it.
      expect(among('ارسم لي قطة', 'ارسم لي كلب')).toBe('cat');
    });

    it('walks past a reading that names nothing', () => {
      expect(among('كيف حالك', 'بدي سيارة يا فوفو')).toBe('car');
    });

    it('still refuses when no reading names anything', () => {
      // Walking the list widens what can be *heard*, never what can be
      // guessed: each reading faces the floor and the tie rule on its own.
      expect(among('ارسم لي حصان', 'ارسملي حصان')).toBeUndefined();
    });

    it('refuses an empty list', () => {
      expect(among()).toBeUndefined();
    });
  });
});
