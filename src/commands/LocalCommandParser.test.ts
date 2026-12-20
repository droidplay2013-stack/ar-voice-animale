import { describe, expect, it } from 'vitest';
import { CommandAction } from './Command';
import { parseCommand } from './LocalCommandParser';

describe('hearing a command', () => {
  it('takes the plain word', () => {
    expect(parseCommand('نم')).toBe(CommandAction.LieDown);
    expect(parseCommand('قف')).toBe(CommandAction.Stop);
    expect(parseCommand('اركض')).toBe(CommandAction.Run);
    expect(parseCommand('تدحرج')).toBe(CommandAction.RollOver);
  });

  it('takes it inside a sentence, which is how a child speaks', () => {
    // Nobody says one word to a dog.
    expect(parseCommand('يا كلب نم')).toBe(CommandAction.LieDown);
    expect(parseCommand('نام يا كلبي الحلو')).toBe(CommandAction.LieDown);
    expect(parseCommand('هيا جيب الكرة بسرعة')).toBe(CommandAction.Fetch);
  });

  it('ignores the hamza the engine chooses for itself', () => {
    // أ إ آ ا are one letter to the ear and four to a recogniser.
    expect(parseCommand('إستلق')).toBe(CommandAction.LieDown);
    expect(parseCommand('أستلق')).toBe(CommandAction.LieDown);
  });

  it('prefers the longer command when one contains another', () => {
    // «تعال عندي» contains «تعال», and both are commands. The longer one wins
    // on its own merits — two words found verbatim outrank one — which is why
    // the table no longer carries a hand-set priority for this. A field that
    // only existed to break this tie was a second place to keep the same
    // judgement, and it had drifted out of use without anybody noticing.
    expect(parseCommand('تعال عندي')).toBe(CommandAction.Come);
    expect(parseCommand('جيب الكرة')).toBe(CommandAction.Fetch);
  });

  it('does nothing when nothing was asked', () => {
    // The dog carries on doing what it was doing, which is the right answer to
    // being talked past. A child chatting to a parent in the room must not
    // have it running about.
    for (const chatter of [
      '',
      'ماما أين الكرة',
      'انظري يا ماما',
      'هذا كلب جميل جداً',
      'لا أريد',
    ]) {
      expect(parseCommand(chatter), `"${chatter}" moved the dog`).toBeUndefined();
    }
  });

  it('will not turn a short word into a command it merely rhymes with', () => {
    // «قف» is two characters. One character away from it lie «كف», «صف» and
    // «وقف» — and «وقف» is a *different* row of the same table. Short commands
    // are matched exactly for that reason.
    expect(parseCommand('كف')).toBeUndefined();
    // And the one this rule was re-learned on: «ارقد» was offered as a word
    // for lying down and sits one letter from «أريد», so «لا أريد» put the dog
    // to sleep. It is not in the table, and must not come back.
    expect(parseCommand('لا أريد')).toBeUndefined();
    expect(parseCommand('أريد الكرة')).toBeUndefined();
    expect(parseCommand('صف')).toBeUndefined();
  });

  it('forgives one wrong letter in a longer command', () => {
    // What an engine returns in a noisy room. Long enough that a single edit
    // cannot land it on a different word in the table.
    expect(parseCommand('اركظ')).toBe(CommandAction.Run);
    expect(parseCommand('تدحرح')).toBe(CommandAction.RollOver);
  });

  it('refuses a correction that does not even start the same', () => {
    // The guard that keeps conversation out: the opening sound is the part an
    // engine gets right most reliably, so a word one edit away that begins
    // differently is a different word.
    expect(parseCommand('نجلس')).toBeUndefined();
  });

  it('says nothing when two commands are asked at once', () => {
    // A child thinking aloud. Doing the first of them is a guess.
    expect(parseCommand('نام ولا قف')).toBeUndefined();
  });
});
