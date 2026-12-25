/**
 * Turns a line the child *reads* into the text the voice is *given*.
 *
 * Arabic is written without short vowels, so a text-to-speech engine has to
 * guess the case ending of every word — and it guesses from statistics, not
 * from grammar. In «هذا حرف A» it heard a noun before a foreign word and put a
 * kasra on it, saying *harfi* where the sentence calls for *harfu*. The same
 * guess is wrong somewhere in nearly every line the genie says.
 *
 * There is no rule that recovers the vowels: the ending depends on the word's
 * job in the sentence, which is exactly what the writing leaves out. So the
 * vowels are written down here instead. The bank of sentences is closed and
 * small, which is what makes that affordable — the same property that makes the
 * voice recordable in the first place.
 *
 * **Only the audio changes.** The screen still shows the plain line, because
 * that is what a child reads in a book; the diacritics exist to tell the engine
 * what to say, not to be looked at. `guide:line` is untouched.
 *
 * Two tiers, applied in order:
 *
 *  1. `PHRASES` — fragments long enough to fix a word's grammatical job, which
 *     is the only thing that can decide its ending. «حرف» is *ḥarfu* after
 *     «هذا», *ḥarfa* after «سأرسم لك», and *ḥarfin* before «في». One word,
 *     three endings, and only the phrase around it knows which.
 *  2. `WORDS` — the closed vocabulary: letter names, the words they begin, and
 *     the things the genie can draw. These carry no case ending because they
 *     are said in pausal form, which is how a child is taught to say them.
 *
 * A word in neither list is passed through untouched. That is the honest
 * behaviour for the lines the model invents at runtime, which no build step
 * could have anticipated: they are spoken exactly as well as they were before.
 */

/**
 * Emoji, flags, and the joiners that build them.
 *
 * A 🎉 at the end of a line is punctuation for the eye. Handed to the engine it
 * is either read out ("party popper") or swallowed with a stumble, and 🇬🇧 is a
 * pair of letters that some voices simply spell.
 */
const DECORATION =
  /[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE00}-\u{FE0F}\u{1F1E6}-\u{1F1FF}\u{200D}\u{20E3}]/gu;

/**
 * Fragments whose grammar has to be written down, longest first.
 *
 * Order is load-bearing where one fragment contains another: «أحسنت! هذا حرف»
 * must be tried before «أحسنت! هذا», or the shorter rule vowels the opening and
 * leaves «حرف» to be guessed all over again.
 */
