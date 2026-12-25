import { afterEach, describe, expect, it, vi } from 'vitest';
import { DRAWABLES } from '@/config/drawables';
import { GUIDE_LINES, templatesFor } from '@/config/guideLines';
import { ENGLISH_LETTERS } from '@/config/english';
import { ENGLISH_LINES } from '@/config/englishLines';
import { ARABIC_LETTERS } from '@/config/arabic';
import { ARABIC_LINES } from '@/config/arabicLines';
import { ANIMAL_LINES } from '@/config/animalLines';
import { INTRO_LINES, introPraiseLines, letterNameOf } from '@/config/introLines';
import { ANIMALS, introLetterOf, introWordOf } from '@/config/animals';
import { REPLY_LINES } from '@/config/replyLines';
import { missionLines } from '@/config/missions';
import { PARTY_LINES } from '@/config/partyLines';
import { VOICE_BASE, VOICE_CLIPS } from '@/config/voiceClips';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { clipKeys } from './pronounce';
import { VoiceClips } from './VoiceClips';

const SILENT = Logger.create(LogLevel.Silent, new MemorySink());

/** Every sentence a child can actually hear offline, templates expanded. */
function everySpokenLine(): string[] {
  const lines = new Set([
    ...GUIDE_LINES.greetings,
    ...Object.values(PARTY_LINES),
    ...Object.values(ANIMAL_LINES),
    ...Object.values(REPLY_LINES),
    ...missionLines(),
  ]);

  // The quiz's templates expand per taught letter, exactly as the studio's do.
  // Raising how many letters are taught therefore *fails this test* until the
  // new ones are recorded — which is the point: the alternative is a mode that
  // silently goes quiet for the letters nobody remembered to bake.
  // Both alphabets. The English lines name the letter in English and the
  // Arabic ones in Arabic, and the same recorded voice says each correctly —
  // which is the one place Matilda being a native English speaker helps.
  for (const entry of ARABIC_LETTERS) {
    lines.add(ARABIC_LINES.correct.replace('{name}', entry.name));
    lines.add(
      ARABIC_LINES.word.replace('{name}', entry.name).replace('{word}', entry.word),
    );
  }
  lines.add(ARABIC_LINES.welcome);
  lines.add(ARABIC_LINES.ask);
  lines.add(ARABIC_LINES.again);

  lines.add(ENGLISH_LINES.welcome);
  lines.add(ENGLISH_LINES.ask);
  lines.add(ENGLISH_LINES.again);
  for (const entry of ENGLISH_LETTERS) {
    lines.add(ENGLISH_LINES.correct.replace('{name}', entry.letter));
    lines.add(
      ENGLISH_LINES.word
        .replace('{name}', entry.letter)
        .replace('{word}', `${entry.word} — ${entry.arabic}`),
    );
  }



  // The introduction. These used to be string literals inside a three.js module
  // the baker cannot load, so none of them were ever recorded and the whole
  // greeting played as silent text. They live in `config/introLines.ts` now, and
  // listing them here is what keeps them from drifting back out of the bank.
  lines.add(INTRO_LINES.greeting);
  lines.add(INTRO_LINES.ask);
  lines.add(INTRO_LINES.meet);
  for (const animal of ANIMALS) {
    for (const line of introPraiseLines(letterNameOf(introLetterOf(animal)), introWordOf(animal))) {
      lines.add(line);
    }
  }

  for (const drawable of DRAWABLES) {
    const specific = Object.hasOwn(GUIDE_LINES.replies, drawable.id)
      ? GUIDE_LINES.replies[drawable.id]
      : undefined;
    for (const line of specific ?? []) lines.add(line.replace('{name}', drawable.name));

    const templates = templatesFor(drawable);
    for (const template of templates) lines.add(template.replace('{name}', drawable.name));
  }
  return [...lines];
}

