import { describe, expect, it, vi } from 'vitest';
import { ENGLISH_ALPHABET, ENGLISH_LETTERS, ENGLISH_QUIZ, getEnglishLetter } from '@/config/english';
import { ARABIC_ALPHABET, ARABIC_LETTERS } from '@/config/arabic';
import { ARABIC_LINES } from '@/config/arabicLines';
import { ENGLISH_LINES } from '@/config/englishLines';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { GlyphGem } from '@/fx/GlyphGem';
import { GuideCharacter } from '@/fx/GuideCharacter';
import { WordFigure } from '@/fx/WordFigure';
import { LetterDust } from '@/fx/LetterDust';
import { LetterQuizSession, type QuizPhase } from './LetterQuizSession';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

function makeSession(random?: () => number) {
  const lines: string[] = [];
  const choices: (readonly string[])[] = [];
  const phases: QuizPhase[] = [];
  const session = new LetterQuizSession(
    silent(),
    { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES },
    {
      onLine: (line) => lines.push(line),
      onChoices: (offer) => choices.push(offer),
      onPhase: (phase) => phases.push(phase),
    },
    random,
  );
  return { session, lines, choices, phases };
}

/** Runs the session forward by `seconds` of frames. */
function run(session: LetterQuizSession, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) session.update(1 / 60);
}

describe('asking the question', () => {
  it('draws the letter in dust and nothing else', () => {
    const form = vi.spyOn(LetterDust.prototype, 'formText');
    const show = vi.spyOn(GlyphGem.prototype, 'show');
    const { session } = makeSession();

    session.start();

    // The stone is the *answer*. Cutting it now would put the crisp letter on
    // the table beside the question, which is the question answered.
    expect(form).toHaveBeenCalledWith(session.currentLetter?.letter, expect.any(Number));
    expect(show).not.toHaveBeenCalled();
    session.dispose();
  });

  it('offers four letters, one of them right', () => {
    const { session } = makeSession();
    session.start();

    expect(session.currentChoices).toHaveLength(4);
    expect(session.currentChoices).toContain(session.currentLetter?.letter);
    expect(new Set(session.currentChoices).size).toBe(4);
    session.dispose();
  });

  it('works through the alphabet rather than repeating itself', () => {
    // Always picks the first of whatever pool it is given. With `seen` consulted
    // that walks the alphabet; without it, the same letter comes up every single
    // time. Real randomness hid that — eight rounds of `Math.random` happened
    // not to repeat, and the test passed with the rule deleted.
    const { session } = makeSession(() => 0);
    session.start();

    const asked = new Set<string>();
    for (let round = 0; round < 8; round++) {
      const letter = session.currentLetter!.letter;
      expect(asked.has(letter), `${letter} was asked twice`).toBe(false);
      asked.add(letter);
      session.answer(letter);
      run(session, 7);
      // The quiz waits for the child now rather than moving on by itself.
      session.next();
    }
    session.dispose();
  });
});

describe('answering', () => {
  it('shows the stone only once the child has named the letter', () => {
    const show = vi.spyOn(GlyphGem.prototype, 'show');
    const { session, phases } = makeSession();
    session.start();
    show.mockClear();

    session.answer(session.currentLetter!.letter);

    // Crisp at last, and only as a reward: the confirmation and the prize are
    // deliberately the same image.
    expect(show).toHaveBeenCalled();
    expect(phases).toContain('correct');
    session.dispose();
  });

  it('takes the buttons away while it celebrates', () => {
    const { session, choices } = makeSession();
    session.start();

    session.answer(session.currentLetter!.letter);

    // Leaving them live invites the child to answer a question that is over.
    expect(choices.at(-1)).toEqual([]);
    session.dispose();
  });

  it('never punishes a wrong answer', () => {
    const show = vi.spyOn(GlyphGem.prototype, 'show');
    const { session, lines, choices } = makeSession();
    session.start();
    show.mockClear();
    const wrong = session.currentChoices.find((letter) => letter !== session.currentLetter?.letter)!;

    session.answer(wrong);

    // No score, no red, no dead end — and the buttons stay up so the child can
    // try again immediately. A child afraid of the buttons stops pressing them.
    expect(lines.at(-1)).toBe(ENGLISH_LINES.again);
    expect(session.currentPhase).toBe('waiting');
    expect(choices.at(-1)).not.toEqual([]);
    expect(show).not.toHaveBeenCalled();
    session.dispose();
  });

  it('says the question still stands after a wrong answer, and only then', () => {
    let wrong = 0;
    const session = new LetterQuizSession(
      silent(),
      { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES },
      { onWrong: () => (wrong += 1) },
    );
    session.start();
    const right = session.currentLetter?.letter as string;
    session.answer(session.currentChoices.find((letter) => letter !== right) as string);
    expect(wrong).toBe(1);
    expect(session.currentPhase).toBe('waiting');

    session.answer(right);
    expect(wrong).toBe(1);
    session.dispose();
  });

  it('ignores an answer when it is not the child’s turn', () => {
    const { session } = makeSession();
    session.start();
    const letter = session.currentLetter!.letter;
    session.answer(letter);

    const phaseAfter = session.currentPhase;
    session.answer(letter);

    // An impatient double tap must not answer the next question before it has
    // been asked.
    expect(session.currentPhase).toBe(phaseAfter);
    session.dispose();
  });
});

