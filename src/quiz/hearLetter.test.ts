import { describe, expect, it } from 'vitest';
import { ARABIC_LETTERS } from '@/config/arabic';
import { ENGLISH_LETTERS } from '@/config/english';
import { hearLetter } from './hearLetter';

const CHOICES = ['ج', 'س', 'ق', 'ب'];

/** What the quiz would pass in: the whole taught set. */
const ALPHABET = ARABIC_LETTERS;

describe('hearLetter', () => {
  it('hears the letter named on its own', () => {
    expect(hearLetter('جيم', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('سين', CHOICES, ALPHABET)).toBe('س');
  });

  it('hears it inside a sentence', () => {
    // A child does not answer in one word, and the engine writes down all of
    // it. Every one of these is the same answer.
    expect(hearLetter('هذا حرف جيم', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('أظن أنه الجيم يا فوفو', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('قاف!', CHOICES, ALPHABET)).toBe('ق');
  });

  it('hears the bare letter, which is what a small child says', () => {
    expect(hearLetter('ج', CHOICES, ALPHABET)).toBe('ج');
  });

  it('hears a name whose final hamza the engine dropped', () => {
    // «باء» comes back as «با» far more often than not — both because that is
    // how it is said and because that is how an engine spells it.
    expect(hearLetter('با', CHOICES, ALPHABET)).toBe('ب');
    expect(hearLetter('باء', CHOICES, ALPHABET)).toBe('ب');
  });

  it('hears a letter whose vowel the child held', () => {
    // «جييييم». Children stretch words, and an engine writes down every one of
    // the letters it hears — so the thing that reaches the matcher is not the
    // word in the table.
    expect(hearLetter('جييييم', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('سييين', CHOICES, ALPHABET)).toBe('س');
  });

  it('ignores the diacritics an engine adds on its own', () => {
    expect(hearLetter('جِيم', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('سِينْ.', CHOICES, ALPHABET)).toBe('س');
  });

  it('says nothing rather than guessing', () => {
    // Silence, noise, and a sentence with no letter in it. Picking the nearest
    // letter by spelling turns a misheard word into a wrong answer the child
    // never gave — and being marked wrong for something you did not say is
    // what stops a child answering out loud at all.
    expect(hearLetter('', CHOICES, ALPHABET)).toBeUndefined();
    expect(hearLetter('ماما تعالي', CHOICES, ALPHABET)).toBeUndefined();
    expect(hearLetter('...', CHOICES, ALPHABET)).toBeUndefined();
  });

  it('says nothing when a letter that is not on offer is named', () => {
    // «دال» is a real letter and a real answer — to a different question. The
    // quiz only ever offers four, and answering a fifth is not an answer.
    expect(hearLetter('دال', CHOICES, ALPHABET)).toBeUndefined();
  });

  it('says nothing when two of the four are named at once', () => {
    // A child thinking aloud, not answering. Marking that wrong teaches them
    // that thinking aloud is punished.
    expect(hearLetter('جيم ولا سين؟', CHOICES, ALPHABET)).toBeUndefined();
  });

  it('hears every taught letter when it is on offer', () => {
    // The guard that matters as the alphabet grows: a letter whose name no
    // rule happens to cover is simply unanswerable by voice, and nothing
    // anywhere reports it — the child just speaks and is ignored.
    for (const entry of ARABIC_LETTERS) {
      const offer = [entry.letter, ...CHOICES.filter((c) => c !== entry.letter)].slice(0, 4);
      expect(hearLetter(entry.name, offer, ALPHABET), `${entry.name} was not heard`).toBe(
        entry.letter,
      );
      expect(hearLetter(entry.letter, offer, ALPHABET), `${entry.letter} was not heard`).toBe(
        entry.letter,
      );
    }
  });
});


describe('how forgiving it is', () => {
  it('takes a name the engine got one letter wrong in', () => {
    // What an engine actually returns for a child's «جيم» in a noisy room.
    // Refusing these is why the feature felt deaf.
    expect(hearLetter('جين', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('سيم', CHOICES, ALPHABET)).toBe('س');
    expect(hearLetter('قاق', CHOICES, ALPHABET)).toBe('ق');
  });

  it('takes a name split across two words', () => {
    // An engine unsure of a short word breaks it up.
    expect(hearLetter('جي م', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('سي ن', CHOICES, ALPHABET)).toBe('س');
  });

  it('takes a name the child ran into the next word', () => {
    expect(hearLetter('جيمم', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('الجيم', CHOICES, ALPHABET)).toBe('ج');
  });

  it('still prefers the letter actually said over the one that rhymes', () => {
    // «سين» and «شين» are one character apart, so a forgiving rule matches
    // both. Being forgiving is only safe because the right one scores higher.
    expect(hearLetter('سين', ['س', 'ش', 'ق', 'ب'], ARABIC_LETTERS)).toBe('س');
    expect(hearLetter('شين', ['س', 'ش', 'ق', 'ب'], ARABIC_LETTERS)).toBe('ش');
  });

  it('will not correct a word into a letter it does not even start like', () => {
    // «أين» is one edit from «سين». A child asking their mother «أين الكرة؟»
    // was answering the quiz with س — the single worst failure this can have,
    // because the child is then told they are wrong for something they never
    // said. The opening sound is also the part an engine gets right most
    // reliably, so demanding it agree costs almost nothing.
    expect(hearLetter('أين الكرة', CHOICES, ALPHABET)).toBeUndefined();
    expect(hearLetter('بين', CHOICES, ALPHABET)).toBeUndefined();
  });

  it('is not so forgiving that any word becomes a letter', () => {
    // The price of generosity is false positives, and a child marked wrong for
    // talking to their mother stops talking to the game.
    for (const phrase of ['ماما تعالي', 'انا تعبان', 'بدي مي', 'خلص خلص', 'وين بابا']) {
      expect(hearLetter(phrase, CHOICES, ALPHABET), `"${phrase}" became a letter`).toBeUndefined();
    }
  });

  it('matches a single letter only exactly', () => {
    // «ج» is one character. One character away from it is a different letter,
    // not a mishearing of this one.
    expect(hearLetter('ج', CHOICES, ALPHABET)).toBe('ج');
    expect(hearLetter('ح', CHOICES, ALPHABET)).toBeUndefined();
  });
});

describe('hearLetter in the English mode', () => {
  // The recogniser listens in Arabic, because that is the language the mode is
  // taught in and the one the child is speaking. A child saying "bee" is
  // transcribed «بي» — never `bee` — so the letter's English name is the one
  // thing it will never be matched by.
  it('hears an English letter said the way an Arabic ear writes it', () => {
    const offer = ['A', 'B', 'C', 'D'];
    expect(hearLetter('بي', offer, ENGLISH_LETTERS)).toBe('B');
    expect(hearLetter('سي', offer, ENGLISH_LETTERS)).toBe('C');
    expect(hearLetter('ايه', offer, ENGLISH_LETTERS)).toBe('A');
  });

  it('refuses rather than guesses between two that sound alike', () => {
    // E and I are both «اي» to an Arabic transcriber, and no amount of
    // listening separates them. Offered together, the honest answer is to ask
    // again; offered apart, each is heard perfectly well.
    expect(hearLetter('اي', ['E', 'I', 'B', 'C'], ENGLISH_LETTERS)).toBeUndefined();
    expect(hearLetter('اي', ['E', 'A', 'B', 'C'], ENGLISH_LETTERS)).toBe('E');
  });

  it('hears an English letter said in English', () => {
    // The mode listens in English now, because a child naming an English
    // letter is saying an English word. An Arabic engine transliterating
    // "jay" is guessing, and it guessed wrong often enough that J and B could
    // not be answered aloud at all.
    const offer = ['A', 'B', 'C', 'D'];
    expect(hearLetter('bee', offer, ENGLISH_LETTERS)).toBe('B');
    expect(hearLetter('B', offer, ENGLISH_LETTERS)).toBe('B');
    expect(hearLetter('see', offer, ENGLISH_LETTERS)).toBe('C');
    expect(hearLetter('jay', ['J', 'B', 'C', 'D'], ENGLISH_LETTERS)).toBe('J');
    expect(hearLetter('J', ['J', 'B', 'C', 'D'], ENGLISH_LETTERS)).toBe('J');
  });

  it('hears it inside an English sentence too', () => {
    expect(hearLetter('letter B', ['A', 'B', 'C', 'D'], ENGLISH_LETTERS)).toBe('B');
    // …and the rule earns its keep here. Hunting for bare letters anywhere in
    // a sentence, «a» names A and «c» names C, the two tie, and a child who
    // said the letter perfectly clearly gets «لم أسمعك». Ignoring one-letter
    // names in a long sentence leaves «see» to answer, which is what was said.
    expect(hearLetter('I see a C', ['A', 'B', 'C', 'D'], ENGLISH_LETTERS)).toBe('C');
    expect(hearLetter('the letter jay', ['J', 'B', 'C', 'D'], ENGLISH_LETTERS)).toBe('J');
  });

  it('keeps J and G apart, which an Arabic ear could not', () => {
    // Both are «جي» once transliterated, and offered together they were
    // simply unanswerable. In English they are two different words.
    expect(hearLetter('jay', ['J', 'G', 'B', 'C'], ENGLISH_LETTERS)).toBe('J');
    expect(hearLetter('gee', ['J', 'G', 'B', 'C'], ENGLISH_LETTERS)).toBe('G');
  });

  it('gives every taught English letter something it can be heard as', () => {
    for (const entry of ENGLISH_LETTERS) {
      expect(entry.heard?.length, `${entry.letter} cannot be answered out loud`).toBeGreaterThan(0);
    }
  });
});
