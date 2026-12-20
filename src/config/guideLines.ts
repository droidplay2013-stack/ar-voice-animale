/**
 * Everything the genie can say without a network.
 *
 * Two tiers, and the difference is the whole point:
 *
 *  - `replies` holds lines written *for one particular letter or shape*. A
 *    sentence about ص that mentions its shape, or about a fish that mentions
 *    the sea, cannot be produced by a template. This is where harvested model
 *    lines land once a human has read them and kept the good ones.
 *  - `letterReplies` / `shapeReplies` are the templates that cover everything
 *    with no line of its own, so the bank is never required to be complete.
 *
 * `{name}` is substituted with what the child chose. Specific lines usually
 * name the thing themselves and need no placeholder.
 *
 * Generated in part by `tools/bake-lines.mjs` from a reviewed harvest — but it
 * is ordinary data and hand-editing it is expected. See `docs/AI.md`.
 */

import type { DrawableKind } from './drawables';

export interface GuideLineBank {
  readonly greetings: readonly string[];
  /** Lines for one specific drawable, keyed by its id. */
  readonly replies: Readonly<Record<string, readonly string[]>>;
  readonly letterReplies: readonly string[];
  /** For shapes with a feminine name — نجمة, وردة, سيارة. */
  readonly shapeReplies: readonly string[];
  /**
   * The same three lines for shapes with a masculine name.
   *
   * Arabic makes the demonstrative and the adjective agree with the noun, so
   * one set cannot serve both. The single set that used to be here was the
   * feminine one, and it was being said about every shape — «هذه كلب», «كلب
   * قادمة» — which is wrong Arabic spoken aloud to a child who is learning the
   * language from it.
   */
  readonly masculineShapeReplies: readonly string[];
  /**
   * What the genie says to a request it heard but cannot draw.
   *
   * It needs its own line, and it must not be «لم أسمعك». A child who asked
   * for a horse was heard perfectly; the table simply has no horse in it, and
   * telling them to say it again sends them round the same loop until they
   * stop asking. This says the truth and points at what is on the buttons.
   */
  readonly cannotDraw: readonly string[];
}

/**
 * The three templates that fit one drawable, agreeing with its name.
 *
 * One function rather than a conditional at each of the four call sites — the
 * brain, the recorder, and two tests — because a call site that picks the wrong
 * set produces grammatical Arabic about the wrong thing, which no type can
 * catch and nothing reports.
 */
export function templatesFor(
  drawable: { readonly kind: DrawableKind; readonly gender?: 'masculine' | 'feminine' },
  lines: GuideLineBank = GUIDE_LINES,
): readonly string[] {
  if (drawable.kind === 'letter') return lines.letterReplies;
  return drawable.gender === 'masculine' ? lines.masculineShapeReplies : lines.shapeReplies;
}

export const GUIDE_LINES: GuideLineBank = Object.freeze({
  /**
   * **One greeting, and it is the same shape as the quiz's.**
   *
   * There used to be three, picked at random, and two of them never said who
   * was talking — a child who opened the studio twice met a different stranger
   * each time. The quiz now opens with a name and a task in one breath, and
   * this mode was asked to match it: «في ارسم لي أيضاً أريد مقدمة مثلها».
   *
   * Still an array, because `ScriptedGuideBrain` picks from it and a mode that
   * grows a second greeting should not need a new code path to say it.
   *
   * **And a question, not an announcement.** It ends by asking, so the child's
   * turn is obvious without anything on screen having to say so — the shortest
   * way to make a mode feel like a conversation rather than a menu.
   */
  greetings: [
    'مرحباً! أنا فوفو، ماذا أرسم لك؟',
  ],

  // Empty until a harvest fills it. The genie is complete without it; every
  // line here is an improvement on a template, not a missing piece.
  replies: Object.freeze({}),

  // A letter is always spoken of as «حرف», which is masculine whichever letter
  // it is, so these need no second set.
  /**
   * **«أحسنت» is praise, and nobody guessed anything here.**
   *
   * The line was «أحسنت! هذا {name}… شاهد!», which belongs to the quiz — there
   * the child is shown a letter and names it, and being right earns praise.
   * In this mode the child *asks*, and congratulating them for asking says
   * they passed a test that was never set. Reported as «لماذا يقول أحسنت هذا
   * حرف باء عند اختيار رسم حرف؟».
   *
   * Both lines now answer a request instead of marking an answer.
   */
  letterReplies: [
    'حسناً… سأرسم لك {name}. شاهد!',
    'حاضر! سأرسم لك {name} الآن.',
  ],

  // **Every line names the thing.** «شاهد الغبار» was one of the three, and it
  // spent the one moment the child is listening hardest on the machinery
  // rather than on the word: a child who has just asked for a star wants to
  // hear «هذه نجمة», which is the whole of what the mode teaches. Dropped
  // rather than rewritten, because the other two already name it and are
  // recorded — a new line would be a silent line one time in three.
  /**
   * **And one of the three repeats the request back.** «حاضر! سأرسم لك شجرة»
   * was asked for by name, and it earns its place for a reason the other two
   * cannot: it is the only line that tells the child they were *understood*.
   * The other two name the thing, which is what the mode teaches; this one
   * confirms the thing was heard, which is what a child who has just spoken
   * into a phone is waiting to find out.
   *
   * No gender agreement in it — «سأرسم لك شجرة» and «سأرسم لك قمر» are both
   * right — so the same sentence sits in both banks and bakes to one clip.
   */
  shapeReplies: [
    'حاضر! سأرسم لك {name} الآن.',
    'يا له من اختيار! هذه {name}.',
    'حسناً… {name} قادمة!',
  ],

  masculineShapeReplies: [
    'حاضر! سأرسم لك {name} الآن.',
    'يا له من اختيار! هذا {name}.',
    'حسناً… {name} قادم!',
  ],

  cannotDraw: [
    'سمعتُك! لكنّي لا أعرف رسم هذا بعد… اختر من الأسفل.',
    'آه، هذه لا أعرفها! جرّب واحدة من هذه.',
  ],
});