const PHRASES: readonly (readonly [string, string])[] = [
  // The greetings.
  // The commas stay. They are not punctuation here — they are what stops the
  // engine swallowing one of the two long vowels in «فوفو», chosen by ear
  // against five other spellings (see `docs/VOICE.md`). The vowels are added
  // around that finding rather than in place of it.
  [
    'مرحباً! أنا، فوفو، ماذا تريدني أن أرسم لك؟',
    'مَرْحَبًا! أَنا، فُوفُو، ماذا تُريدُني أَنْ أَرْسُمَ لَك؟',
  ],
  ['أهلاً بك! عندي غبار سحري', 'أَهْلًا بِك! عِنْدي غُبارٌ سِحْرِيّ'],
  ['اختر شيئاً وسأرسمه!', 'اِخْتَرْ شَيْئًا وَسَأَرْسُمُهُ!'],
  [
    'مرحباً يا صديقي! ما الذي نرسمه اليوم؟',
    'مَرْحَبًا يا صَديقي! مَا الَّذي نَرْسُمُهُ الْيَوْم؟',
  ],

  // **He introduces himself in both modes, and the engine guessed both wrong.**
  //
  // Two faults at once, reported as «راعي النطق الصحيح للكلمات», and later a
  // greeting asked back in — «اجعل المساعد يرحب بالطفل».
  //
  // **One comma, after the name, not two around it.** Both commas cost real
  // time: «مرحباً! أنا، فوفو. هيا نحزر الحروف.» ran 4.44s, and the same line
  // with one comma and no full stop runs 3.33s — a second and a tenth, in
  // front of a child who has not been given anything to do yet. So the
  // finding above was tested rather than assumed: both clips were sent back
  // through Scribe, and both come back «مرحبًا أنا فوفو…» with the name
  // whole. The trailing boundary is what the vowel needed.
  //
  // Vowelled only where the ending is in doubt, which is the second half of
  // why these were slow. A line marked all the way through puts the engine
  // into the deliberate register it uses for recitation, and a four-year-old
  // meeting a new character does not want to be recited to.
  //
  // **And the line above said that while being marked all the way through.**
  // Asked again as «مقدمة احزر الحرف أريد أن ينطقها بشكل أفضل», and this time
  // measured rather than reasoned about: each wording was synthesised twice and
  // read back through Scribe.
  //
  // | wording | takes | spread |
  // | --- | --- | --- |
  // | fully vowelled | 4.31s, 3.33s | ~1.0s |
  // | vowelled on نَحزِر only | 3.52s, 4.12s | 0.60s |
  // | an ellipsis after the name | 3.42s, 4.31s | 0.89s |
  // | **marks only where the word needs one** | **3.00s, 3.15s** | **0.15s** |
  //
  // The spread is the finding, not the length. Every mark and every ellipsis
  // makes the delivery *unstable* — the engine is being asked to perform, and
  // what it performs differs from take to take. The fully vowelled line came
  // back from Scribe as «مرحبًا. أنا فوفو.», with a full stop forced in after
  // the greeting; none of the lighter wordings has one. A clip is baked once
  // and then shipped forever, so a wording that only sometimes lands well is
  // a wording that ships however it happened to land that day.
  //
  // What is left is the shadda on «هيّا», because that one is not decoration:
  // without it the word can be read «هِيَ». It makes no measurable difference
  // to the pace, and it is the only mark here that the word itself needs.
  ['مرحباً! أنا فوفو، هيا نحزر الحروف.', 'مرحباً! أنا فوفو، هيّا نحزر الحروف.'],
  ['مرحباً! أنا فوفو، ماذا أرسم لك؟', 'مَرْحَباً! أَنا فُوفُو، ماذا أَرْسُمُ لَك؟'],

  // **The line that introduces the dog had no entry at all**, so it was baked
  // from bare text while every comparable line in the game has one. Two words
  // in it are guesses without marks: «انظر» is the imperative of نَظَرَ and
  // wants its hamzat wasl and its damma, or the engine picks between «anẓar»
  // and «inẓir»; and «كلبي» is kalbī — a fatha away from kulbī, which is not
  // a word. Reported as «عند التعريف بالكلب الكلام يحتاج نطق بشكل صحيح».
  //
  // **Reported wrong twice, and the marks were the wrong fix the first time.**
  // «هذا كلبي انطقها صح». The two that carried a risk were both on the half
  // being complained about: `هٰذا` spells the long vowel with a dagger alif
  // (U+0670), a character no ordinary Arabic text uses and nothing promises
  // the engine handles, and the final `ـرْ` of `اُنْظُرْ` forces a hard stop
  // that clips the word.
  //
  // Four spellings were baked twice each and read back; all eight came back
  // word-perfect, 1.6–1.9s, so the measurement could not choose between them.
  // **Scribe transcribes words, not vowels** — the one thing being complained
  // about is the one thing it cannot see. So this falls back on the rule the
  // rest of this file was written from: a mark only where the word needs one.
  // «هذا كلبي» needs none — no Arabic reader is in doubt — and «انظر» keeps
  // the opening kasra, without which it reads «أَنْظُر», "I look".
  ['انظر! هذا كلبي.', 'اُنْظُر! هذا كلبي.'],

  // **The whole dog mode was baked from bare text.** Every line the genie says
  // in the quiz has an entry here; not one of the dog's did, and «كلّمه» is
  // what that cost. Scribe reads the shipped clip back as «كلما» — the engine
  // is not mispronouncing the word, it is saying a different one. Reported as
  // «كلمه ينطقها خطأ».
  //
  // Marking it does rescue it: «كَلِّمْهُ» comes back as «كلمه». But a word
  // that needed rescuing once will need it again on the next voice or the next
  // model, and there is a plainer verb that has never needed anything. «كلّمه»
  // is gone from both lines it was in.
  //
  // The rest is the rewrite that was asked for — «أريد أن يقول شيء مثل هذا
  // كلبي يمكنك اللعب معه… جرب أن تقول له: اجلس». It is also, measured, the
  // steadiest wording of the three tried: «يمكنك اللعب معه» ran 1.66s twice and
  // «جرّب أن تقول له: نم» — the same sentence with the last word changed,
  // because the dog was never sitting; see `config/commands.ts`.
  //
  // «له» is in all three prompts now, not just the first. A child told «جرّب أن
  // تقول له: اجلس» and then «الآن قل: تعال» is being told to say the second one
  // to nobody in particular, and the whole lesson is about talking *to* the dog.
  ['يمكنك اللعب معه!', 'يُمْكِنُكَ اللَّعِبُ مَعَه!'],
  ['تحدث إليه بصوتك… هو يسمعك!', 'تَحَدَّثْ إِلَيْهِ بِصَوْتِك… هو يَسْمَعُك!'],
  ['جرّب أن تقول له: اجلس', 'جَرِّبْ أَنْ تَقولَ لَهُ: اِجْلِسْ'],
  ['جرّب أن تقول له: نم', 'جَرِّبْ أَنْ تَقولَ لَهُ: نَمْ'],
  ['الآن قل له: تعال', 'الآنَ قُلْ لَهُ: تَعالْ'],
  ['والآن قل له: اقفز', 'وَالآنَ قُلْ لَهُ: اِقْفِزْ'],

  // The four the dog does well — «الحركات المتقنة للكلب هي الجلوس والوقوف
  // والمصافحة والتدحرج». Three new prompts and the menu that names all four.
  //
  // **«قوم», not «قف».** The first draft said «قف», which is the natural word
  // for *stand* and is this game's word for **stop** — `config/commands.ts`
  // gives it to CommandAction.Stop, so the genie would have told a child to say
  // a word that makes the dog stop moving, and the child would have watched it
  // do nothing. Caught by `polishedMoves.test.ts`, which runs every prompt
  // through the real parser for exactly this.
  ['الآن قل له: قوم', 'الآنَ قُلْ لَهُ: قُومْ'],
  ['والآن قل له: صافحني', 'وَالآنَ قُلْ لَهُ: صافِحْني'],
  ['وأخيراً قل له: تدحرج', 'وَأَخيراً قُلْ لَهُ: تَدَحْرَجْ'],
  ['جرب: اجلس، قوم، صافحني، تدحرج', 'جَرِّبْ: اِجْلِسْ، قُومْ، صافِحْني، تَدَحْرَجْ'],

  // The same fatha, for the same reason: «الحرف» is the predicate of «ليس»,
  // which is accusative. Said on every wrong answer, so the mistake was the
  // one a child hears most often in the whole game.
  [
    'لا، ليس هذا الحرف. جرّب مرّة أخرى!',
    'لا، لَيْسَ هٰذا الْحَرْفَ. جَرِّبْ مَرَّةً أُخْرى!',
  ],

  // The party.
  ['شغّل الموسيقى لنرقص معاً!', 'شَغِّلِ الْمُوسيقى لِنَرْقُصَ مَعًا!'],
  ['هيا نرقص معاً!', 'هَيّا نَرْقُصُ مَعًا!'],
  ['انتهت الأغنية', 'اِنْتَهَتِ الأُغْنِيَة'],
  ['شغّل واحدة أخرى!', 'شَغِّلْ واحِدَةً أُخْرى!'],

  // The two quizzes.
  ['هيا نتعرّف على الحروف العربية!', 'هَيّا نَتَعَرَّفُ عَلَى الْحُروفِ الْعَرَبِيَّة!'],
  ['هيا نتعلّم الحروف الإنجليزية!', 'هَيّا نَتَعَلَّمُ الْحُروفَ الإِنْجِليزِيَّة!'],
  ['ما هذا الحرف؟', 'ما هٰذَا الْحَرْف؟'],
  // The line the fault was reported on. «حرف» is the first half of a
  // possessive pair here, so it takes a damma: *hadha harfu A*.
  ['أحسنت! هذا حرف', 'أَحْسَنْتْ! هٰذا حَرْفُ'],
  // …and a kasra here, governed by «في» further along: *awwalu harfin fi*.
  ['أوّل حرف في', 'أَوَّلُ حَرْفٍ في'],
  ['قريب! انظر مرة أخرى', 'قَريب! اُنْظُرْ مَرَّةً أُخْرى'],

  // The studio, where `{name}` is already a whole phrase like «حرف جيم».
  ['أحسنت! هذا', 'أَحْسَنْتْ! هٰذا'],
  ['اختيار جميل. انظر إلى الغبار!', 'اِخْتِيارٌ جَميل. اُنْظُرْ إِلَى الْغُبار!'],
  // A third ending for the same word: the object of «سأرسم» takes a fatha.
  ['حاضر! سأرسم لك حرف', 'حاضِرْ! سَأَرْسُمُ لَكَ حَرْفَ'],
  ['حاضر! سأرسم لك', 'حاضِرْ! سَأَرْسُمُ لَكَ'],
  ['يا له من اختيار! سأرسم', 'يا لَهُ مِنِ اخْتِيارْ! سَأَرْسُمُ'],
  ['رائع! شاهد الغبار.', 'رائِعْ! شاهِدِ الْغُبار.'],
  ['حسناً… هيا نرسم', 'حَسَنًا… هَيّا نَرْسُمُ'],
  ['شاهد!', 'شاهِدْ!'],
  ['الآن.', 'الآنْ.'],

  // Whatever «حرف» is left is the head of a possessive pair, as in the studio's
  // «حرف جيم! اختيار جميل».
  ['حرف', 'حَرْفُ'],
];