describe('teaching the word', () => {
  it('shows what the letter begins, after the celebration', () => {
    const { session, lines } = makeSession();
    session.start();
    const letter = session.currentLetter!;

    session.answer(letter.letter);
    run(session, 3);

    // The letter alone is not the lesson; "A is for apple" is.
    const said = lines.join(' | ');
    // The word already carries its meaning, so one check covers both: the
    // English alphabet folds "Apple — تفاحة" into a single word field, which is
    // what lets Arabic and English share one sentence template.
    expect(said).toContain(letter.word);
    expect(session.currentPhase).toBe('word');
    session.dispose();
  });

  it('shows the thing as a figure, not as a cloud', () => {
    // jsdom has no 2D canvas, so `cut` always fails here and the real path
    // would never run. Faked, because the fallback passing is not evidence that
    // the intended behaviour works — and it was: this test used to assert the
    // fallback and would have gone on passing if the picture were deleted.
    const cut = vi.spyOn(WordFigure.prototype, 'cut').mockReturnValue(true);
    const show = vi.spyOn(WordFigure.prototype, 'show');
    const form = vi.spyOn(LetterDust.prototype, 'formText');
    const { session } = makeSession();
    session.start();
    const letter = session.currentLetter!;

    session.answer(letter.letter);
    form.mockClear();
    run(session, 3);

    // A child told "this is an apple" and shown a cloud has nothing to match it
    // against. The word is the lesson, so the picture has to carry it.
    // The motion travels with the glyph: a rabbit is cut *and* told to hop.
    expect(cut).toHaveBeenCalledWith(letter.emoji, expect.any(String));
    expect(show).toHaveBeenCalled();
    expect(form).not.toHaveBeenCalledWith(letter.emoji, expect.any(Number));
    session.dispose();
  });

  it('falls back to dust where there is no canvas to draw on', () => {
    // The real situation on a host with no 2D context: a poorer picture, but a
    // picture. Silence here would be a turn with nothing in it at all.
    vi.spyOn(WordFigure.prototype, 'cut').mockReturnValue(false);
    const form = vi.spyOn(LetterDust.prototype, 'formText');
    const { session } = makeSession();
    session.start();
    const letter = session.currentLetter!;

    session.answer(letter.letter);
    form.mockClear();
    run(session, 3);

    expect(form).toHaveBeenCalledWith(letter.emoji, expect.any(Number));
    session.dispose();
  });

  it('waits for the child instead of moving on by itself', () => {
    const { session } = makeSession();
    session.start();
    const first = session.currentLetter!.letter;

    session.answer(first);
    run(session, 30);

    // Half a minute of nothing. The seconds after an answer are the only ones
    // where the shout and the clap have anything to act on, so a timer that
    // clears the reward is a timer that takes the toys away — usually just as
    // the child works out what the two buttons do.
    expect(session.currentPhase).toBe('ready');
    expect(session.currentLetter?.letter).toBe(first);
    session.dispose();
  });

  it('asks the next letter when the child asks for it', () => {
    const { session } = makeSession();
    session.start();
    const first = session.currentLetter!.letter;

    session.answer(first);
    run(session, 8);
    session.next();

    expect(session.currentPhase).toBe('waiting');
    expect(session.currentLetter?.letter).not.toBe(first);
    session.dispose();
  });

  it('still answers the shout and the clap once the word is up', () => {
    const { session } = makeSession();
    session.start();
    session.answer(session.currentLetter!.letter);
    // Past the celebration and into the phase where the word is shown — which
    // is where the child actually spends their time, and where both buttons
    // used to do nothing at all: the letter was cleared to make room for the
    // picture, and both effects are guarded on there being a letter to act on.
    run(session, 4);
    expect(session.currentPhase).toBe('word');

    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);
    expect(session.shapeSwell).toBeGreaterThan(1.2);

    session.setExcitement(0);
    for (let i = 0; i < 60; i++) session.update(1 / 60);
    session.celebrate(1);
    session.update(1 / 60);
    expect(session.shapeLift).toBeGreaterThan(0);

    session.dispose();
  });

  it('hands the picture every movement of the letter', () => {
    const moved = vi.spyOn(WordFigure.prototype, 'moveWith');
    const { session } = makeSession();
    session.start();
    session.answer(session.currentLetter!.letter);
    run(session, 4);
    session.celebrate(1);
    session.setBreath(1);
    for (let i = 0; i < 8; i++) session.update(1 / 60);
    const last = moved.mock.lastCall![0];
    expect(last.lift).toBeGreaterThan(0);
    expect(last.tilt).toBeLessThan(0);
    session.dispose();
    moved.mockRestore();
  });

  it('answers them while it waits for the child too', () => {
    const { session } = makeSession();
    session.start();
    session.answer(session.currentLetter!.letter);
    run(session, 30);
    expect(session.currentPhase).toBe('ready');

    // The long tail after the word is said is the stretch the child was asking
    // for: nothing is happening, so this is when they try the buttons.
    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);

    expect(session.shapeSwell).toBeGreaterThan(1.2);
    session.dispose();
  });

  it('never asks the same letter twice in a row, even after a full round', () => {
    // Always picks the first of whatever pool it is given, so the walk is
    // exact rather than probable. With real randomness this test caught the
    // bug about seven times in eight, and a guard that usually fires is one
    // nobody can trust when it does not.
    const { session } = makeSession(() => 0);
    session.start();

    let previous = '';
    // Three full passes. The first is covered by the unseen-letter rule; it is
    // the second and third that used to fall back to picking from the whole
    // set — which includes the letter still on the table, so the child answers
    // a letter and is immediately asked it again.
    for (let round = 0; round < ENGLISH_QUIZ.letters.length * 3; round++) {
      const letter = session.currentLetter!.letter;
      expect(letter, `${letter} was asked twice running`).not.toBe(previous);
      previous = letter;
      session.answer(letter);
      run(session, 8);
      session.next();
    }
    session.dispose();
  });

  it('ignores a request to move on during the question', () => {
    const { session } = makeSession();
    session.start();
    const asked = session.currentLetter!.letter;

    session.next();

    // A stray tap while the letter is still a question must not skip it —
    // the child would never see what it was.
    expect(session.currentPhase).toBe('waiting');
    expect(session.currentLetter?.letter).toBe(asked);
    session.dispose();
  });
});

