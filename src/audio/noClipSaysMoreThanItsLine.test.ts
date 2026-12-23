import { existsSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { VOICE_CLIPS } from '@/config/voiceClips';

/**
 * **No clip may contain more speech than its sentence.**
 *
 * The recordings come from a hosted model, and a model given a short, heavily
 * vowelled line sometimes keeps talking after it. One did: «دالْ أَوَّلُ حَرْفٍ
 * في دُبّْ» came back at 75,694 bytes where its nineteen peers sit between
 * 31,391 and 49,781 — about forty kilobytes of extra speech, in no language the
 * child was being taught. It was bought once, cached as raw audio, shaped, and
 * shipped; nothing between the purchase and a four-year-old's ear looked at it.
 *
 * «ثم يقول كلام غير عربي الغه.»
 *
 * Bytes per character is the measure because these are constant-bitrate MP3s of
 * one voice at one speed: the ratio is near-constant across the bank, and a clip
 * that doubles it is a clip saying something that is not written down. It cannot
 * catch a *wrong* sentence of the right length — no test here can — but it
 * catches the failure that actually happened, which is a model that would not
 * stop.
 *
 * The band is generous on purpose. A short line carries proportionally more
 * silence at its edges, so the ratio rises as lines get shorter; the ceiling is
 * set well above the noisiest honest clip in the bank rather than snugly, so
 * that adding a line never fails this by being brief.
 */
const CLIPS = 'public/voice';

/** A ratio no honest clip in a one-voice bank reaches. */
const MOST_BYTES_PER_CHARACTER = 2200;

describe('every recorded line', () => {
  const entries = Object.entries(VOICE_CLIPS);

  it('has a file on disk', () => {
    const missing = entries
      .filter(([, file]) => !existsSync(join(CLIPS, file)))
      .map(([line, file]) => `${file}  ${line}`);

    expect(missing).toEqual([]);
  });

  it('says no more than its own sentence', () => {
    const talkative = entries
      .map(([line, file]) => {
        const path = join(CLIPS, file);
        const size = existsSync(path) ? statSync(path).size : 0;
        return { line, file, per: size / Math.max(1, line.length), size };
      })
      .filter((clip) => clip.per > MOST_BYTES_PER_CHARACTER)
      .map((clip) => `${Math.round(clip.per)} bytes/char (${clip.size})  ${clip.line}`);

    expect(talkative, 'a clip carries more audio than its line can account for').toEqual([]);
  });

  it('is not silence either', () => {
    // The other way the bank breaks: a purchase that returned nothing, shaped
    // into a valid but empty file. The genie then mouths a line nobody hears
    // and the game waits out its whole duration.
    const empty = entries
      .filter(([, file]) => {
        const path = join(CLIPS, file);
        return existsSync(path) && statSync(path).size < 1500;
      })
      .map(([line, file]) => `${file}  ${line}`);

    expect(empty).toEqual([]);
  });
});
