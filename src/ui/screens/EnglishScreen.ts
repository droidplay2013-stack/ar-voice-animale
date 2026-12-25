import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el, type Screen } from '../Screen';
import { createArCoach } from '../arCoach';
import { createRoomControls } from '../roomControls';
import { createEffectsBar } from '../effectsBar';
import { voiceTroubleLine } from '@/ui/voiceTrouble';

/**
 * The English quiz HUD: what the genie says, and four letters to choose from.
 *
 * The buttons are big and carry only the letter. No score, no timer, no streak
 * counter — a five-year-old naming letters is not competing, and a number that
 * goes down when they are wrong is the fastest way to teach them that pressing
 * is dangerous.
 */
export class EnglishScreen implements Screen {
  readonly id = 'english';

  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const back = el('button', { className: 'hud__back', text: 'رجوع', attrs: { type: 'button' } });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    // One instruction, staged and self-dismissing. See `ui/arCoach.ts`:
    // it speaks from the first second rather than waiting for a surface,
    // and once the lesson starts it leaves for good.
    const coach = createArCoach(context, 'table');
    this.resources.add(coach);

    const line = el('p', { className: 'guide-line' });
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        line.textContent = text;
        line.classList.add('guide-line--visible');
      }),
    );

    // Says when the game is listening — and, once it has stopped, takes a tap
    // to start it again.
    //
    // It was deliberately not a button, on the reasoning that the microphone
    // opens and closes by itself around each question and a control could only
    // ever be out of step with it. That held while the ears stayed open for a
    // whole question. They no longer do: Android charges a tone for every
    // session and the page cannot mute it, so an ear that hears nothing sleeps
    // after about ten seconds instead of chiming on. A child still thinking
    // about the letter needs a way back, and a tap is the only one that costs
    // nothing to offer.
    const mic = el(
      'button',
      {
        className: 'mic mic--button',
        attrs: { type: 'button', 'aria-label': 'أجب بصوتك' },
      },
      [
        el('span', { className: 'mic__dot' }),
        el('span', { className: 'mic__text', text: 'قل الحرف بصوتك' }),
      ],
    );
    const micText = mic.querySelector('.mic__text') as HTMLElement;
    const askAgain = (): void => context.bus.emit('ui:listen-again', {});
    mic.addEventListener('click', askAgain);
    this.resources.addFn(() => mic.removeEventListener('click', askAgain));

    /**
     * Whether the chip belongs on screen, which is **one question with one
     * answer**: is it the child's turn to speak, on a device that can hear?
     *
     * **It used to be two half-answers and neither owned it.** The listening
     * event added the chip and the phase took it away, so a chip removed at the
     * end of a question only came back if the recogniser happened to say
     * something about listening at the start of the next one. On the server's
     * ears it does — they reopen by themselves. On the browser's ears nothing
     * opens them but this chip, so nothing was announced, and the second letter
     * of the lesson had no way to be answered aloud: «عندما احزر الحرف بالعربي
     * وانتقل للي بعده لا ياتيني اضغط للتكلم».
     *
     * Asking it as one question also answers the second half of the same
     * report. «اضغط للتكلم» during the genie introducing himself is an
     * instruction to interrupt him — the greeting is not a question, and the
     * quiz is in `idle` while it plays. The chip now waits for the turn it is
     * actually about: «اريدها ان تظهر فقط عندما يجب على الطفل ان يتحدث».
     */
    let childsTurn = false;
    let canHear = true;
    const paintChip = (): void => {
      mic.classList.toggle('mic--visible', childsTurn && canHear);
      if (!(childsTurn && canHear)) mic.classList.remove('mic--heard');
    };

    // **Built before the handler that reads it, and that is not style.**
    // `EventBus.remember` replays a remembered event to a handler the moment it
    // registers — which is during this very function, because `App` opens the
    // mode and only then mounts the screen. A handler that reached forward to
    // anything declared below it hit the temporal dead zone, threw where the
    // bus swallows it, and left the rest of that handler unrun: the chip kept
    // its placeholder text and two tests said so. Anything a handler touches is
    // therefore declared above it.
    // A meter of the room, shown only while the game is listening.
    //
    // It exists because three different failures look identical without it:
    // the microphone never opened, it opened and hears nothing, or it hears
    // perfectly and the effects are not wired to it. A bar that moves when the
    // child speaks settles which one is happening in a second.
    //
    // **It used to run from the moment the mode opened**, on the reasoning
    // that a bar which comes and goes is read as a bar that is broken. Asked
    // to change twice — «هذا المؤشر يظهر فقط عندما يتحدث اللاعب» — and the
    // reason given is better than the old one: through the camera, before
    // anything has been placed, it is a bar floating over the room with
    // nothing to say, and while the genie is introducing itself it tells the
    // child to speak during the one stretch where speaking is not wanted.
    // So it now answers «هل يسمعني؟» at the only moment the child is asking.
    const meter = el('div', { className: 'meter' }, [
      el('span', { className: 'meter__icon', text: '🎤' }),
      el('span', { className: 'meter__track' }, [el('span', { className: 'meter__fill' })]),
    ]);
    const fill = meter.querySelector('.meter__fill') as HTMLElement;
    /** Whether the device gave up a microphone at all, as opposed to lending it. */
    let roomOpen = false;
    /** Whether the game is listening for the child right now. */
    let childIsSpeaking = false;
    /**
     * Both facts have to hold, and three handlers can change either of them,
     * so the decision is made here rather than three times. The bar is also
     * emptied on the way out: a meter that reappears still holding the last
     * shout reports a room nobody is in.
     */
    const showMeter = (): void => {
      const show = roomOpen && childIsSpeaking;
      meter.classList.toggle('meter--visible', show);
      if (!show) {
        fill.style.width = '0%';
        meter.classList.remove('meter--blowing');
      }
    };
    this.resources.add(
      context.bus.on('voice:listening-changed', ({ listening, reopens }) => {
        // What the chip *says*, not whether it is there. A sleeping chip is
        // kept rather than hidden while the turn stands: one that vanishes
        // takes the way back with it, and nothing tells the child that tapping
        // where it used to be would help.
        mic.classList.toggle('mic--asleep', !listening);
        childIsSpeaking = listening;
        showMeter();
        // **The sleeping state says how to wake it.** It said the same thing
        // awake or asleep, on the reasoning that telling a child to press
        // something is an instruction about the game's plumbing rather than
        // about letters — true while a standing question was worth ten silent
        // rounds and this state was rare. The budget is five now, so it is not
        // rare, and a chip that invites speech into a microphone nothing is
        // holding is worse than an instruction: it is a lie. Research on voice
        // interfaces for children lands in the same place — one clearly
        // visible listening state that the child re-arms, rather than a
        // microphone that is always nearly open.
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
          ? 'قل الحرف بصوتك'
          : reopens
            ? 'لحظة…'
            : 'اضغط وتكلّم';
        if (listening) mic.classList.remove('mic--heard');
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
        // Nothing is said about a device that cannot hear. The four buttons
        // were always the way to answer; speaking is a second way, and a
        // notice about a missing one is a problem invented for the child.
        canHear = available;
        paintChip();
      }),
    );
    // **What the engine actually heard, written down and left on the screen.**
    //
    // The chip above says what the game is doing; this says what it received,
    // and it stays put instead of being overwritten by the next prompt. Those
    // are different questions, and only this one can be acted on: a word that
    // appears here and changes nothing is the matcher's fault, a word that
    // appears wrong is the engine's, and nothing appearing at all is the
    // microphone's. Three faults, three fixes, and no way to tell them apart
    // from a chip that reverts.
    //
    // In the game rather than the dev panel because the panel is not on the
    // phone in a child's hands, and that is where the faults are.
    const heard = el('p', { className: 'heard' }, [
      el('span', { className: 'heard__label', text: 'سمعتُ' }),
      el('span', { className: 'heard__text' }),
    ]);
    const heardText = heard.querySelector('.heard__text') as HTMLElement;
    const showHeard = (said: string, settled: boolean): void => {
      heard.classList.add('heard--visible');
      heard.classList.toggle('heard--live', !settled);
      heardText.textContent = said;
    };

    this.resources.add(
      context.bus.on('voice:partial', ({ transcript, isFinal }) => {
        const said = transcript.trim();
        // Word by word as it arrives. A child who sees their own word appear
        // knows the game is listening even in the second before it answers.
        if (!said) return;
        showHeard(said, isFinal);
        micText.textContent = said;
        mic.classList.add('mic--heard');
      }),
    );
    this.resources.add(
      context.bus.on('voice:not-understood', ({ said }) => {
        // Never «خطأ». It heard something and could not read it, which is the
        // game's shortcoming rather than the child's.
        micText.textContent = 'لم أسمعك جيداً… قلها مرة أخرى';
        // And the words it could not read stay visible, marked. This is the
        // line that says whether the engine heard «جيم» and the game refused
        // it, which nothing else in the game would have shown.
        if (said?.trim()) showHeard(said.trim(), true);
        heard.classList.add('heard--refused');
      }),
    );
    this.resources.add(
      context.bus.on('quiz:choices', () => {
        // Cleared when a new question arrives, so what is on the screen always
        // belongs to the question being asked.
        heard.classList.remove('heard--refused');
      }),
    );

    this.resources.add(
      context.bus.on('voice:room-open', ({ open, reason }) => {
        roomOpen = open;
        // Shown here and not only on the next phase change: the microphone is
        // granted a moment after the mode opens, and waiting for a phase would
        // leave the bar missing through the whole greeting — which is when a
        // parent is watching to see whether anything is listening at all.
        showMeter();
        // Said once and plainly, rather than left as a silent absence: a
        // parent who knows the microphone was refused can grant it, and one
        // who does not concludes the game is broken.
        //
        // In the microphone's own chip, never in the guide's line. Writing it
        // there overwrote whatever the genie had just said — and since the
        // answer arrives a moment after the mode opens, what it overwrote was
        // usually the question.
        if (!open) {
          // Three refusals, three different things to do about them. Told
          // apart, because "the microphone does not work" sends a parent
          // looking at their phone's settings when the answer is the address
          // bar.
          micText.textContent =
            reason === 'insecure'
              ? 'افتح اللعبة عبر https ليعمل الميكروفون'
              : reason === 'unsupported'
                ? 'هذا المتصفح بلا ميكروفون — استعمل الأزرار'
                : 'لم يُسمح بالميكروفون — استعمل الأزرار';
          mic.classList.add('mic--visible', 'mic--heard');
        }
      }),
    );
    this.resources.add(
      context.bus.on('audio:room', ({ level, blow }) => {
        fill.style.width = `${Math.round(Math.max(level, blow) * 100)}%`;
        meter.classList.toggle('meter--blowing', blow > 0.35);
      }),
    );

    // **The letters they have named, and nothing else.**
    //
    // The mode keeps no score on purpose, and this is not one. It only ever
    // grows: a wrong answer leaves it exactly as it was, so there is nothing
    // here that can be lost by pressing. A number that falls teaches a
    // five-year-old that pressing is dangerous, which is the opposite of what
    // a guessing game is for.
    //
    // What it adds is the thing a session of four questions could not show:
    // that the child has been somewhere. A letter appearing in this row is the
    // only trace in the game that the last question ever happened.
    const learned = el('p', { className: 'learned' }, [
      el('span', { className: 'learned__label', text: 'حروف عرفتها' }),
    ]);
    /** What was answered last, so the right letter can be lit when it lands. */
    let lastAnswer = '';
    const met = new Set<string>();
    this.resources.add(
      context.bus.on('quiz:answered', ({ letter }) => {
        lastAnswer = letter;
      }),
    );

    const choices = el('nav', {
      className: 'choices',
      attrs: { 'aria-label': 'ما هذا الحرف؟' },
    });
    this.resources.add(
      context.bus.on('quiz:choices', ({ letters }) => {
        // Emptied rather than disabled while the genie celebrates: a greyed
        // button still invites the press it is about to refuse.
        choices.replaceChildren(...letters.map((letter) => this.button(context, letter)));
      }),
    );

    // **The one line that says the toys are toys.**
    //
    // Five buttons appeared the instant a letter was earned and nothing ever
    // said what they were for, so the most physical part of the game went
    // unfound: a child who has just been asked four questions reads a new row
    // of buttons as a fifth question. It names the gestures rather than the
    // buttons — clapping and blowing are things a child already knows how to
    // do, and the point is that doing them here *works*.
    //
    // Written, not spoken: no recording exists for it, and the device's own
    // Arabic synthesis is off throughout this project. It appears with the
    // buttons and leaves with them.
    const play = el('p', {
      className: 'hud__caption effects__hint',
      text: 'الحرف لك! صفّق مرّة · صفّر · انفخ · اصرخ',
    });

    // Shown only once there is a shape to play with: during the question the
    // stone is not there yet, and letting a child inflate the *question* would
    // hand them a way to make a half-legible letter unmissable — and the
    // half-legibility is the question.
    const effects = createEffectsBar(context, this.resources);

    // The way on. The quiz no longer moves by itself, because the seconds after
    // an answer are the only ones where the shout and the clap have anything to
    // act on — a timer there takes the toys away just as the child finds them.
    const next = el('button', {
      className: 'choice choice--next',
      attrs: { type: 'button', 'aria-label': 'الحرف التالي' },
    }, [
      el('span', { className: 'choice__glyph', text: '👈' }),
      el('span', { className: 'choice__name', text: 'التالي' }),
    ]);
    const onNext = (): void => context.bus.emit('quiz:next-requested', {});
    next.addEventListener('click', onNext);
    this.resources.addFn(() => next.removeEventListener('click', onNext));

    this.resources.add(
      context.bus.on('guide:phase', ({ phase }) => {
        const playable = phase === 'correct' || phase === 'word' || phase === 'ready';
        // **The chip asks for an answer, so it lives exactly as long as the
        // question does.** `waiting` is the only phase in which the child is
        // the one who should be talking: `idle` is the greeting, and the three
        // above are the celebration of a letter already named — where it was
        // asking a child to name what they had just named, beside a row of
        // buttons about something else entirely.
        childsTurn = phase === 'waiting';
        paintChip();
        effects.classList.toggle('effects--visible', playable);
        // With the buttons, never without them: a caption for controls that
        // are not on screen is an instruction to press nothing.
        play.classList.toggle('effects__hint--visible', playable);
        // **The meter does not follow the phase either way.** It followed the
        // effects once, then followed nothing but the microphone; it now
        // follows the listening, which no phase reports. The call is kept
        // because a phase change can arrive between the microphone opening and
        // the first listen, and the bar should be right after every one of
        // them, not only after two of the three.
        showMeter();
        // Held back during the celebration itself, so the first thing offered
        // after an answer is the reward rather than a way past it.
        next.classList.toggle('choice--visible', phase === 'word' || phase === 'ready');
        // Only ever added to, and only on a letter actually named. The phase
        // is the signal rather than the press, because the quiz alone decides
        // whether a press was right — and the same phase arrives whether the
        // child pressed the letter or said it.
        if (phase === 'correct' && lastAnswer && !met.has(lastAnswer)) {
          met.add(lastAnswer);
          learned.appendChild(el('span', { className: 'learned__letter', text: lastAnswer }));
          learned.classList.add('learned--visible');
        }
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
      learned,
      coach.element,
      el('footer', { className: 'hud__footer' }, [
        heard,
        // Directly under the transcript, deliberately: the two answer the same
        // question from either side. The bar says the room is being heard, and
        // the line says what was made of it — so a bar that moves above an
        // empty line is an engine fault, and a still bar is a microphone fault.
        meter,
        thinking,
        mic,
        play,
        effects,
        next,
        choices,
      ]),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }

  private button(context: GameContext, letter: string): HTMLElement {
    const button = el('button', {
      className: 'choice choice--letter',
      attrs: { type: 'button', 'aria-label': letter },
    }, [el('span', { className: 'choice__glyph', text: letter })]);
    const onClick = (): void => context.bus.emit('quiz:answered', { letter });
    button.addEventListener('click', onClick);
    this.resources.addFn(() => button.removeEventListener('click', onClick));
    return button;
  }
}