describe('the alphabet table', () => {
  it('teaches a short set rather than the whole alphabet', () => {
    // Ten letters, each met several times in a sitting, beats twenty-six met
    // once each — the second is a tour of the alphabet, not a lesson in it.
    expect(ENGLISH_LETTERS.length).toBe(10);
    expect(ENGLISH_LETTERS.length).toBeLessThan(ENGLISH_ALPHABET.length);
    // Taken in order, so the mode starts on the block a child already half
    // knows from the alphabet song.
    expect(ENGLISH_LETTERS.map((entry) => entry.letter).join('')).toBe('ABCDEFGHIJ');
  });

  it('covers every letter exactly once', () => {
    const letters = ENGLISH_ALPHABET.map((entry) => entry.letter);
    expect(letters).toHaveLength(26);
    expect(new Set(letters).size).toBe(26);
    expect(getEnglishLetter('Q')?.word).toBe('Queen');
  });

  it('gives every letter a word that actually starts with it', () => {
    for (const entry of ENGLISH_ALPHABET) {
      // The one deliberate exception: X does not begin common words, so it is
      // taught where a child actually meets it — inside Fox.
      if (entry.letter === 'X') {
        expect(entry.word.toUpperCase()).toContain('X');
        continue;
      }
      expect(entry.word[0]?.toUpperCase()).toBe(entry.letter);
    }
  });

  it('gives every letter a picture and a meaning', () => {
    for (const entry of ENGLISH_ALPHABET) {
      expect(entry.emoji.length, `${entry.letter} has no picture`).toBeGreaterThan(0);
      expect(entry.arabic.length, `${entry.letter} has no meaning`).toBeGreaterThan(0);
    }
  });
});

