import { describe, expect, it } from 'vitest';
import { voiceTroubleLine } from '@/ui/voiceTrouble';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { EnglishScreen } from './EnglishScreen';

/**
 * The quiz HUD's **heard line**: what the engine received, written down.
 *
 * It is tested because it is the only thing in the game that distinguishes
 * three faults that look identical from outside — nothing heard, the wrong
 * word heard, the right word heard and refused — and because it was asked for
 * after a regression that nothing on the screen would have revealed. A
 * diagnostic that can break quietly is not one.
 *
 * The screen touches nothing but `context.bus`, so this needs no renderer.
 */
function mount(): { root: HTMLElement; bus: EventBus<GameEvents>; screen: EnglishScreen } {
  const bus = new EventBus<GameEvents>();
  const screen = new EnglishScreen();
  const root = screen.mount({ bus } as unknown as GameContext);
  return { root, bus, screen };
}

const heardText = (root: HTMLElement): string => root.querySelector('.heard__text')?.textContent ?? '';
const heardLine = (root: HTMLElement): HTMLElement => root.querySelector('.heard') as HTMLElement;

describe('the quiz HUD marks a wait on the server', () => {
  it('shows it while the answer is in flight, and clears it after', () => {
    // The quiz reaches the model only when its own matcher failed, which is
    // precisely the moment the child has said something and seen nothing
    // happen. The phase is `waiting` throughout and cannot mark it.
    const { root, bus } = mount();
    const mark = (): HTMLElement => root.querySelector('.thinking') as HTMLElement;

    expect(mark().classList.contains('thinking--visible')).toBe(false);

    bus.emit('guide:thinking', { thinking: true });
    expect(mark().classList.contains('thinking--visible')).toBe(true);

    bus.emit('guide:thinking', { thinking: false });
    expect(mark().classList.contains('thinking--visible')).toBe(false);
  });
});

describe('the quiz HUD says what it heard', () => {
  it('says nothing before anything has been said', () => {
    const { root } = mount();
    expect(heardLine(root).classList.contains('heard--visible')).toBe(false);
  });

  it('writes the words down as they arrive, and marks them unsettled', () => {
    const { root, bus } = mount();

    bus.emit('voice:partial', { transcript: 'جي', isFinal: false });
    expect(heardText(root)).toBe('جي');
    // Half a word, shown as half a word. A child watching their own speech
    // appear can see the game is listening before it answers.
    expect(heardLine(root).classList.contains('heard--live')).toBe(true);

    bus.emit('voice:partial', { transcript: 'جيم', isFinal: true });
    expect(heardText(root)).toBe('جيم');
    expect(heardLine(root).classList.contains('heard--live')).toBe(false);
  });

  it('keeps the words it could not read, rather than replacing them with an apology', () => {
    const { root, bus } = mount();
    bus.emit('voice:not-understood', { said: 'بدي مي' });

    // This is the whole point of the line. «لم أسمعك جيداً» says a failure
    // happened; «سمعتُ بدي مي» says which failure, and that one can be fixed.
    expect(heardText(root)).toBe('بدي مي');
    expect(heardLine(root).classList.contains('heard--refused')).toBe(true);
    // The genie says «لا، ليس هذا الحرف»; the screen must not say otherwise.
    expect(root.textContent).not.toContain('لم أسمعك');
  });

  it('clears the refusal when the next question is asked', () => {
    const { root, bus } = mount();
    bus.emit('voice:not-understood', { said: 'بدي مي' });
    bus.emit('quiz:choices', { letters: ['ج', 'س', 'ق', 'ب'] });

    // What is on the screen belongs to the question being asked. A refusal
    // left over from the previous letter reads as a refusal of this one.
    expect(heardLine(root).classList.contains('heard--refused')).toBe(false);
  });

  it('survives a failure that carries no words', () => {
    const { root, bus } = mount();
    bus.emit('voice:partial', { transcript: 'جيم', isFinal: true });
    bus.emit('voice:not-understood', {});
    // Nothing to show is not nothing to do: the last words stay, which is
    // still more than the old chip left behind.
    expect(heardText(root)).toBe('جيم');
  });
});

/**
 * The row of letters already named.
 *
 * Tested for one property above all: **it cannot go down.** The mode keeps no
 * score on purpose, and the moment this row could shrink it would become one.
 */
const metLetters = (root: HTMLElement): string[] =>
  [...root.querySelectorAll('.learned__letter')].map((node) => node.textContent ?? '');

