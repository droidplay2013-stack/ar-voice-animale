/**
 * How bright a frame of sound is, and whether a frame is a whistle.
 *
 * Loudness cannot separate the noises a child makes at the screen, because a
 * shout, a clap, a snap and a blow are all loud. Two questions here can:
 *
 *  - **How bright is it?** A snap is a thin, high crack; a clap has a body.
 *    `brightness`.
 *  - **Is it one tone with nothing around it?** Only a whistle is.
 *    `looksLikeWhistle`.
 *
 * ---
 *
 * **What used to live here, and why it does not.** There was a third question —
 * `looksLikeWind`, which asked whether a frame held a pitch by counting bins
 * that stood over their neighbours — and the whole of `MicLevel` routed on its
 * answer: the letter swelled on a voice, the dust scattered on breath, and a
 * strike had to read as unvoiced. It was wrong about real breath between half
 * and five-sixths of the time, measured over two hundred frames at three noise
 * floors, which is why blowing did nothing, snapping did nothing, and breath
 * and whistling grew the letter instead.
 *
 * The cause is in the method, not in a threshold. A spectrum's bins are
 * exponentially distributed, so across five hundred of them three accidental
 * "harmonics" are easy to find; and the clamp at the dead top end flattens a
 * bin's neighbours, so anything above the clamp towers over its median. Two
 * repairs were measured — band-limiting to 4 kHz with an absolute energy gate,
 * and the same with a gate on the band's own median — and both cured breath
 * only by calling a low voice breath instead: at a fundamental of 110 Hz the
 * harmonics are two or three bins apart, so nothing in a ±4-bin window looks
 * prominent to any of these rules, the old one included.
 *
 * The question is answered in the time domain now, by `periodicity`, which is
 * where a period belongs. The three measures this file has now discarded —
 * spectral flatness, peak over the whole-band average, and prominent-bin
 * counting — all failed for the same underlying reason: a spectrum of one short
 * frame is too noisy an object to ask about structure.
 *
 * Pure arithmetic over an array, kept apart from `MicLevel` because it is the
 * part worth testing on its own — the thresholds below are judgements, and a
 * judgement that can only be exercised through a microphone is a judgement
 * nobody will ever check.
 */

/** Quieter than this in any bin and it is rounding error, not sound. */
const SILENT_DB = -110;

/** Above this, the energy counts as the bright part of a transient. */
export const BRIGHT_HZ = 2000;

/**
 * The share of the energy above `BRIGHT_HZ`, 0 to 1.
 *
 * This is what separates a finger snap from a clap, and nothing else does.
 * Both are unvoiced transients a few hundredths of a second long; the
 * difference is the body. Two palms moving air make a thump with the crack on
 * top of it, so a clap carries real low and mid energy. A snap is the skin
 * slapping the palm after the fingernail releases — almost no air moves, and
 * what reaches the microphone is nearly all crack.
 */
export function brightness(spectrum: Float32Array, binHz: number, scratch: Float32Array): number {
  if (spectrum.length === 0 || scratch.length < spectrum.length || binHz <= 0) return 0;

  const from = Math.min(spectrum.length, Math.max(1, Math.round(BRIGHT_HZ / binHz)));
  let high = 0;
  let total = 0;
  for (let i = 0; i < spectrum.length; i++) {
    const power = Math.pow(10, Math.max(spectrum[i] as number, SILENT_DB) / 10);
    total += power;
    if (i >= from) high += power;
  }
  return total > 0 ? high / total : 0;
}


/** A whistle lives above this; a voice's fundamental lives below it. */
export const WHISTLE_FLOOR_HZ = 900;
/** How far the whistle's tone must stand over the rest of the spectrum. */
export const WHISTLE_PROMINENCE = 25;
/** Above this share in one narrow band, it is one tone and not a chord. */
export const WHISTLE_PURITY = 0.5;

/**
 * Whether this frame is a whistle.
 *
 * A whistle is the purest sound a person can make without an instrument: a
 * single tone, with almost nothing either side of it. That is what separates
 * it from the other four.
 *
 *  - **From a voice**, which is a comb — a fundamental *and* a dozen
 *    harmonics. A whistle has essentially one peak and no family.
 *  - **From a blow or a clap**, which have no tone at all.
 *  - **From a snap**, which is bright but spread across the whole top end
 *    rather than gathered into one bin.
 *
 * So: find the loudest bin above `WHISTLE_FLOOR_HZ`, and ask whether the
 * energy around it is most of the energy in the frame, and whether it towers
 * over the median elsewhere. Both have to hold.
 */
export function looksLikeWhistle(
  spectrum: Float32Array,
  binHz: number,
  scratch: Float32Array,
): boolean {
  if (spectrum.length === 0 || scratch.length < spectrum.length || binHz <= 0) return false;

  const from = Math.min(spectrum.length - 1, Math.max(1, Math.round(WHISTLE_FLOOR_HZ / binHz)));
  let total = 0;
  let loudest = 0;
  let at = from;

  for (let i = 0; i < spectrum.length; i++) {
    const power = Math.pow(10, Math.max(spectrum[i] as number, SILENT_DB) / 10);
    scratch[i] = power;
    total += power;
    if (i >= from && power > loudest) {
      loudest = power;
      at = i;
    }
  }
  if (total <= 0 || loudest <= 0) return false;

  // The tone and its immediate skirts. A real whistle is never one bin wide —
  // it wavers, and the window has to be wide enough to hold the waver or a
  // steady whistle reads as pure and a human one does not.
  let around = 0;
  for (let i = Math.max(0, at - 3); i <= Math.min(spectrum.length - 1, at + 3); i++) {
    around += scratch[i] as number;
  }
  if (around / total < WHISTLE_PURITY) return false;

  // And it has to be a *peak*, not simply the top of a broad hump: the rest of
  // the spectrum must be far below it. The median is used rather than the mean
  // so that the tone's own skirts cannot drag the comparison up.
  const rest: number[] = [];
  for (let i = 0; i < spectrum.length; i++) {
    if (Math.abs(i - at) > 4) rest.push(scratch[i] as number);
  }
  if (rest.length === 0) return false;
  rest.sort((a, b) => a - b);
  const middle = rest[Math.floor(rest.length / 2)] as number;
  return loudest > Math.max(middle, Number.MIN_VALUE) * WHISTLE_PROMINENCE;
}
