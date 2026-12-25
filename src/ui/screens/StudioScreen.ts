import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el, type Screen } from '../Screen';
import { createArCoach } from '../arCoach';
import { createRoomControls } from '../roomControls';
import { createEffectsBar } from '../effectsBar';
import { voiceTroubleLine } from '@/ui/voiceTrouble';

/**
 * The genie's studio HUD: what it just said, and what the child can pick.
 *
 * It decides nothing. The offer arrives as a fact (`guide:offer`) and a press
 * leaves as an intent (`ui:choice-made`); which letters exist, whether a choice
 * is allowed right now, and what happens next are all somebody else's business.
 * That is what lets the same buttons be replaced by a spoken word later without
 * touching anything below them.
 */
/**
 * **The example is an example, and it is shown once.**
 *
 * It used to read «قل: ارسم لي قطة» on every turn, which says two wrong things
 * at once. It reads as an instruction to say that exact sentence — so a child
 * asks for a cat, gets a cat, and is told to ask for a cat again — and by the
 * third round it is teaching nothing and occupying the one line that could say
 * something useful. «قل له مثلاً» makes it an example in the only word a child
 * needs, and after the first request the chip stops teaching and just says
 * someone is listening.
 *
 * Asked for as «عدل قل ارسم لي قطة الى "قل له مثلا ارسم لي قطة" ثم لا تظهرها
 * بعدها».
 */
const ASK_FIRST = 'قل له مثلاً: ارسم لي قطة';
const ASK_AGAIN = 'أنا أسمعك…';

export class StudioScreen implements Screen {
  readonly id = 'studio';
  private readonly resources = new DisposableStore();
  /**
   * Whether the child has asked for anything yet. One drawing is enough: a
   * child who has been answered once has learnt what the chip is for.
   */
  private hasAsked = false;

