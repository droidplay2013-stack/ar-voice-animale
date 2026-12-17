/**
 * Whether the child has only started the sentence.
 *
 * **Chrome settles an utterance on a pause, not on a sentence.** «ارسم لي…
 * نجمة» has a pause in the middle of it — every child's does, because the
 * thinking happens after the asking — and Chrome ends the session there,
 * delivers «ارسم لي» as a *final* result, and chimes. The genie then read that
 * final the only way it could: words it heard and cannot draw, so it said so
 * out loud, over the half of the sentence the child was still saying. Reported
 * as «ما أن أقول ارسم لي… يبدأ في الطنطنة كأني قلت شيئاً خاطئاً», which is
 * exactly what it was.
 *
 * So a settled utterance made of nothing but opening words is not a request
 * that failed. It is a sentence in progress, and the only right response is to
 * say nothing and keep listening — the child finishes with «نجمة», which is a
 * complete request on its own and needs no joining up.
 *
 * **It must stay a closed list.** The temptation is to call anything
 * unrecognised "probably unfinished" and never decline at all, which would
 * take away the one honest answer the genie has for «ارسم لي حصان» — there is
 * no horse, and silence there teaches a child that speaking does not work.
 * «حصان» is not on this list, so that request still gets its answer.
 */

import { normalizeSpoken, spokenWords } from '@/voice/spokenText';

/**
 * Words that open a request without naming anything.
 *
 * Normalised the same way the matcher normalises — ة to ه, hamza to bare alef
 * — because these are compared against what an engine wrote down, not against
 * what anyone typed.
 *
 * «حرف» is here and carries the risk worth naming: it is also how a letter is
 * asked for, «ارسم لي حرف عين». That is safe only because this is consulted
 * *after* the catalogue has been searched, so a sentence that names a letter
 * has already matched and never reaches here.
 */
const OPENERS: ReadonlySet<string> = new Set(
  [
    // The verb, and the engine's spellings of it run together with the pronoun.
    'ارسم',
    'ارسملي',
    'ارسمي',
    'اعمل',
    'اعملي',
    'سو',
    // Wanting.
    'بدي',
    'بدنا',
    'اريد',
    'عايز',
    'عاوز',
    'ممكن',
    // Politeness and address. «يا فوفو» is in almost every sentence a child says.
    'لي',
    'لنا',
    'من',
    'فضلك',
    'يا',
    'فوفو',
    'هيا',
    'الان',
    'please',
    // Kinds. Asked for far more often than any particular one is named.
    'حرف',
    'شكل',
    'صوره',
    'رسمه',
    'واحد',
    'واحده',
  ].map((word) => normalizeSpoken(word)),
);

/** True when every word said so far is an opening and none of them is a thing. */
export function isLeadIn(transcript: string): boolean {
  const words = [...spokenWords(transcript)];
  if (words.length === 0) return false;
  return words.every((word) => OPENERS.has(word));
}