/**
 * Lines written but not yet recorded, listed one by one.
 *
 * **Empty, and that is the point.** The project has carried such a list twice —
 * fifteen shape lines, then the dog lesson's steps and the ten model-chosen
 * replies — and both times for the same reason: no recording key. The key is
 * configured now, `npm run bake:voice` reads it from `.env`, and everything
 * that was waiting has been baked. Every sentence the genie can say has a
 * recording of its own.
 *
 * The rule if it ever fills again: a line may wait here only while someone can
 * say *why*, and the moment it is baked it comes out — the test below enforces
 * the second half. A blanket exemption would turn this whole file off.
 *
 *     npm run bake:voice
 *
 * records only what is missing and leaves the rest alone. Do not run it with
 * `--provider edge`: the voice is part of every filename, so that would
 * re-record the entire bank in a different voice.
 */
const AWAITING_THE_RECORDER: readonly string[] = [];

describe('the recorded voice', () => {
  it('ships a real file for every line in the manifest', async () => {
    // **The manifest is a promise about the disk, and nothing checked it.**
    // Every other test here reads the manifest and stops there, so a clip that
    // was renamed, pruned or never shaped would pass all of them and 404 on the
    // phone — where a failed fetch falls through to speech synthesis, which on
    // most Android handsets means silence. That is the exact shape of «المساعد
    // صامت», and it would have been invisible here.
    //
    // It matters more now that re-shaping the bank renames every file:
    // `npm run bake:voice -- --prune` deleted 192 clips the last time the
    // voice's pace changed, and a manifest written before the sweep would have
    // pointed at all of them.
    const { access } = await import('node:fs/promises');
    const { join } = await import('node:path');

    const missing: string[] = [];
    for (const [line, file] of Object.entries(VOICE_CLIPS)) {
      try {
        await access(join(process.cwd(), 'public', 'voice', file));
      } catch {
        missing.push(`${file} — «${line}»`);
      }
    }

    expect(missing, 'run: npm run bake:voice').toEqual([]);
  });

  it('covers every line the genie can say without a network', () => {
    // Exactly the rule the player uses: a line is covered if the bank holds it
    // under the vowelled text it is recorded from *now*, or under the plain text
    // it was recorded from before the vowels existed. Either one plays.
    const missing = everySpokenLine()
      .filter((line) => !clipKeys(line).some((key) => Object.hasOwn(VOICE_CLIPS, key)))
      .filter((line) => !AWAITING_THE_RECORDER.includes(line));

    // This is the test that keeps the recordings honest. Edit a greeting, add a
    // drawable, or bake a harvest, and the spoken text changes — the clips do
    // not follow on their own. Without this the genie silently drops to
    // synthesis for the changed lines, which on most Android phones means it
    // drops to *silence*, and nothing anywhere would say so.
    expect(missing, `run: npm run bake:voice`).toEqual([]);
  });

  it('speaks every line of the introduction, not one of them on screen only', () => {
    // The reported fault, as a test: «فوفو يظهر لكن بدون صوت». Every line of
    // the introduction used to be an invented sentence, so the genie appeared,
    // mouthed four of them and said nothing — and a four-year-old cannot read
    // the subtitles. They come from the letter quiz's bank now.
    //
    // The coverage test above would catch this too, but only by listing a
    // sentence among two hundred. This one names the mode and the reason.
    const spoken = [
      INTRO_LINES.greeting,
      INTRO_LINES.ask,
      INTRO_LINES.meet,
      ...ANIMALS.flatMap((animal) =>
        introPraiseLines(letterNameOf(introLetterOf(animal)), introWordOf(animal)),
      ),
    ];

    for (const line of spoken) {
      expect(
        clipKeys(line).some((key) => Object.hasOwn(VOICE_CLIPS, key)),
        `the genie would mouth «${line}» in silence`,
      ).toBe(true);
    }
  });

  it('keeps the waiting list honest', () => {
    // Every line on the list is genuinely missing. Once one is recorded this
    // fails, which is how the list empties itself instead of quietly growing
    // into a permanent hole in the test above.
    for (const line of AWAITING_THE_RECORDER) {
      expect(
        clipKeys(line).some((key) => Object.hasOwn(VOICE_CLIPS, key)),
        `"${line}" is recorded now — take it off AWAITING_THE_RECORDER`,
      ).toBe(false);
    }
  });

  it('keys clips by exactly what is spoken, not by the template', () => {
    // `{name}` is substituted before the lookup, so a manifest holding raw
    // templates would miss every single time.
    for (const line of Object.keys(VOICE_CLIPS)) {
      expect(line, `"${line}" still holds a placeholder`).not.toContain('{name}');
    }
  });

  it('points at files that look like clips', () => {
    for (const [line, file] of Object.entries(VOICE_CLIPS)) {
      expect(file, `bad clip name for "${line}"`).toMatch(/^[0-9a-f]{12}\.mp3$/);
    }
    expect(VOICE_BASE).toBe('/voice/');
  });
});