describe('the row of letters already named', () => {
  it('is absent until the first letter is named', () => {
    const { root } = mount();
    expect(metLetters(root)).toEqual([]);
    expect(root.querySelector('.learned')?.classList.contains('learned--visible')).toBe(false);
  });

  it('lights the letter that was named', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'ج' });
    bus.emit('guide:phase', { phase: 'correct' });

    expect(metLetters(root)).toEqual(['ج']);
    expect(root.querySelector('.learned')?.classList.contains('learned--visible')).toBe(true);
  });

  it('leaves a wrong answer out, and leaves the row untouched', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'ج' });
    bus.emit('guide:phase', { phase: 'correct' });
    // A wrong press keeps the question standing: the quiz goes back to
    // `waiting`, never to `correct`. Nothing about the row may change.
    bus.emit('quiz:answered', { letter: 'س' });
    bus.emit('guide:phase', { phase: 'waiting' });

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('counts the letter the child got right, not the one they tried first', () => {
    const { root, bus } = mount();

    bus.emit('quiz:answered', { letter: 'س' }); // wrong
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('quiz:answered', { letter: 'ج' }); // then right
    bus.emit('guide:phase', { phase: 'correct' });

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('writes a letter once however often it is asked', () => {
    const { root, bus } = mount();

    for (let i = 0; i < 3; i++) {
      bus.emit('quiz:answered', { letter: 'ج' });
      bus.emit('guide:phase', { phase: 'correct' });
    }

    expect(metLetters(root)).toEqual(['ج']);
  });

  it('keeps every letter named, in the order they were met', () => {
    const { root, bus } = mount();

    for (const letter of ['ج', 'س', 'ق']) {
      bus.emit('quiz:answered', { letter });
      bus.emit('guide:phase', { phase: 'correct' });
      // The phases a celebration actually runs through afterwards. None of
      // them may take a letter back off the row.
      bus.emit('guide:phase', { phase: 'word' });
      bus.emit('guide:phase', { phase: 'ready' });
      bus.emit('guide:phase', { phase: 'asking' });
    }

    expect(metLetters(root)).toEqual(['ج', 'س', 'ق']);
  });
});

/**
 * What the footer says once the letter has been named.
 *
 * Two faults, one cause: the HUD knew the question was over and did not act on
 * it. The chip went on asking for an answer that had already been given, and
 * the five effect buttons arrived with nothing to say they were anything but a
 * fifth question.
 */
describe('the press-to-talk chip on a screen that opens late', () => {
  const mic = (root: HTMLElement): HTMLElement => root.querySelector('.mic') as HTMLElement;

  /**
   * The real order of events, which is the whole of the bug.
   *
   * `App` opens the mode and only then emits `state:changed`, which is what
   * mounts this screen — so everything the game said about hearing while it was
   * opening was said to nobody. On the server's ears that was survivable: the
   * first question opens them by itself and emits a second «listening» that the
   * mounted screen does hear. On the browser's ears nothing opens them but this
   * chip, so no second announcement was ever coming: the chip never appeared,
   * and with it went the only way to tell the game to listen.
   *
   * «عندما يكون التعرف الصوتي محلي في احزر الحرف بالعربي والانجليزي ما بتيجي
   * اضغط لتتحدث. وفي فقرة الكلب لا يطلبها ايضا.»
   */
  function openModeThenMount(reopens: boolean): { root: HTMLElement; bus: EventBus<GameEvents> } {
    const bus = new EventBus<GameEvents>();
    bus.remember('voice:listening-changed', 'voice:availability');
    // The mode opens: the game can hear, is not listening yet, and the first
    // letter has already been asked — all three before the screen exists.
    bus.remember('guide:phase');
    bus.emit('voice:availability', { available: true });
    bus.emit('voice:listening-changed', { listening: false, reopens });
    bus.emit('guide:phase', { phase: 'waiting' });
    // …and only now does the screen exist.
    const screen = new EnglishScreen();
    const root = screen.mount({ bus } as unknown as GameContext);
    return { root, bus };
  }

  it('is on screen, and says to press it, on the browser ears', () => {
    const { root, bus } = openModeThenMount(false);

    expect(mic(root).classList.contains('mic--visible'), 'the chip never appeared').toBe(true);
    expect(mic(root).classList.contains('mic--asleep')).toBe(true);
    expect(mic(root).querySelector('.mic__text')?.textContent).toBe('اضغط وتكلّم');
    // And moves, so it is noticed; it stops once the ears are open.
    expect(mic(root).classList.contains('mic--press')).toBe(true);
    bus.emit('voice:listening-changed', { listening: true, reopens: false });
    expect(mic(root).classList.contains('mic--press')).toBe(false);
  });

  it('does not tell a child to press what needs no pressing', () => {
    // The server's ears: nothing closed and nothing needs a tap, so the honest
    // word is «wait» rather than an instruction about the game's plumbing.
    const { root } = openModeThenMount(true);

    expect(mic(root).classList.contains('mic--visible')).toBe(true);
    expect(mic(root).querySelector('.mic__text')?.textContent).toBe('لحظة…');
  });

  it('stays hidden where the device cannot hear at all', () => {
    // A notice about a missing microphone is a problem invented for the child:
    // the four buttons were always a way to answer.
    const bus = new EventBus<GameEvents>();
    bus.remember('voice:listening-changed', 'voice:availability', 'guide:phase');
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: false, reopens: false });
    bus.emit('voice:availability', { available: false });
    const screen = new EnglishScreen();
    const root = screen.mount({ bus } as unknown as GameContext);

    expect(mic(root).classList.contains('mic--visible')).toBe(false);
  });
});

