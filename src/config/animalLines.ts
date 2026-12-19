/**
 * What the genie says while teaching a child to talk to the dog.
 *
 * The mode had no words at all: a dog appeared on the table and the child was
 * left to discover, on their own, that it could be spoken to. Nobody discovers
 * that. Then it had three sentences said one after another and silence
 * afterwards, which taught exactly one word — «اجلس» — to a dog that
 * understands thirteen, and said nothing at all to a child whose first attempt
 * was not heard.
 *
 * Now it teaches one command, waits for it, and only then teaches the next.
 * See `animals/CommandLesson.ts` for the schedule; these are only the words.
 *
 * Config rather than code, like every other line bank here, because these are
 * recorded at build time and the recorder must read them without loading the
 * scene they belong to.
 */
export const ANIMAL_LINES = {
  /**
   * The first thing said once the dog is actually there, and it names **both**
   * ways of playing with it.
   *
   * It replaced «انظر! هذا كلبي.», which the introduction now does properly —
   * the genie asks what the letter is, the child answers, «ك مثل كلب!», and the
   * dog walks out of the dust. Announcing it again afterwards is introducing
   * someone who has already shaken hands.
   *
   * The buttons are named here rather than saved for the give-up line, because
   * a child whose microphone is refused should not have to fail twice over
   * nine seconds each to be told there was another way all along.
   */
  playWith: 'يمكنك اللعب معه!',
  /** The rule, in the fewest words that carry it. */
  invite: 'تحدث إليه بصوتك… هو يسمعك!',
  /** A sentence to repeat, because a rule alone is not a thing a child can do. */
  example: 'جرّب أن تقول له: اجلس',
  /** The second command, taught only once the first has actually worked. */
  /**
   * The four moves the dog does well, offered as a choice.
   *
   * Said when the child has not acted and again as the send-off, which are the
   * two moments a menu helps. The list is `animals/polishedMoves.ts`; this is
   * the only place it is spoken, and the order is the same.
   *
   * It is four seconds and a half, which is long — a four-item list is. Of the
   * forms measured it was the steadiest: «قل له: اجلس، قف، صافحني، أو تدحرج»
   * swung 4.36s to 5.71s across two takes, and this one 4.31s to 4.68s.
   */
  fourMoves: 'جرب: اجلس، قوم، صافحني، تدحرج',
  thenStand: 'الآن قل له: قوم',
  thenShake: 'والآن قل له: صافحني',
  thenRoll: 'وأخيراً قل له: تدحرج',
  /**
   * Said when the microphone has plainly not been working, and then it stops
   * asking. A guide that keeps requesting a word the device cannot hear is the
   * cruellest thing in the game, and the buttons have been there all along.
   */
  useButtons: 'لا بأس! اضغط الأزرار في الأسفل لتلعب معه.',
} as const;