/**
 * The closed vocabulary, in pausal form.
 *
 * No case endings on purpose. A child is taught to say «جِيمْ» and «كَلْبْ» with
 * the ending stopped, and a genie that decorates every noun with a case vowel
 * sounds like a newsreader rather than a friend.
 */
const WORDS: Readonly<Record<string, string>> = {
  // Letter names.
  ألف: 'أَلِفْ',
  باء: 'باءْ',
  تاء: 'تاءْ',
  ثاء: 'ثاءْ',
  جيم: 'جيمْ',
  حاء: 'حاءْ',
  خاء: 'خاءْ',
  دال: 'دالْ',
  ذال: 'ذالْ',
  راء: 'راءْ',
  زاي: 'زايْ',
  سين: 'سينْ',
  شين: 'شينْ',
  صاد: 'صادْ',
  ضاد: 'ضادْ',
  طاء: 'طاءْ',
  ظاء: 'ظاءْ',
  عين: 'عَيْنْ',
  غين: 'غَيْنْ',
  فاء: 'فاءْ',
  قاف: 'قافْ',
  كاف: 'كافْ',
  لام: 'لامْ',
  ميم: 'ميمْ',
  نون: 'نونْ',
  هاء: 'هاءْ',
  واو: 'واوْ',
  ياء: 'ياءْ',

  // The words the letters begin, and the things the genie draws.
  أرنب: 'أَرْنَبْ',
  بيت: 'بَيْتْ',
  تفاحة: 'تُفّاحَة',
  جمل: 'جَمَلْ',
  'دبّ': 'دُبّْ',
  'رمّان': 'رُمّانْ',
  سمكة: 'سَمَكَة',
  شمس: 'شَمْسْ',
  قمر: 'قَمَرْ',
  كلب: 'كَلْبْ',
  ليمون: 'لَيْمونْ',
  موز: 'مَوْزْ',
  نجمة: 'نَجْمَة',
  وردة: 'وَرْدَة',
  يد: 'يَدْ',
  قلب: 'قَلْبْ',
  شجرة: 'شَجَرَة',
  قطة: 'قِطَّة',
  عصفور: 'عُصْفورْ',
  سيارة: 'سَيّارَة',

  // The Arabic halves of the English mode's words.
  كرة: 'كُرَة',
  بيضة: 'بَيْضَة',
  عنب: 'عِنَبْ',
  ثلج: 'ثَلْجْ',
  عصير: 'عَصيرْ',
  مفتاح: 'مِفْتاحْ',
  أسد: 'أَسَدْ',
  أنف: 'أَنْفْ',
  برتقالة: 'بُرْتُقالَة',
  قلم: 'قَلَمْ',
  ملكة: 'مَلِكَة',
  مطر: 'مَطَرْ',
  مظلة: 'مِظَلَّة',
  شاحنة: 'شاحِنَة',
  ماء: 'ماءْ',
  ثعلب: 'ثَعْلَبْ',
  أصفر: 'أَصْفَرْ',
  حمار: 'حِمارْ',
  وحشي: 'وَحْشِيّ',
};

