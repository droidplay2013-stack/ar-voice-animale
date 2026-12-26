/**
 * What فوفو can say back to a child who said something that was not an answer.
 *
 * **A closed set, chosen by a model rather than written by one.** The genie's
 * voice is 173 recordings made once at build time; a sentence Claude invents
 * has no recording, and the device's own Arabic speech is bad enough that this
 * project switched it off on purpose. So the model is given these lines and
 * picks the one that fits — which keeps the real voice, costs one short
 * request, and cannot produce a line nobody recorded.
 *
 * That is the same bargain the drawing mode already makes with `DRAWABLE_IDS`:
 * the model's output is an **id from a list the game owns**, never content the
 * game then has to trust. Validated twice, on the way out of the proxy and on
 * the way into the client, and a value outside this set is simply dropped.
 *
 * Vowelled, because the baker hands the text to a speech engine and Arabic
 * without diacritics is a guess at where the vowels go. The clip is looked up
 * by this exact string, so these must not be edited after they are recorded
 * without re-baking.
 */

export const REPLY_LINES = Object.freeze({
  /** Something that was not about letters at all. The commonest case by far. */
  notALetter: 'أَنا أَسْمَعُك! قُلْ لي اِسْمَ الْحَرْف.',
  /** «بدي مي», «بدي ماما» — a want, which deserves an answer and not a repeat. */
  wants: 'بَعْدَ قَليل! نُنْهي هٰذا الْحَرْفَ أَوَّلًا.',
  /** «ما بعرف», «ما بعرفه» — admitting it, which is not a failure. */
  doesNotKnow: 'لا بَأْس! أَنا أُساعِدُك… اُنْظُرْ إِلى الْأَوَّل.',
  /** «شو؟», «عيد» — asking for the question again. */
  sayAgain: 'اُنْظُرْ جَيِّدًا… ما هٰذا الْحَرْف؟',
  /** A real letter name, but not one of the four on the table. */
  notOnOffer: 'لَيْسَ مِنْ بَيْنِها! اُنْظُرْ إِلى الْأَرْبَعَة.',
  /** «تعبت», «خلصنا», «بدي روح» — the end of a small child's patience. */
  tired: 'لُعْبَةٌ أَخيرَةٌ ثُمَّ نَرْتاح.',
  /** «مرحبا فوفو», «كيف حالك» — being spoken to, not answered. */
  hello: 'أَهْلًا بِك! هَيّا نُكْمِل.',
  /** «أنا شاطر», «عرفتها» — pride, which is worth agreeing with. */
  proud: 'نَعَم، أَنْتَ شاطِر!',
  /** The genie itself was addressed with a question it must not answer. */
  aboutMe: 'أَنا فُوفُو! وَأُحِبُّ أَنْ أَرْسُمَ مَعَك.',
  /** Nothing above fits, or the words were too broken to tell. */
  unclear: 'لَمْ أَسْمَعْكَ جَيِّدًا… قُلْها مَرَّةً أُخْرى.',
} as const);

export type ReplyId = keyof typeof REPLY_LINES;

/** Whether a string from the proxy names a line this game can actually say. */
export function isReplyId(value: unknown): value is ReplyId {
  return typeof value === 'string' && Object.hasOwn(REPLY_LINES, value);
}

/**
 * Replies that only say "that was not it".
 *
 * A child guessing is owed the same words for every wrong guess — «لا، ليس هذا
 * الحرف» — so these are replaced by that line. The rest answer something the
 * child actually asked for, and are kept.
 */
const WRONG_GUESSES: ReadonlySet<ReplyId> = new Set<ReplyId>(['unclear', 'notOnOffer', 'notALetter']);

export function meansWrong(reply: ReplyId): boolean {
  return WRONG_GUESSES.has(reply);
}