describe('the choices themselves', () => {
  it('always finds four, even when the draw keeps repeating', () => {
    // A source that always returns the same number is what a seeded random does
    // by design. The first version looped `while (picked.size < 4)` and hung
    // for ever on exactly this — found by a test timing out, not failing.
    const { session } = makeSession(() => 0);
    session.start();

    expect(session.currentChoices).toHaveLength(4);
    expect(new Set(session.currentChoices).size).toBe(4);
    expect(session.currentChoices).toContain(session.currentLetter?.letter);
    session.dispose();
  });

  it('finds four when the draw always lands on the last letter', () => {
    const { session } = makeSession(() => 0.999999);
    session.start();

    expect(session.currentChoices).toHaveLength(4);
    session.dispose();
  });
});

describe('the same loop, in Arabic', () => {
  function arabicSession(random?: () => number) {
    const lines: string[] = [];
    const session = new LetterQuizSession(
      silent(),
      { letters: ARABIC_LETTERS, lines: ARABIC_LINES },
      { onLine: (line) => lines.push(line) },
      random,
    );
    return { session, lines };
  }

  it('asks about Arabic letters and offers Arabic answers', () => {
    const { session } = arabicSession();
    session.start();

    // The class never learns which language it is teaching: the alphabet
    // arrives as data, and writing a second copy of this loop for Arabic would
    // have meant maintaining every rule in it twice.
    expect(ARABIC_LETTERS.map((entry) => entry.letter)).toContain(
      session.currentLetter?.letter,
    );
    for (const choice of session.currentChoices) {
      expect(ARABIC_LETTERS.map((entry) => entry.letter)).toContain(choice);
    }
    session.dispose();
  });

  it('praises the letter by name, not by shape', () => {
    const { session, lines } = arabicSession();
    session.start();
    const letter = session.currentLetter!;

    session.answer(letter.letter);

    // A child learning ج is learning to call it "جيم". A guide that reads the
    // drawing back is naming the picture rather than the letter.
    expect(lines.at(-1)).toContain(letter.name);
    expect(lines.at(-1)).not.toBe(letter.letter);
    session.dispose();
  });

  it('then teaches a word that letter begins', () => {
    const { session, lines } = arabicSession();
    session.start();
    const letter = session.currentLetter!;

    session.answer(letter.letter);
    run(session, 3);

    expect(lines.join(' | ')).toContain(letter.word);
    expect(session.currentPhase).toBe('word');
    session.dispose();
  });
});

describe('the Arabic table', () => {
  it('teaches ten of a longer list', () => {
    expect(ARABIC_LETTERS.length).toBe(10);
    expect(ARABIC_LETTERS.length).toBeLessThan(ARABIC_ALPHABET.length);
  });

  it('gives every letter a word that begins with it', () => {
    for (const entry of ARABIC_ALPHABET) {
      // Compared on the first character of the word against the letter's own
      // isolated form, which is what a child is taught to recognise first.
      const first = entry.word[0];
      expect(first, `${entry.letter} → ${entry.word}`).toBe(entry.letter);
    }
  });

  it('names every letter rather than repeating its shape', () => {
    for (const entry of ARABIC_ALPHABET) {
      expect(entry.name.length, `${entry.letter} has no name`).toBeGreaterThan(1);
      expect(entry.emoji.length).toBeGreaterThan(0);
    }
  });
});

