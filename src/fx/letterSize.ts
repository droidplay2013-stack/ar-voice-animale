/**
 * How big a finished letter stands, in metres at scene size 1.
 *
 * One place, because three things are cut to it — the dust that gathers into
 * the letter, the stone that replaces it and the shadow underneath — and a
 * letter that changes size as it turns to stone is the first thing an eye
 * catches. They were 19 cm by 26 cm, as tall as the scene is deep, and read as
 * too big on a real table: «حجم الحرف كبير اريد تصغيره». Now about a hand high.
 */
export const LETTER_HEIGHT = 0.13;

/** The widest a letter may be: «س» is several times wider than «ا» is. */
export const LETTER_MAX_WIDTH = 0.18;

/**
 * The letter that opens the dog's scene, which was bigger still at 27 cm.
 *
 * Cut by the same third. It stays larger than a quiz letter because the dust
 * goes on to spell a whole word at four fifths of this height, and it is read
 * from further back: the show hangs over the spot the dog will stand on.
 */
export const OPENING_LETTER_HEIGHT = 0.185;

/** The widest the opening letter, or the word after it, may be. */
export const OPENING_MAX_WIDTH = 0.235;
