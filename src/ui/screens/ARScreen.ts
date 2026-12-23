import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { COMMAND_BUTTONS, createClipButton, createCommandButton } from '../clipControls';
import { orderClipButtons } from '@/animals/polishedMoves';
import { el, type Screen } from '../Screen';
import { createBoardMonitor } from '../boardMonitor';
import { createRoomControls } from '../roomControls';
import { createArCoach } from '../arCoach';
import { createNoiseLegend } from '../noiseLegend';

/**
 * The HUD the child sees through the camera.
 *
 * It is the DOM overlay the XR session composites over the camera feed, so it
 * must stay mostly transparent — every opaque pixel is a piece of the room the
 * child cannot see. It reads facts (`ar:tracking-changed`, `assets:*`,
 * `perf:sample`) and emits intents; it never asks anything about the session.
 *
 * Mounted for `Scanning` and deliberately left mounted for `Playing` and
 * `Paused`: remounting on every tracking blip would throw the controls away and
 * flash the screen.
 */
export class ARScreen implements Screen {
  readonly id = 'ar';
  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const back = el('button', {
      className: 'hud__back',
      text: '‹ خروج',
      attrs: { type: 'button', 'aria-label': 'إنهاء الواقع المعزّز' },
    });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    // One instruction while the scene is being put down, and then never again.
    //
    // It used to come back on every lost pose, including long after the dog
    // was on the floor and the lesson under way — a phone tilted up for a
    // second put «move the phone towards the floor» back over a question the
    // child was answering. See `ui/arCoach.ts`: once the lesson starts, nothing
    // about setting it up belongs on the screen. A blip now costs a drifting
    // dog, which the child can see, rather than a contradictory order.
    //
    // Driven by tracking rather than by a hit test because this screen's state
    // machine is: App flips between Scanning and Playing on the same fact.
    const coach = createArCoach(context, 'floor', 'tracking');
    this.resources.add(coach);

