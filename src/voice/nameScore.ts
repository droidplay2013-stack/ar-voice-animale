/**
 * How well something a child said names one thing, 0 to 100.
 *
 * Lifted out of `quiz/hearLetter.ts` unchanged when the studio needed to hear
 * what to draw. Both questions are the same question — which entry in a table
 * did this phrase name? — and the bands below are the part that was expensive
 * to get right: each one is a fault that reached a child, and the comments say
 * which. Writing a second copy for the studio would have meant discovering all
 * of them twice.
 *
 * The caller supplies the candidates and decides what a tie means. This file
 * only scores one heard word against one name.
 */

/**
 * Levenshtein distance, stopped as soon as it passes `limit`.
 *
 * The limit is not an optimisation — it is what keeps the comparison honest.
 * Without it a long misheard word scores a distance against every short name
 * and the arithmetic starts proposing answers for phrases that contain none.
 */
function distanceWithin(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;

  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const row = [i];
    let best = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      const value = Math.min(
        (previous[j] as number) + 1,
        (row[j - 1] as number) + 1,
        (previous[j - 1] as number) + cost,
      );
      row.push(value);
      best = Math.min(best, value);
    }
    if (best > limit) return limit + 1;
    previous = row;
  }
  return previous[b.length] as number;
}

/**
 * How well one heard word names one letter, 0 to 100.
 *
 * The bands are ordered by how much of the word had to be *assumed*: nothing
 * for an exact hit, a little for a word that one contains, more for a word
 * that had to be corrected. A single letter is only ever matched exactly —
 * «ج» is one character, and one character away from it is a different letter.
 */
export function score(heard: string, name: string, loose: boolean): number {
  if (heard === name) return 100;
  if (name.length <= 1 || heard.length <= 1) return 0;

  // One extra character at the end, no more — a word half-said («جي» for
  // «جيم») or one the engine ran on («جيمم»). Beyond that the shared opening
  // stops meaning anything: «بابا» opens with «با» and is not an answer.
  if (
    Math.abs(heard.length - name.length) <= 1 &&
    (heard.startsWith(name) || name.startsWith(heard))
  ) {
    return 75;
  }
  // Containment needs a name long enough to be unmistakable. At two
  // characters it is not: «با» sits inside «تعبان», and a child saying «انا
  // تعبان» to their mother was being marked as answering «باء».
  //
  // And it is withheld from the phonetic pass, along with the correction
  // below. Generosity does not add, it multiplies: «بدي مي» — a child asking
  // their mother for water — runs together into «بديمي», which once folded
  // *contains* the folded «جيم», and «كيف حالك» is one further edit from the
  // folded «قاف». Both were answering the quiz.
  //
  // **The fold replaces the edit allowance rather than joining it.** It is
  // already a substitution's worth of forgiveness, spent where it is known to
  // be needed — on the consonant the engine confuses — and that is the whole
  // of what the second pass gets. It costs nothing: every misrecognition it
  // is there to catch lands exactly on the name once folded, not near it.
  if (!loose) return 0;
  if (name.length >= 3 && heard.includes(name)) return 70;

  const allowed = name.length >= 4 ? 2 : 1;
  const distance = distanceWithin(heard, name, allowed);
  if (distance > allowed) return 0;

  const lead = commonPrefix(heard, name);
  // A corrected word has to agree on its first sound. Without that rule
  // «أين» is one edit from «سين» and a child asking their mother «أين
  // الكرة؟» answers the quiz with س. The opening consonant is also the part
  // an engine gets right most reliably, so demanding it costs almost nothing.
  if (lead === 0) return 0;

  // The shared opening then breaks ties between names the same distance away,
  // and those ties are the common case rather than the exotic one: «جين» is
  // one edit from «جيم» *and* from «سين», and without this it reads as an
  // ambiguous answer and is thrown away — where a listener would have no doubt.
  return (distance <= 1 ? 60 : 45) + lead;
}

/** How many characters two words open with in common. */
function commonPrefix(a: string, b: string): number {
  const limit = Math.min(a.length, b.length);
  let shared = 0;
  while (shared < limit && a[shared] === b[shared]) shared++;
  return shared;
}