describe('the footer after a correct answer', () => {
  const mic = (root: HTMLElement): HTMLElement => root.querySelector('.mic') as HTMLElement;
  const hint = (root: HTMLElement): HTMLElement =>
    root.querySelector('.effects__hint') as HTMLElement;

  it('stops asking for the letter once the letter has been said', () => {
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });
    expect(mic(root).classList.contains('mic--visible')).toBe(true);

    bus.emit('guide:phase', { phase: 'correct' });

    // It asks for an answer. There is no longer a question.
    expect(mic(root).classList.contains('mic--visible')).toBe(false);
  });

  it('asks again with the next letter, with nothing said about listening', () => {
    // **The reported fault, in the sequence the session really emits.** This
    // asserted the same thing through a `asking` phase that `LetterQuizSession`
    // never sets, followed by a second «listening» — and that second event is
    // precisely what does not arrive on the browser's recogniser, where nothing
    // opens the ears but the chip itself. So the chip was gone for the rest of
    // the lesson: «وانتقل للي بعده لا ياتيني اضغط للتكلم».
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });
    bus.emit('guide:phase', { phase: 'correct' });
    bus.emit('guide:phase', { phase: 'word' });
    expect(mic(root).classList.contains('mic--visible')).toBe(false);

    // `next()` asks the following letter, and says nothing about microphones.
    bus.emit('guide:phase', { phase: 'waiting' });

    expect(mic(root).classList.contains('mic--visible'), 'the second letter could not be answered aloud').toBe(true);
  });

  it('keeps quiet while the genie introduces himself', () => {
    // «اريدها ان تظهر فقط عندما يجب على الطفل ان يتحدث وليس مثلا وقت تعريف
    // المساعد بنفسه». The greeting is not a question — the quiz sits in `idle`
    // through all of it — so a chip there invites a child to interrupt him.
    const { root, bus } = mount();

    bus.emit('voice:availability', { available: true });
    bus.emit('voice:listening-changed', { listening: false, reopens: false });

    expect(mic(root).classList.contains('mic--visible')).toBe(false);

    bus.emit('guide:phase', { phase: 'waiting' });

    expect(mic(root).classList.contains('mic--visible')).toBe(true);
  });

  it('names the gestures when the toys appear, and not before', () => {
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'waiting' });
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(false);

    bus.emit('guide:phase', { phase: 'correct' });
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(true);
    // The gestures, not the buttons: these are things a child already knows how
    // to do, and the lesson is that doing them here works.
    for (const gesture of ['صفّق', 'صفّر', 'انفخ']) {
      expect(hint(root).textContent).toContain(gesture);
    }
  });

  it('takes the line away with the buttons it describes', () => {
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'correct' });
    bus.emit('guide:phase', { phase: 'asking' });

    // A caption for controls that are not on screen is an instruction to press
    // nothing.
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(false);
    expect(
      root.querySelector('.effects')?.classList.contains('effects--visible'),
    ).toBe(false);
  });
});

/**
 * What the HUD says when asking out loud cannot work at all.
 *
 * `voice:error` had one subscriber in the whole project — the developer panel
 * — so a recogniser that could not run failed in silence while the chip went
 * on inviting the child to speak. From outside the mode that is identical to a
 * child who is not speaking loudly enough, and it cost four rounds of a
 * reported fault.
 */