    // What the guide is saying, shown as well as spoken — most devices have no
    // Arabic voice, and the line must never be audio-only.
    const guideLine = el('p', { className: 'guide-line' });
    // What the dog heard, in its own words. Without it a child who says
    // «اجلس» and sees nothing cannot tell whether the dog refused, the
    // microphone missed it, or this animal simply has no sitting-down in it.
    this.resources.add(
      context.bus.on('command:heard', ({ feedback }) => {
        if (!feedback) return;
        guideLine.textContent = feedback;
        guideLine.classList.add('guide-line--visible');
      }),
    );
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        guideLine.textContent = text;
        guideLine.classList.add('guide-line--visible');
      }),
    );
    this.resources.add(
      context.bus.on('guide:intro-finished', () => {
        guideLine.classList.remove('guide-line--visible');
      }),
    );

    // Whether the dog is listening, and the way back when it is not.
    //
    // A button here where the quiz's chip is only a readout, because the two
    // microphones close for different reasons. The quiz's closes because the
    // guide is about to speak and will reopen it in a second; the dog's closes
    // because nobody has said anything for a long time, and nothing else in
    // the mode can tell it that the child is still there.
    const mic = el(
      'button',
      {
        className: 'mic mic--button',
        attrs: { type: 'button', 'aria-label': 'تحدّث إلى الكلب' },
      },
      [
        el('span', { className: 'mic__dot' }),
        el('span', { className: 'mic__text', text: 'اضغط ليسمعك الكلب 👆' }),
      ],
    );
    const micText = mic.querySelector('.mic__text') as HTMLElement;
    const askAgain = (): void => context.bus.emit('ui:listen-again', {});
    mic.addEventListener('click', askAgain);
    this.resources.addFn(() => mic.removeEventListener('click', askAgain));
    const showListening = (listening: boolean, reopens = false): void => {
      // Shown at the first word about listening, in either direction, and not
      // hidden again. Visibility cannot hang on `voice:availability` alone:
      // that is emitted while the session is opening, which can be before this
      // screen exists to hear it.
      mic.classList.add('mic--visible');
      mic.classList.toggle('mic--asleep', !listening);
      mic.classList.remove('mic--heard');
      // **Three states, not two.** A tap is a real instruction only where it is
      // the only way back — the browser's recogniser, which sleeps on purpose
      // to save a tone it cannot mute. On the server's ears nothing closed and
      // nothing needs pressing: the dog is simply being talked to right now,
      // and «wait» is the honest word for that.
      // **«كلّمه» is wrong until there is a him.** The ears open after every
      // line the genie says, the greeting included — and during the greeting
      // the dog is still inside the dust and the thing being asked for is the
      // name of a letter. A child read «كلّمه… أنا أسمعك» and was being told to
      // talk to something that was not on the table yet. Reported as «تظهر
      // كلمة كلّمه أنا أسمعك في فقرة الترحيب وليس وقتها».
      micText.textContent = listening
        ? introRunning
          ? 'أجب بصوتك… أنا أسمعك 🎤'
          : 'كلّمه… أنا أسمعك 🎤'
        : reopens
          ? 'لحظة…'
          : introRunning
            ? 'اضغط لتجيب 👆'
            : 'اضغط ليسمعك الكلب 👆';
    };

    /** True from the genie's first word until he hands the dog over. */
    let introRunning = false;
    this.resources.add(
      context.bus.on('guide:intro-started', () => {
        introRunning = true;
        showListening(listeningNow, reopensNow);
      }),
    );
    this.resources.add(
      context.bus.on('guide:intro-finished', () => {
        introRunning = false;
        showListening(listeningNow, reopensNow);
      }),
    );

    // Remembered, because the chip has to be repainted when the phase changes
    // and not only when the ears do — the two move independently.
    let listeningNow = false;
    let reopensNow = false;
    this.resources.add(
      context.bus.on('voice:availability', ({ available }) => {
        // Nothing at all is said about a device that cannot hear: the movement
        // buttons were always the way to play with the dog, and speaking is a
        // second way. A chip explaining a missing one is a problem invented
        // for the child.
        if (!available) mic.classList.remove('mic--visible');
      }),
    );
    this.resources.add(
      context.bus.on('voice:listening-changed', ({ listening, reopens }) => {
        listeningNow = listening;
        reopensNow = reopens ?? false;
        showListening(listening, reopens ?? false);
      }),
    );
    this.resources.add(
      context.bus.on('voice:partial', ({ transcript }) => {
        const said = transcript.trim();
        // Their own words, as they arrive. Without it, a child who says
        // «اجلس» to a dog that cannot sit sees exactly what a child whose
        // words were never heard sees, and the two need different help.
        if (!said) return;
        micText.textContent = said;
        mic.classList.add('mic--heard');
      }),
    );

    const status = el('p', { className: 'hud__caption', text: 'جاري تحميل الكلب…' });
    const clipBar = el('nav', { className: 'hud__clips' });

    this.resources.add(
      context.bus.on('assets:progress', ({ ratio }) => {
        status.textContent =
          ratio >= 0 ? `جاري تحميل الكلب… ${Math.round(ratio * 100)}%` : 'جاري تحميل الكلب…';
      }),
    );
    this.resources.add(
      context.bus.on('assets:ready', ({ actions }) => {
        status.textContent = 'جرّب الحركات:';
        // **The four the dog does well, first.** The bar used to be whatever
        // order the clips happened to load in, followed by the generated ones,
        // so the two tricks it does best could sit at the far end past «مشي»
        // and «ركض» — and the genie never named them either. The rest are kept
        // and offered after, marked as the extras they are.
        const { polished, extras } = orderClipButtons(actions);
        clipBar.replaceChildren(
          ...polished.map((clip) =>
            createClipButton(context, clip, (fn) => this.resources.addFn(fn)),
          ),
          ...extras.map((clip) =>
            createClipButton(context, clip, (fn) => this.resources.addFn(fn), 'extra'),
          ),
          // And the moves the model has no animation for, which are the three
          // a child asks to see twice. Extras by the same measure: generated
          // motion is the part that reads as a mesh being moved.
          ...COMMAND_BUTTONS.map((entry) =>
            createCommandButton(context, entry, (fn) => this.resources.addFn(fn), 'extra'),
          ),
        );
      }),
    );
    this.resources.add(
      context.bus.on('assets:failed', () => {
        status.textContent = 'تعذّر تحميل النموذج — يظهر شكل مؤقّت.';
      }),
    );

    // **The letter the genie is asking about, as tiles.**
    //
    // Speaking it is the answer the mode is about, and this is the answer that
    // always works. The animal is on the far side of this question, so a
    // refused microphone, a noisy room or an accent the engine will not take
    // must not be able to leave a child standing in front of it — and this is
    // the mode where exactly that has gone wrong the most.
    const guesses = el('nav', {
      className: 'choices',
      attrs: { 'aria-label': 'ما هذا الحرف؟' },
    });
    this.resources.add(
      context.bus.on('guide:intro-asked', ({ choices }) => {
        // An empty row is the question being over, not an error — the same
        // signal the genie's offer uses in the studio.
        guesses.replaceChildren(
          ...choices.map((letter) => {
            const tile = el(
              'button',
              {
                className: 'choice',
                attrs: { type: 'button', 'aria-label': letter },
              },
              [el('span', { className: 'choice__glyph', text: letter })],
            );
            const onPick = (): void => context.bus.emit('ui:intro-answered', { letter });
            tile.addEventListener('click', onPick);
            this.resources.addFn(() => tile.removeEventListener('click', onPick));
            return tile;
          }),
        );
        // The clip buttons stand down while the question is up: the dog is not
        // there yet, so they are a row of controls for nothing.
        clipBar.classList.toggle('hud__clips--away', choices.length > 0);
      }),
    );

    // **The board, sending.** Only ever shown when a board is the source: the
    // event is not emitted at all for the phone, so the panel's absence is part
    // of what it demonstrates. See `boardMonitor.ts`.
    const board = createBoardMonitor();
    this.resources.add(
      context.bus.on('board:reading', ({ label, lines, count }) => {
        if (lines.length === 0) board.clear();
        else board.show(label, lines, count);
      }),
    );

    // Held, because it watches the room meter: a screen that dropped it
    // would leave a listener behind every time a mode is opened.
    const dials = createRoomControls(context);
    this.resources.addFn(() => dials.dispose());

    return el('section', { className: 'screen screen--overlay hud' }, [
      el('header', { className: 'hud__bar' }, [back, dials.element]),
      guideLine,
      board.element,
      coach.element,
      el('footer', { className: 'hud__footer' }, [
        mic,
        status,
        guesses,
        // Above the spoken commands, because the two are the same kind of
        // thing — ways to tell the dog something — and the noises are the half
        // nobody could find.
        createNoiseLegend(context, this.resources),
        clipBar,
      ]),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }
}
