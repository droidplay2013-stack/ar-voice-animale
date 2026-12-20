import { CommandAction } from '@/commands/Command';

/**
 * The Arabic vocabulary of the game — data only.
 *
 * `LocalCommandParser` (phase 8) reads this table; no parsing logic lives here.
 * Adding a new phrase for an existing action is a one-line change and needs no
 * code change at all. See docs/COMMANDS.md.
 */
export interface CommandDefinition {
  readonly action: CommandAction;
  /** Phrases as a child would say them. Matched after normalization (see docs/COMMANDS.md). */
  readonly phrases: readonly string[];
  /** Arabic sentence shown in the UI when the command succeeds. */
  readonly feedback: string;
}

export const COMMAND_DEFINITIONS: readonly CommandDefinition[] = Object.freeze([
  {
    action: CommandAction.Come,
    phrases: ['تعال عندي', 'تعال هنا', 'تعال', 'اجي', 'يلا تعال'],
    feedback: 'جاي!',
  },
  {
    // **Not «اجلس».** The word was there for four months and the dog never
    // sat: measured against the standing pose, this animation puts the head
    // 2.6 cm off the floor with the hindquarters up — a dog lying down with
    // its head on the ground. The whole 35.7-second timeline was searched and
    // there is no sitting pose anywhere in this model; what looks like one
    // after the roll-over is the dog standing with its head raised, its head
    // within 5 cm of standing height and all four paws down.
    //
    // A child who says «اجلس» and watches a dog lie down and sleep learns
    // that the word means something it does not. The command now says what
    // the animation does, so the word and the picture agree.
    action: CommandAction.LieDown,
    // «ارقد» is not here on purpose: it is one letter from «أريد», and the
    // parser forgives one letter, so «لا أريد» put the dog to sleep. Caught by
    // the guard that already existed for «قف» rhyming with «كف».
    phrases: ['نم', 'نام', 'استلق', 'نام هنا'],
    feedback: 'نام!',
  },
  {
    action: CommandAction.Stand,
    phrases: ['قوم', 'قم', 'انهض', 'وقوف'],
    feedback: 'وقف!',
  },
  {
    action: CommandAction.Stop,
    phrases: ['توقف', 'قف', 'وقف', 'بس', 'استنى'],
    feedback: 'توقف.',
  },
  {
    action: CommandAction.Walk,
    phrases: ['امش', 'امشي', 'تمشى'],
    feedback: 'يمشي.',
  },
  {
    action: CommandAction.Run,
    phrases: ['اركض', 'اجري', 'بسرعة'],
    feedback: 'يجري!',
  },
  {
    action: CommandAction.Jump,
    phrases: ['اقفز', 'نط', 'اطفر'],
    feedback: 'قفز!',
  },
  {
    action: CommandAction.Bark,
    phrases: ['انبح', 'ووف', 'هات صوتك'],
    feedback: 'ووف ووف!',
  },
  {
    action: CommandAction.Follow,
    phrases: ['اتبعني', 'تعال ورايا', 'الحقني'],
    feedback: 'يتبعك.',
  },
  {
    action: CommandAction.Fetch,
    phrases: ['جيب الكرة', 'هات الكرة', 'احضر الكرة'],
    feedback: 'راح يجيب الكرة!',
  },
  {
    action: CommandAction.Dance,
    phrases: ['ارقص', 'رقص'],
    feedback: 'يرقص!',
  },
  {
    // Also what a whistle asks for, which is the gesture a dog is actually
    // trained with — and the one trick in the list a child will try first.
    action: CommandAction.RollOver,
    phrases: ['تدحرج', 'لف', 'استدر', 'دحرج'],
    feedback: 'تدحرج!',
  },
  {
    // The model's fourth and last real action, and it had no words at all:
    // the dog could shake a paw and no child could ask it to.
    action: CommandAction.ShakePaw,
    phrases: ['صافحني', 'هات يدك', 'هات ايدك', 'اعطني يدك', 'سلم علي'],
    feedback: 'ناولك يده!',
  },
]);

/** Arabic number words a child would use ("اقفز مرتين"). Consumed by the parser in phase 8. */
export const ARABIC_COUNT_WORDS: Readonly<Record<string, number>> = Object.freeze({
  'مرة': 1,
  'مرتين': 2,
  'ثلاث': 3,
  'ثلاثة': 3,
  'اربع': 4,
  'أربع': 4,
  'خمس': 5,
});