const escape = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/**
 * What may not sit against a word rule on either side.
 *
 * Arabic letters, so that «قمر» does not rewrite the middle of «أقمار» — and
 * combining marks, which is the guard that is easy to miss: a sukun is
 * `Script=Inherited`, not `Script=Arabic`, so a letters-only boundary let «باء»
 * match again inside the «باءْ» it had just produced and stack a second sukun
 * on it. That drift stays invisible until a manifest key and a lookup key
 * disagree, at which point every clip silently misses.
 */
const JOINED = '[\\p{Script=Arabic}\\p{M}]';

/** A word rule may only fire on a whole, still-unvowelled word. */
const wordRules: readonly (readonly [RegExp, string])[] = Object.entries(WORDS).map(
  ([from, to]) =>
    [new RegExp(`(?<!${JOINED})${escape(from)}(?!${JOINED})`, 'gu'), to] as const,
);

/**
 * The line as the voice should receive it.
 *
 * Idempotent by construction: every rule matches undecorated Arabic, and its
 * output carries diacritics, so a second pass finds nothing left to change.
 */
export function pronounce(line: string): string {
  let text = line.replace(DECORATION, '');
  // An em-dash between an English word and its Arabic meaning is a typographic
  // pause; some voices read it aloud as a word. A comma is the same pause and
  // is never spoken.
  text = text.replace(/\s+—\s+/g, '، ');

  for (const [from, to] of PHRASES) text = text.split(from).join(to);
  for (const [pattern, to] of wordRules) text = text.replace(pattern, to);

  return text.replace(/\s+/g, ' ').trim();
}

/**
 * The keys a line may have been recorded under, best first.
 *
 * The vowelled form is what the recorder is given now, so it comes first. The
 * plain form is what the bank was keyed by before the vowels existed, and a
 * clip under it still says the sentence — merely with the ending the engine
 * guessed. Falling back to it is why changing a pronunciation cannot strike the
 * genie dumb: re-recording needs an API key and a quota, and neither is
 * available to the running game.
 *
 * One definition, used by the player and by the test that checks coverage. Two
 * copies of this rule that drifted apart would report a bank as complete while
 * the game went quiet.
 */
export function clipKeys(line: string): readonly string[] {
  const spoken = pronounce(line);
  return spoken === line ? [line] : [spoken, line];
}