describe('the quiz HUD names a failure asking cannot fix', () => {
  const micText = (root: HTMLElement): string =>
    root.querySelector('.mic__text')?.textContent ?? '';
  const mic = (root: HTMLElement): HTMLElement => root.querySelector('.mic') as HTMLElement;

  it('says how to wake it once the ears have closed', () => {
    const { root, bus } = mount();
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });
    expect(micText(root)).toContain('بصوتك');

    bus.emit('voice:listening-changed', { listening: false });

    // Five silent rounds is not a rare state, and a chip inviting speech into
    // a closed microphone is a lie rather than an instruction.
    expect(micText(root)).toContain('اضغط');
    expect(mic(root).classList.contains('mic--visible')).toBe(true);
  });

  it('says so when there is no route to the recogniser', () => {
    const { root, bus } = mount();

    bus.emit('voice:error', { code: 'network', message: 'network' });

    // The wording belongs to `voiceTroubleLine` and is tested there — it said
    // the internet was down until somebody read that on a working connection.
    // What this screen owes is that the line is shown at all.
    expect(micText(root)).toBe(voiceTroubleLine('network'));
    expect(mic(root).classList.contains('mic--broken')).toBe(true);
    // Shown even if nothing has reported a listening session yet: the failure
    // can land before the first one ever opens.
    expect(mic(root).classList.contains('mic--visible')).toBe(true);
  });

  it('leaves the invitation alone for a quiet room', () => {
    const { root, bus } = mount();
    bus.emit('voice:listening-changed', { listening: true });

    bus.emit('voice:error', { code: 'no-speech', message: 'no-speech' });

    expect(mic(root).classList.contains('mic--broken')).toBe(false);
    expect(micText(root)).not.toContain('تعذّر');
  });
});


describe('the room meter, under the transcript', () => {
  it('waits for the child to be the one speaking', () => {
    // It ran from the moment the mode opened once, so that it could answer
    // «هل يسمعني؟» at any time. Through the camera that puts a bar over a room
    // where nothing has been placed yet, and during the genie's introduction it
    // invites speech into the one stretch where speech is not wanted. Asked
    // for: «هذا المؤشر يظهر فقط عندما يتحدث اللاعب».
    const { root, bus } = mount();
    const meter = root.querySelector('.meter') as HTMLElement;

    expect(meter.classList.contains('meter--visible')).toBe(false);

    // A microphone alone is not a reason to show it.
    bus.emit('voice:room-open', { open: true });
    expect(meter.classList.contains('meter--visible')).toBe(false);

    // Nor is the question, until something is actually listening.
    bus.emit('guide:phase', { phase: 'waiting' });
    expect(meter.classList.contains('meter--visible')).toBe(false);

    bus.emit('voice:listening-changed', { listening: true });
    expect(meter.classList.contains('meter--visible')).toBe(true);
  });

  it('goes again when the listening stops', () => {
    // The chip stays and says how to wake it; the bar has nothing to report,
    // so it leaves rather than stand still and look broken.
    const { root, bus } = mount();
    const meter = root.querySelector('.meter') as HTMLElement;

    bus.emit('voice:room-open', { open: true });
    bus.emit('voice:listening-changed', { listening: true });
    bus.emit('voice:listening-changed', { listening: false });

    expect(meter.classList.contains('meter--visible')).toBe(false);
  });

  it('does not come back still holding the last shout', () => {
    // A bar that reappears half full reports a room nobody is in — and the
    // child who sees it concludes the game hears things that were never said.
    const { root, bus } = mount();
    const meter = root.querySelector('.meter') as HTMLElement;
    const fill = root.querySelector('.meter__fill') as HTMLElement;

    bus.emit('voice:room-open', { open: true });
    bus.emit('voice:listening-changed', { listening: true });
    bus.emit('audio:room', { level: 0.8, blow: 0.9 } as never);
    expect(fill.style.width).toBe('90%');

    bus.emit('voice:listening-changed', { listening: false });
    expect(fill.style.width).toBe('0%');
    expect(meter.classList.contains('meter--blowing')).toBe(false);
  });

  it('is absent whenever there is no microphone, whatever is listening', () => {
    // The chip beside it says which refusal it was.
    const { root, bus } = mount();
    const meter = root.querySelector('.meter') as HTMLElement;

    bus.emit('voice:room-open', { open: true });
    bus.emit('voice:listening-changed', { listening: true });
    bus.emit('voice:room-open', { open: false, reason: 'denied' });

    expect(meter.classList.contains('meter--visible')).toBe(false);
  });

  it('sits directly under what was heard', () => {
    // The two answer the same question from either side: the bar says the room
    // is being heard, the line says what was made of it. A bar that moves above
    // an empty line is an engine fault; a still bar is a microphone fault.
    const { root } = mount();
    const footer = root.querySelector('.hud__footer') as HTMLElement;
    const order = [...footer.children].map((child) => child.className.split(' ')[0]);

    expect(order.indexOf('meter')).toBe(order.indexOf('heard') + 1);
  });
});