describe('the guide speaking in the quiz', () => {
  it('says every line it shows, and lets the audio close the mouth', async () => {
    const spoken: string[] = [];
    const shown: string[] = [];
    let finish = (): void => {};
    const session = new LetterQuizSession(
      silent(),
      { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES },
      {
        onLine: (line) => shown.push(line),
        speak: (line, callbacks) => {
          spoken.push(line);
          callbacks.onStart();
          finish = callbacks.onEnd;
        },
      },
    );

    session.start();

    // The bug this guards against shipped once already in the studio: the lines
    // reached the screen, nothing ever played them, and nothing failed or logged.
    expect(spoken).toEqual(shown);
    expect(session.isTalking).toBe(true);

    // **One line at a time.** It used to greet the child and ask in the same
    // breath, and since `speak` cancels whatever is playing, the greeting was
    // thrown away unheard — the genie appeared, mouthed a sentence and made no
    // sound. Reported twice as «المساعد صامت».
    expect(spoken).toEqual([ENGLISH_LINES.welcome]);
    expect(session.currentLetter).toBeUndefined();

    finish();

    // And now the question, which is what the greeting was holding up.
    expect(spoken).toEqual([ENGLISH_LINES.welcome, ENGLISH_LINES.ask]);
    expect(session.currentLetter).toBeDefined();
    expect(session.isTalking).toBe(true);

    finish();
    expect(session.isTalking).toBe(false);
    session.dispose();
  });

  it('lets the praise finish before it says what the letter begins', () => {
    // **Measured, not guessed.** «أحسنت! هذا حرف كاف» runs about three seconds
    // and the beat that follows it was fixed at 2.6, so the praise was cut off
    // mid-word by the line about the word — every single time a child got one
    // right. Asked for as «دع المساعد يكمل الجمل التي يقولها».
    const spoken: string[] = [];
    let finish = (): void => {};
    const session = new LetterQuizSession(
      silent(),
      { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES },
      {
        speak: (line, callbacks) => {
          spoken.push(line);
          callbacks.onStart();
          finish = callbacks.onEnd;
        },
      },
    );

    session.start();
    finish(); // the greeting
    const letter = session.currentLetter;
    expect(letter).toBeDefined();
    finish(); // the question

    session.answer(letter!.letter);
    const afterPraise = spoken.length;

    // Far longer than the beat, and still speaking.
    for (let i = 0; i < 60 * 5; i++) session.update(1 / 60);
    expect(spoken).toHaveLength(afterPraise);
    expect(session.currentPhase).toBe('correct');

    // And the moment he stops, the word follows.
    finish();
    session.update(1 / 60);

    expect(spoken.length).toBe(afterPraise + 1);
    expect(session.currentPhase).toBe('word');
    session.dispose();
  });

  it('asks anyway when a line never reports that it ended', () => {
    // A lost `onEnd` used to be invisible. Now the whole mode waits on it, so
    // it has to be survivable: the watchdog asks the question rather than
    // leaving a child looking at a genie who greeted them and stopped.
    const spoken: string[] = [];
    const session = new LetterQuizSession(
      silent(),
      { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES },
      {
        speak: (line, callbacks) => {
          spoken.push(line);
          callbacks.onStart();
          // And never calls back.
        },
      },
    );

    session.start();
    expect(session.currentLetter).toBeUndefined();

    for (let i = 0; i < 60 * 10; i++) session.update(1 / 60);

    expect(spoken).toEqual([ENGLISH_LINES.welcome, ENGLISH_LINES.ask]);
    expect(session.currentLetter).toBeDefined();
    session.dispose();
  });
});

describe('shouting and clapping at the answer', () => {
  it('does nothing while the question is still being asked', () => {
    const { session } = makeSession();
    session.start();

    session.setExcitement(1);
    session.celebrate();
    for (let i = 0; i < 60; i++) session.update(1 / 60);

    // Letting a child inflate the *question* would hand them a way to make a
    // half-legible letter unmissable — and the half-legibility is the question.
    expect(session.shapeSwell).toBe(1);
    expect(session.shapeLift).toBe(0);
    session.dispose();
  });

  it('grows and hops the answer once it is on the table', () => {
    const { session } = makeSession();
    session.start();
    session.answer(session.currentLetter!.letter);

    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);
    session.celebrate();
    session.update(1 / 60);

    expect(session.shapeSwell).toBeGreaterThan(1.1);
    expect(session.shapeLift).toBeGreaterThan(0);
    session.dispose();
  });

  it('settles the cheer before the next question', () => {
    const { session } = makeSession();
    session.start();
    session.answer(session.currentLetter!.letter);
    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);

    run(session, 8);
    session.next();
    run(session, 1);

    // Leaving the dial up would make the next reward appear already swollen.
    expect(session.shapeSwell).toBeCloseTo(1, 1);
    session.dispose();
  });
});

describe('blowing', () => {
  it('blows the genie as well as the dust', () => {
    const gust = vi.spyOn(LetterDust.prototype, 'gust');
    const wind = vi.spyOn(GuideCharacter.prototype, 'setWind');
    const { session } = makeSession();
    session.start();

    session.setBreath(0.8);

    // The dust alone was the whole effect, and after a correct answer the dust
    // is a small cloud orbiting behind a bright solid letter — so the one
    // effect that is pure physics read as the one that did nothing.
    expect(gust).toHaveBeenCalledWith(0.8);
    expect(wind).toHaveBeenCalledWith(0.8);
    session.dispose();
    gust.mockRestore();
    wind.mockRestore();
  });

  it('lets both of them go together', () => {
    const wind = vi.spyOn(GuideCharacter.prototype, 'setWind');
    const { session } = makeSession();
    session.start();

    session.setBreath(1);
    session.setBreath(0);

    // Letting go has to reach the genie too, or it stays leaning into a wind
    // that stopped.
    expect(wind).toHaveBeenLastCalledWith(0);
    session.dispose();
    wind.mockRestore();
  });
});
