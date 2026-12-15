/**
 * What *shape* a frame of sound has, which is how the three effects tell their
 * three noises apart.
 *
 * Loudness cannot separate them, because a shout, a clap, a snap and a blow
 * are all loud. Two questions about the spectrum can:
 *
 *  - **Is there a pitch in it?** Only a voice has one. `looksLikeWind`.
 *  - **How bright is it?** A snap is a thin, high crack; a clap has a body.
 *    `brightness`.
 *
 * ---
 *
 * Telling a blow from a shout, given one frame's spectrum.
 *
 * Both are loud, so loudness decides nothing. What separates them is shape:
 *
 *  - **A voice is periodic.** Vocal folds produce a pitch, and a pitch is a
 *    spiky spectrum — tall harmonics with gaps between them.
 *  - **A blow is turbulence.** Air across the microphone is noise with no
 *    pitch at all, and because it is literally wind hitting the capsule, most
 *    of its energy is very low.
 *
 * **Only the pitch test decides.** There was a second gate — most of the energy
 * below 320 Hz — and on a real phone it was what stopped blowing working at
 * all: handset microphones high-pass hard, around 100 to 300 Hz, to kill
 * handling noise, and that is precisely the part of a blow they remove. What
 * survives is breath without its bottom end, which the gate then rejected.
 *
 * Dropping it costs almost nothing. The sounds it was keeping out — a hiss, a
 * «سسسس» — *are* breath, and this effect is perfectly happy to be driven by
 * them. The low-band share is still measured and still reported, because it is
 * useful to see; it simply no longer refuses anything.
 *
 * Pure arithmetic over an array, kept apart from `MicLevel` because it is the
 * part worth testing on its own — the thresholds below are judgements, and a
 * judgement that can only be exercised through a microphone is a judgement
 * nobody will ever check.
 */

/** Below this, the energy counts as wind rather than voice. */
export const BLOW_HZ = 320;
/** Reported for tuning, no longer a gate. See the note above. */
export const BLOW_LOW_SHARE = 0.45;
/**
 * How far a bin may stand over its immediate neighbours before it is a pitch.
 *
 * Two measures were tried and discarded before this one, and both failed for
 * reasons worth keeping:
 *
 *  - **Spectral flatness** — the geometric mean over the arithmetic one. The
 *    range from a harmonic down to the noise floor is six orders of magnitude,
 *    so the geometric mean collapses to near zero for *any* real input and the
 *    measure stops telling the two apart at all.
 *  - **Peak over the whole-band average** — defeated by slope. Breath rolls
 *    off steadily with frequency, so its loudest bin always stands far above
 *    the average of the quiet ones beyond it, and plain wind scored as peaky
 *    as a voice.
 *
 * A harmonic is loud *compared with the bins either side of it*, and that is
 * what this asks. A slope has every bin resembling its neighbours however
 * steeply it falls, which is exactly the blindness that is wanted.
 */
export const BLOW_MAX_PEAK = 10;
/**
 * How many prominent bins it takes to call something a pitch.
 *
 * One was the rule and one is wrong. The bins of a noise spectrum are
 * Rayleigh-distributed, so across four hundred of them a lone outlier ten
 * times its neighbours' average turns up by chance constantly — and every
 * genuine blow was being rejected by a single unlucky bin. A pitch does not
 * produce one peak: it produces a *comb* of them, evenly spaced, one per
 * harmonic. Counting is what separates a comb from an accident.
 */
export const BLOW_MAX_PEAKS = 3;
/** Bins either side to compare against — about 170 Hz at the size in use. */
const PEAK_WINDOW = 4;
/** Scratch for the neighbour median. Fixed size, so nothing is allocated. */
const NEIGHBOURS = new Float64Array(PEAK_WINDOW * 2);
/** Quieter than this in any bin and it is rounding error, not sound. */
const SILENT_DB = -110;

/**
 * Whether this spectrum is wind rather than a voice.
 *
 * `spectrum` is decibels, as `AnalyserNode.getFloatFrequencyData` reports it.
 * `scratch` holds the same bins as power and is handed in so that nothing is
 * allocated: this runs sixty times a second.
 */
export function looksLikeWind(
  spectrum: Float32Array,
  binHz: number,
  scratch: Float32Array,
): boolean {
  if (spectrum.length === 0 || scratch.length < spectrum.length) return false;
  // Without a sample rate there is no way to find 320 Hz, and guessing lands
  // the whole spectrum inside the low band — which makes every loud noise in
  // the room read as breath and leaves the letter permanently scattered.
  if (binHz <= 0) return false;

  const lowBins = Math.min(spectrum.length, Math.max(1, Math.round(BLOW_HZ / binHz)));
  let total = 0;

  for (let i = 0; i < spectrum.length; i++) {
    const power = Math.pow(10, Math.max(spectrum[i] as number, SILENT_DB) / 10);
    scratch[i] = power;
    total += power;
  }
  if (total <= 0) return false;

  // Starts just past the low band. A wider guard was tried, on the reasoning
  // that breath rolls off rather than stopping dead and its shoulder might read
  // as a peak. It turns out not to: a slope has every bin resembling its
  // neighbours, and rough breath with nine decibels of bin-to-bin noise still
  // passes without it. Removed rather than kept — no case could be built that
  // told the two apart, and untested caution is just untested code.
  let peaks = 0;
  for (let i = lowBins + PEAK_WINDOW; i < spectrum.length - PEAK_WINDOW; i++) {
    // The **median** of the neighbours, not their mean. A low voice puts its
    // harmonics only three or four bins apart, so a window wide enough to see
    // past the noise also contains the next two harmonics — and their mean is
    // then so high that nothing looks prominent and every deep «أوووو» read as
    // breath. The median of a window holding a few tall bins is still a
    // typical quiet one, which is exactly the background wanted.
    let at = 0;
    for (let k = i - PEAK_WINDOW; k <= i + PEAK_WINDOW; k++) {
      if (k !== i) NEIGHBOURS[at++] = scratch[k] as number;
    }
    NEIGHBOURS.sort();
    const middle = ((NEIGHBOURS[PEAK_WINDOW - 1] as number) + (NEIGHBOURS[PEAK_WINDOW] as number)) / 2;
    if ((scratch[i] as number) > middle * BLOW_MAX_PEAK) {
      peaks += 1;
      if (peaks >= BLOW_MAX_PEAKS) return false;
    }
  }
  return true;
}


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
