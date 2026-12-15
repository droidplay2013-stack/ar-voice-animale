import { describe, expect, it } from 'vitest';
import { ARABIC_LETTERS } from '@/config/arabic';
import { ARABIC_LINES } from '@/config/arabicLines';
import { ENGLISH_LETTERS } from '@/config/english';
import { ENGLISH_LINES } from '@/config/englishLines';
import { GUIDE_LINES, templatesFor } from '@/config/guideLines';
import { PARTY_LINES } from '@/config/partyLines';
import { DRAWABLES } from '@/config/drawables';
import { pronounce } from './pronounce';

/** Any short vowel, sukun, shadda or tanwin. */
const MARK = /[ً-ْٰ]/;
/** Arabic letters only — what has to be *covered* by a mark somewhere. */
const ARABIC = /\p{Script=Arabic}/u;

describe('pronounce', () => {
  it('gives «حرف» the ending its place in the sentence calls for', () => {
    // The reported fault: the engine put a kasra here, saying *harfi* where the
    // possessive calls for *harfu*. All three of these are the same word doing
    // three different jobs, which is the whole reason a word list cannot fix it.
    expect(pronounce('أحسنت! هذا حرف A 🎉')).toContain('حَرْفُ');
    expect(pronounce('جيم أوّل حرف في جمل')).toContain('حَرْفٍ');
    expect(pronounce('حاضر! سأرسم لك حرف جيم الآن.')).toContain('حَرْفَ');
  });

  it('never leaves «حرف» bare for the engine to guess at', () => {
    for (const line of everySpokenLine()) {
      // A bare «حرف» — no mark on the ف — is exactly the input that produced
      // the wrong reading. Written with the ف's vowel it cannot be guessed at.
      expect(line, `"${line}" leaves «حرف» unvowelled`).not.toMatch(/حرف(?![ً-ْ])/);
    }
  });

  it('strips the emoji rather than handing them to the voice', () => {
    // 🎉 is punctuation for the eye. Some voices read it aloud by name and
    // others stumble over it; neither is what the line means.
    expect(pronounce('أحسنت! هذا حرف جيم 🎉')).not.toMatch(/\p{Extended_Pictographic}/u);
    // A flag is a pair of regional-indicator letters, which some voices spell.
    expect(pronounce('هيا نتعلّم الحروف الإنجليزية! 🇬🇧')).not.toMatch(/[\u{1F1E6}-\u{1F1FF}]/u);
  });

  it('turns the em-dash between a word and its meaning into a pause', () => {
    // «Apple — تفاحة» is one word glossed by another. Read literally the dash
    // becomes a spoken word between them.
    const said = pronounce('A أوّل حرف في Apple — تفاحة');
    expect(said).not.toContain('—');
    expect(said).toContain('Apple، ');
  });

  it('leaves the Latin letters and words alone', () => {
    // The English mode's whole point is hearing the letter called in English.
    expect(pronounce('أحسنت! هذا حرف A 🎉')).toContain('A');
    expect(pronounce('A أوّل حرف في Apple — تفاحة')).toContain('Apple');
  });

  it('passes an invented line through rather than mangling it', () => {
    // The model writes sentences no build step anticipated. Words with no entry
    // must come out exactly as they went in — a half-vowelled guess would be
    // worse than the plain text the engine handles today.
    const invented = 'انظر إلى هذه السحابة الوردية فوق الجبل';
    expect(pronounce(invented)).toBe(invented);
  });

  it('changes nothing on a second pass', () => {
    // The runtime and the recorder each call this on their own copy of a line.
    // If applying it twice differed from applying it once, the manifest key and
    // the lookup key would drift apart and every clip would silently miss.
    for (const line of everySpokenLine()) expect(pronounce(line)).toBe(line);
  });

  it('vowels every line the genie can say offline', () => {
    for (const line of everySpokenLine()) {
      if (!ARABIC.test(line)) continue;
      // Not a check that every word is marked — that would fail on words whose
      // spelling already fixes the reading. It is a check that no line escaped
      // the tables altogether, which is how a new line quietly goes back to
      // being guessed at.
      expect(line, `"${line}" has no vowels at all`).toMatch(MARK);
    }
  });
});

describe('what the genie says about a shape', () => {
  it('agrees with the gender of the shape it names', () => {
    for (const drawable of DRAWABLES) {
      if (drawable.kind !== 'shape') continue;
      const feminine = drawable.gender === 'feminine';

      for (const template of templatesFor(drawable)) {
        const line = template.replace('{name}', drawable.name);
        // The old bank had one set of lines, worded for a feminine noun, and
        // said them about everything: «هذه كلب», «كلب قادمة». Wrong Arabic,
        // spoken aloud to a child who is learning the language from it.
        expect(line, `"${line}" disagrees with ${drawable.name}`).not.toContain(
          feminine ? 'هذا ' : 'هذه ',
        );
        expect(line, `"${line}" disagrees with ${drawable.name}`).not.toContain(
          feminine ? 'قادم!' : 'قادمة!',
        );
      }
    }
  });

  it('gives every shape a gender to agree with', () => {
    for (const drawable of DRAWABLES) {
      if (drawable.kind !== 'shape') continue;
      // A shape added without one silently falls to the feminine set, which is
      // how «هذه كلب» got said in the first place.
      expect(drawable.gender, `${drawable.name} has no gender`).toBeDefined();
    }
  });
});

/** Every sentence a child can hear offline, expanded and pronounced. */
function everySpokenLine(): string[] {
  const lines = new Set([...GUIDE_LINES.greetings, ...Object.values(PARTY_LINES)]);

  for (const entry of ARABIC_LETTERS) {
    lines.add(ARABIC_LINES.correct.replace('{name}', entry.name));
    lines.add(ARABIC_LINES.word.replace('{name}', entry.name).replace('{word}', entry.word));
  }
  for (const entry of ENGLISH_LETTERS) {
    lines.add(ENGLISH_LINES.correct.replace('{name}', entry.letter));
    lines.add(
      ENGLISH_LINES.word
        .replace('{name}', entry.letter)
        .replace('{word}', `${entry.word} — ${entry.arabic}`),
    );
  }
  for (const bank of [ARABIC_LINES, ENGLISH_LINES]) {
    lines.add(bank.welcome);
    lines.add(bank.ask);
    lines.add(bank.again);
  }
  for (const drawable of DRAWABLES) {
    const templates = templatesFor(drawable);
    for (const template of templates) lines.add(template.replace('{name}', drawable.name));
  }
  return [...lines].map(pronounce);
}