  mount(context: GameContext): HTMLElement {
    const back = el('button', {
      className: 'hud__back',
      text: '‹ خروج',
      attrs: { type: 'button', 'aria-label': 'رجوع إلى القائمة' },
    });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    // What the genie is saying, shown as well as spoken: most devices have no
    // Arabic voice, and the line must never be audio-only.
    const line = el('p', { className: 'guide-line' });
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        line.textContent = text;
        line.classList.add('guide-line--visible');
      }),
    );

    // Until the scene is on a surface there is nothing to choose from, only
    // somewhere to put it. The hint appears when a surface is under the aim and
    // goes for good once the child has tapped.
    // One instruction, staged and self-dismissing. See `ui/arCoach.ts`:
    // it speaks from the first second rather than waiting for a surface,
    // and once the lesson starts it leaves for good.
    const coach = createArCoach(context, 'table');
    this.resources.add(coach);

    // **Says that asking out loud is possible at all.**
    //
    // The three buttons are the whole of what the mode looked like it offered.
    // The catalogue holds forty, and the other thirty-seven can only be
    // reached by asking — so a child who does not know they may ask is using a
    // tenth of the mode. A tap reopens the ears after a long silence, as in
    // the quiz: the microphone lets go after about ten seconds rather than
    // chiming at a child who is thinking.
    const mic = el(
      'button',
      {
        className: 'mic mic--button',
        attrs: { type: 'button', 'aria-label': 'اطلب ما يرسمه' },
      },
      [
        el('span', { className: 'mic__dot' }),
        el('span', { className: 'mic__text', text: ASK_FIRST }),
      ],
    );
    const micText = mic.querySelector('.mic__text') as HTMLElement;
    const askAgain = (): void => context.bus.emit('ui:listen-again', {});
    mic.addEventListener('click', askAgain);
    this.resources.addFn(() => mic.removeEventListener('click', askAgain));

    /**
     * One question with one answer, as in the quiz: is it the child's turn to
     * speak, on a device that can hear? See `EnglishScreen` for what splitting
     * it between the listening event and the phase cost there — this screen had
     * the same split, removing the chip on every phase but `waiting` and
     * relying on the recogniser to put it back.
     */
    let childsTurn = false;
    let canHear = true;
    const paintChip = (): void => {
      mic.classList.toggle('mic--visible', childsTurn && canHear);
    };

    this.resources.add(
      context.bus.on('voice:listening-changed', ({ listening, reopens }) => {
        // What the chip *says*, not whether it is there. A sleeping chip is
        // kept rather than hidden while the turn stands: one that vanishes
        // takes the way back with it, and the sleeping state says how to wake
        // it, because a chip inviting speech into a microphone nothing is
        // holding is a lie rather than an instruction.
        mic.classList.toggle('mic--asleep', !listening);
        // **Three states, not two.** «اضغط وتكلّم» is a real instruction only
        // where a tap is the only way back — the browser's recogniser, which
        // sleeps on purpose to save a tone. On the server's ears nothing
        // closed and nothing needs pressing; the game is between the genie's
        // line and the child's turn, and the honest word for that is «wait».
        // Telling a four-year-old to press a button they do not need is how
        // «أريد التحدث بسلاسة» turned into a hunt for a chip.
        // Lit and moving only where a press is really what is missing.
        mic.classList.toggle('mic--press', !listening && !reopens);
        micText.textContent = listening
          ? (this.hasAsked ? ASK_AGAIN : ASK_FIRST)
          : reopens
            ? 'لحظة…'
            : 'اضغط وتكلّم';
      }),
    );
    this.resources.add(
      context.bus.on('voice:error', ({ code, message }) => {
        // A failure that asking again will not fix, named in the one place the
        // adult is already looking. See `voiceTroubleLine`.
        const trouble = voiceTroubleLine(code, message);
        if (!trouble) return;
        mic.classList.add('mic--visible', 'mic--broken');
        micText.textContent = trouble;
      }),
    );
    this.resources.add(
      context.bus.on('voice:availability', ({ available }) => {
        // Nothing is said about a device that cannot hear: the buttons were
        // always a way to choose, and a notice about a missing microphone is a
        // problem invented for the child.
        canHear = available;
        paintChip();
      }),
    );
    // What it heard, written down — the same diagnostic the quiz carries, and
    // needed here for the same reason: a request that changes nothing could be
    // a deaf microphone, a misheard word, or a word heard correctly that the
    // catalogue has no entry for, and those look identical from outside.
    const heard = el('p', { className: 'heard' }, [
      el('span', { className: 'heard__label', text: 'سمعتُ' }),
      el('span', { className: 'heard__text' }),
    ]);
    const heardText = heard.querySelector('.heard__text') as HTMLElement;
    this.resources.add(
      context.bus.on('voice:partial', ({ transcript, isFinal }) => {
        const said = transcript.trim();
        if (!said) return;
        heard.classList.add('heard--visible');
        heard.classList.toggle('heard--live', !isFinal);
        heardText.textContent = said;
        if (isFinal) micText.textContent = said;
      }),
    );

    // **A sign that the wait is the server's, not the game's.** Between a
    // child saying what they want and anything moving there is a second or
    // more of nothing, and nothing is exactly what a broken game looks like.
    // Three dots animated in CSS rather than a spinner, because a spinner in
    // this HUD would be the only thing on screen that is not a face, a word
    // or a toy. Asked for as «اجعله يظهر على الشاشة انه يفكر».
    const thinking = el('p', { className: 'thinking' }, [
      el('span', { className: 'thinking__text', text: 'يفكّر' }),
      el('span', { className: 'thinking__dots', attrs: { 'aria-hidden': 'true' } }, [
        el('span'),
        el('span'),
        el('span'),
      ]),
    ]);
    this.resources.add(
      context.bus.on('guide:thinking', ({ thinking: busy }) =>
        thinking.classList.toggle('thinking--visible', busy),
      ),
    );

    const choices = el('nav', {
      className: 'choices',
      attrs: { 'aria-label': 'اختر ما يرسمه المساعد' },
    });
    this.resources.add(
      context.bus.on('guide:offer', ({ offer }) => {
        // An empty offer is not an error: it is the genie saying "not now",
        // while it draws. The row empties rather than going grey, because a
        // greyed button still invites the press it is about to refuse.
        choices.replaceChildren(
          ...offer.map((drawable) => this.createChoice(context, drawable)),
        );
      }),
    );

    // What the child does *to* the shape once it is there, as opposed to what
    // they ask for. Hidden until there is something to play with — an inert
    // control teaches a child that controls are sometimes lies.
    const effects = createEffectsBar(context, this.resources);
    // **The seconds after the shape appears were empty.** A row of five new
    // buttons arrives with nothing saying what they are, and a child who has
    // just been answered reads a new row as another question. It names the
    // *actions* rather than the buttons, because clapping and blowing are
    // things a child already knows how to do — the lesson is that doing them
    // at the genie's drawing works.
    //
    // Written, not spoken: no recording exists for it, and the device's own
    // Arabic synthesis is off throughout this project. It arrives with the
    // buttons and leaves with them.
    const playHint = el('p', {
      className: 'hud__caption effects__hint',
      // **Names what it is talking about, and fits a letter too.** «جرّبها» has
      // no antecedent a four-year-old can find — *try what?* — and four bare
      // verbs read as a list of noises rather than things to do *to the
      // drawing*. «الشكل» was the first fix and was half wrong: two of the
      // three modes here draw a letter, and a letter is not a shape. «معه»
      // covers both without naming either, and each verb is attached to it.
      text: 'تفاعل معه الآن! صفّق له مرّة · صفّر · انفخ عليه · اصرخ',
    });
    // The way on, and the same button the quiz uses, for the same reason: the
    // seconds after a shape appears are the only ones where the clap, the pop
    // and the breath have anything to act on, so nothing sweeps it away on a
    // timer. Set apart from the genie's offer row so it is never mistaken for
    // a fourth thing to draw.
    const next = el('button', {
      className: 'choice choice--next',
      attrs: { type: 'button', 'aria-label': 'ارسم شيئاً آخر' },
    }, [
      el('span', { className: 'choice__glyph', text: '👈' }),
      el('span', { className: 'choice__name', text: 'التالي' }),
    ]);
    const onNext = (): void => context.bus.emit('guide:next-requested', {});
    next.addEventListener('click', onNext);
    this.resources.addFn(() => next.removeEventListener('click', onNext));

    this.resources.add(
      context.bus.on('guide:phase', ({ phase }) => {
        // **`holding`, not `drawing`.** The request is accepted seconds before
        // the shape exists, and `drawing` is that gap: the dust is gathering
        // and the table is still empty. Offering the toys there put the line
        // on screen while there was nothing to use it on, and took it away
        // again around the time the shape finally appeared — which is the
        // whole of the complaint that nothing was said about the toys.
        // **The request was accepted.** `drawing` is the gap between a request
        // landing and the shape existing, so reaching it at all means the child
        // asked for something the genie understood — which is exactly when the
        // worked example has done its job and should stop repeating.
        if (phase === 'drawing') this.hasAsked = true;
        const playable = phase === 'holding' || phase === 'admiring';
        effects.classList.toggle('effects--visible', playable);
        // With the buttons, never without them: a caption for controls that
        // are not on screen is an instruction to press nothing.
        playHint.classList.toggle('effects__hint--visible', playable);
        // And the invitation to ask steps aside unless the genie is actually
        // waiting for one. Through the greeting and the whole of an answer the
        // ears are held, so leaving «قل: ارسم لي قطة» on screen invites the
        // child to speak into a microphone nothing is holding.
        childsTurn = phase === 'waiting';
        paintChip();
        // Held back through `holding`, which is the genie's own turn with the
        // shape — demonstrating what the toys do to it. The first thing
        // offered after a drawing is the reward, not a way past it.
        next.classList.toggle('choice--visible', phase === 'admiring');
      }),
    );

    // The genie starts talking as soon as its world is built, which is before
    // this screen exists. Announce that someone is listening now, and it will
    // say it again.
    context.bus.emit('ui:studio-ready', {});

    // Held, because it watches the room meter: a screen that dropped it
    // would leave a listener behind every time a mode is opened.
    const dials = createRoomControls(context);
    this.resources.addFn(() => dials.dispose());

    return el('section', { className: 'screen screen--overlay hud' }, [
      el('header', { className: 'hud__bar' }, [
        back,
        dials.element,
      ]),
      line,
      coach.element,
      el('footer', { className: 'hud__footer' }, [heard, thinking, mic, playHint, effects, next, choices]),
    ]);
  }



  dispose(): void {
    this.resources.dispose();
  }

  private createChoice(
    context: GameContext,
    drawable: { id: string; glyph: string; name: string },
  ): HTMLElement {
    const button = el(
      'button',
      {
        className: 'choice',
        attrs: { type: 'button', 'aria-label': drawable.name },
      },
      [
        el('span', { className: 'choice__glyph', text: drawable.glyph }),
        el('span', { className: 'choice__name', text: drawable.name }),
      ],
    );
    const onClick = (): void => context.bus.emit('ui:choice-made', { id: drawable.id });
    button.addEventListener('click', onClick);
    this.resources.addFn(() => button.removeEventListener('click', onClick));
    return button;
  }
}