describe('VoiceClips', () => {
  it('reports a line it has no recording of', () => {
    const clips = new VoiceClips(SILENT);

    // The caller uses this to decide whether to try speech synthesis, so a
    // wrong answer here means either silence or two voices at once.
    expect(clips.has('جملة لم يقلها أحد قط')).toBe(false);
    clips.dispose();
  });

  it('refuses to play a line it does not have, rather than throwing', async () => {
    const clips = new VoiceClips(SILENT);

    await expect(clips.play('لا شيء')).resolves.toBe(false);
    clips.dispose();
  });

  it('does not find lines on the prototype chain', () => {
    const clips = new VoiceClips(SILENT);

    // The manifest is keyed by arbitrary sentences. A plain property read finds
    // `constructor` on any object and would hand back a function as a filename.
    expect(clips.has('constructor')).toBe(false);
    expect(clips.has('toString')).toBe(false);
    clips.dispose();
  });

  it('goes quiet once disposed', async () => {
    const clips = new VoiceClips(SILENT);
    const line = Object.keys(VOICE_CLIPS)[0];
    clips.dispose();

    // A studio torn down mid-sentence must not leave a voice playing over the
    // menu the child has already returned to.
    if (line) await expect(clips.play(line)).resolves.toBe(false);
  });
});

describe('the autoplay lock', () => {
  /** A minimal media element: enough to see what VoiceClips asks of it. */
  function installAudio(playResult: 'allow' | 'refuse') {
    const calls: { src: string; played: number } = { src: '', played: 0 };
    class FakeAudio {
      src = '';
      preload = '';
      readyState = 4;
      paused = true;
      onended: (() => void) | null = null;
      oncanplaythrough: (() => void) | null = null;
      onerror: (() => void) | null = null;
      load(): void {}
      play(): Promise<void> {
        calls.src = this.src;
        calls.played++;
        if (playResult === 'refuse') {
          const error = new Error('play() failed because the user did not interact');
          error.name = 'NotAllowedError';
          return Promise.reject(error);
        }
        this.paused = false;
        return Promise.resolve();
      }
      pause(): void {
        this.paused = true;
      }
    }
    vi.stubGlobal('Audio', FakeAudio);
    return calls;
  }

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('primes the element with silence when unlocked', async () => {
    const calls = installAudio('allow');
    const clips = new VoiceClips(SILENT);

    clips.unlock();
    await Promise.resolve();

    // Browsers refuse `play()` until the page has seen a real tap, and the genie
    // greets the child on a state change rather than on the tap that caused it.
    // Priming one element from inside the gesture is what buys every later line.
    expect(calls.played).toBe(1);
    expect(calls.src).toMatch(/^data:audio\/wav/);
    clips.dispose();
  });

  it('survives a refused unlock instead of breaking the guide', async () => {
    installAudio('refuse');
    const clips = new VoiceClips(SILENT);

    clips.unlock();
    await Promise.resolve();
    await Promise.resolve();

    // A refusal is ordinary — some browsers allow playback anyway, and the line
    // is on screen regardless. It must not throw and must not stop the session.
    const line = Object.keys(VOICE_CLIPS)[0];
    if (line) await expect(clips.play(line)).resolves.toBe(false);
    clips.dispose();
  });

  it('reuses one element rather than one per clip', async () => {
    const calls = installAudio('allow');
    const clips = new VoiceClips(SILENT);
    const lines = Object.keys(VOICE_CLIPS).slice(0, 3);

    for (const line of lines) await clips.play(line);

    // One element keeps memory flat where 123 decoded clips would not, and —
    // the reason it exists — only one element ever needs unlocking.
    expect(calls.played).toBe(lines.length);
    expect(calls.src).toContain('/voice/');
    clips.dispose();
  });
});
