import { describe, expect, it } from 'vitest';
import { voiceTroubleLine } from '@/ui/voiceTrouble';
import type { GameContext } from '@/app/GameContext';
import { EventBus } from '@/core/EventBus';
import type { GameEvents } from '@/core/events/GameEvents';
import { StudioScreen } from './StudioScreen';

/**
 * The genie's HUD: whether asking out loud is on offer, and why it is not.
 *
 * This mode is the one the fault was reported in, four times, and it had no
 * screen test at all — so every check was «the matcher handles that phrase»
 * and none was «the screen would have said so». The chip is the only surface
 * between a recogniser that cannot run and a parent holding the phone.
 *
 * The screen touches nothing but `context.bus`, so this needs no renderer.
 */
function mount(): { root: HTMLElement; bus: EventBus<GameEvents> } {
  const bus = new EventBus<GameEvents>();
  const root = new StudioScreen().mount({ bus } as unknown as GameContext);
  return { root, bus };
}

const mic = (root: HTMLElement): HTMLElement => root.querySelector('.mic') as HTMLElement;
const next = (root: HTMLElement): HTMLElement =>
  root.querySelector('.choice--next') as HTMLElement;
const micText = (root: HTMLElement): string => root.querySelector('.mic__text')?.textContent ?? '';
const heard = (root: HTMLElement): HTMLElement => root.querySelector('.heard') as HTMLElement;
const thinking = (root: HTMLElement): HTMLElement =>
  root.querySelector('.thinking') as HTMLElement;

describe('the studio HUD', () => {
  it('shows that the server is holding the answer, and stops when it arrives', () => {
    // The second between asking and anything moving. The genie is in `drawing`
    // for that second *and* for the animation after it, so the phase cannot
    // mark it — which is why there is a separate event to read.
    const { root, bus } = mount();

    expect(thinking(root).classList.contains('thinking--visible')).toBe(false);

    bus.emit('guide:thinking', { thinking: true });
    expect(thinking(root).classList.contains('thinking--visible')).toBe(true);

    bus.emit('guide:thinking', { thinking: false });
    expect(thinking(root).classList.contains('thinking--visible')).toBe(false);
  });

  it('says in words that it is thinking, not only in dots', () => {
    // The dots are `aria-hidden`, so without the word a screen reader is told
    // nothing at all, and a child who cannot read still has a parent who can.
    const { root } = mount();

    expect(thinking(root).textContent).toContain('يفكّر');
  });

  it('says «wait», not «press», when the ears open themselves again', () => {
    // The reported fault: «يجب أن أضغط على اضغط وتكلم… أريد التحدث بسلاسة».
    // A tap is a real instruction only where it is the only way back. On the
    // server's ears nothing closed and nothing needs pressing — the gap is the
    // genie talking, and the child is being told to wait, not to work.
    const { root, bus } = mount();

    bus.emit('voice:listening-changed', { listening: false, reopens: true });
    expect(micText(root)).not.toContain('اضغط');

    bus.emit('voice:listening-changed', { listening: true, reopens: true });
    expect(micText(root)).toContain('ارسم');
  });

  it('still asks for a tap when a tap is the only way back', () => {
    // The browser's own recogniser sleeps on purpose, because every session it
    // opens plays a tone the page cannot mute. There the chip is a control, and
    // hiding what it does would strand a child who is still thinking.
    const { root, bus } = mount();

    bus.emit('voice:listening-changed', { listening: false, reopens: false });

    expect(micText(root)).toContain('اضغط');
  });

  it('invites the child to ask, once it is their turn', () => {
    const { root, bus } = mount();
    expect(mic(root).classList.contains('mic--visible')).toBe(false);

    // **The turn is what puts it there, not the listening.** A chip that
    // appeared on any word about the microphone appeared through the genie's
    // own lines too, and — worse — a chip removed at the end of a turn only
    // came back if the recogniser happened to say something at the start of the
    // next one. On the browser's ears nothing says anything unless this chip is
    // pressed first.
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });

    expect(mic(root).classList.contains('mic--visible')).toBe(true);
    expect(mic(root).classList.contains('mic--asleep')).toBe(false);
    expect(micText(root)).toContain('ارسم');
  });

  it('offers the example as an example, and retires it after one drawing', () => {
    // **Two complaints in one line of text.** «قل: ارسم لي قطة» reads as an
    // instruction to say that exact sentence, so a child asks for a cat, is
    // given a cat, and is told to ask for a cat again. «مثلاً» fixes the first.
    // Retiring it after the first accepted request fixes the second: by then
    // the example has taught what it can, and the line is better spent saying
    // that someone is listening.
    const { root, bus } = mount();
    bus.emit('voice:listening-changed', { listening: true });

    expect(micText(root)).toContain('\u0645\u062b\u0644\u0627\u064b');
    expect(micText(root)).toContain('\u0627\u0631\u0633\u0645 \u0644\u064a \u0642\u0637\u0629');

    // A request lands and is understood — which is what reaching `drawing` is.
    bus.emit('guide:phase', { phase: 'drawing' });
    bus.emit('voice:listening-changed', { listening: true });

    expect(micText(root)).not.toContain('\u0642\u0637\u0629');
    expect(micText(root)).toContain('\u0623\u0633\u0645\u0639\u0643');
  });

  it('tells the child what the effects are for, naming the shape', () => {
    // «جرّبها» has no antecedent a four-year-old can find, and four bare verbs
    // read as a list of noises. The caption has to say that something is on the
    // table and that these are things to do to it.
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'holding' });

    const caption = root.querySelector('.effects__hint') as HTMLElement;
    expect(caption.classList.contains('effects__hint--visible')).toBe(true);
    // «معه», not «الشكل»: two of the three drawing modes draw a letter.
    expect(caption.textContent ?? '').toContain('\u0645\u0639\u0647');
    expect(caption.textContent ?? '').not.toContain('\u0627\u0644\u0634\u0643\u0644');
    for (const verb of ['\u0635\u0641\u0651\u0642', '\u0635\u0641\u0651\u0631', '\u0627\u0646\u0641\u062e', '\u0627\u0635\u0631\u062e']) {
      expect(caption.textContent ?? '').toContain(verb);
    }
  });

  it('says how to wake it once the ears have closed', () => {
    const { root, bus } = mount();
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });

    bus.emit('voice:listening-changed', { listening: false });

    // The chip stays — one that vanishes takes the way back with it — but it
    // stops inviting speech into a microphone nothing is holding.
    expect(mic(root).classList.contains('mic--visible')).toBe(true);
    expect(mic(root).classList.contains('mic--asleep')).toBe(true);
    expect(micText(root)).toContain('اضغط');

    bus.emit('voice:listening-changed', { listening: true });
    expect(micText(root)).toContain('ارسم');
  });

  it('writes down what it heard', () => {
    const { root, bus } = mount();

    bus.emit('voice:partial', { transcript: 'ارسم لي قطة', isFinal: true });

    // Three faults look identical from outside this mode — nothing heard, the
    // wrong words heard, the right words heard and refused — and the words
    // written down are what tells them apart.
    expect(heard(root).classList.contains('heard--visible')).toBe(true);
    expect(root.querySelector('.heard__text')?.textContent).toBe('ارسم لي قطة');
  });

  it('says why when there is no route to the recogniser', () => {
    const { root, bus } = mount();

    // Chrome does not recognise speech on the device: it ships the audio to
    // Google. A phone that cannot reach that service hears perfectly and
    // transcribes nothing — and the genie simply never answers.
    bus.emit('voice:error', { code: 'network', message: 'network' });

    // The wording is `voiceTroubleLine`'s and is tested there; this screen owes
    // only that the line reaches the chip.
    expect(micText(root)).toBe(voiceTroubleLine('network'));
    expect(mic(root).classList.contains('mic--broken')).toBe(true);
  });

  it("passes the browser's own word through for a failure it cannot name", () => {
    const { root, bus } = mount();

    bus.emit('voice:error', { code: 'unknown', message: 'audio-capture' });

    expect(micText(root)).toContain('audio-capture');
  });

  it('leaves the invitation alone for a quiet room', () => {
    const { root, bus } = mount();
    bus.emit('voice:listening-changed', { listening: true });

    bus.emit('voice:error', { code: 'no-speech', message: 'no-speech' });

    expect(mic(root).classList.contains('mic--broken')).toBe(false);
    expect(micText(root)).toContain('ارسم');
  });
});

/**
 * The seconds after a shape appears.
 *
 * Five new buttons arriving with nothing said about them is, to a child who
 * has just been answered, another question. And the invitation to speak is a
 * lie while the genie is drawing, because the ears are deliberately shut then.
 */
describe('the studio HUD once there is something to play with', () => {
  const hint = (root: HTMLElement): HTMLElement =>
    root.querySelector('.effects__hint') as HTMLElement;
  const bar = (root: HTMLElement): HTMLElement => root.querySelector('.effects') as HTMLElement;

  it('says nothing about the toys while the genie is still being asked', () => {
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'waiting' });

    expect(hint(root).classList.contains('effects__hint--visible')).toBe(false);
    expect(bar(root).classList.contains('effects--visible')).toBe(false);
  });

  it('names what the child can do, with the buttons and never without', () => {
    const { root, bus } = mount();

    bus.emit('guide:phase', { phase: 'holding' });

    expect(bar(root).classList.contains('effects--visible')).toBe(true);
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(true);
    // The actions, not the buttons: these are things a child already knows how
    // to do, and the lesson is that doing them here works.
    expect(hint(root).textContent).toContain('صفّق');
    expect(hint(root).textContent).toContain('انفخ');
  });

  it('offers no toys while the dust is still gathering', () => {
    const { root, bus } = mount();

    // The request is accepted seconds before the shape exists. Through that
    // gap the table is empty, so the buttons would do nothing visible and the
    // line naming them would point at nothing — and it would be gone again by
    // the time the shape arrived.
    bus.emit('guide:phase', { phase: 'drawing' });

    expect(bar(root).classList.contains('effects--visible')).toBe(false);
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(false);
  });

  it('stops inviting the child to ask while the genie is drawing', () => {
    const { root, bus } = mount();
    bus.emit('guide:phase', { phase: 'waiting' });
    bus.emit('voice:listening-changed', { listening: true });
    expect(mic(root).classList.contains('mic--visible')).toBe(true);

    bus.emit('guide:phase', { phase: 'drawing' });

    // The ears are held shut until the shape is finished, so the chip would be
    // inviting the child to speak into a microphone nothing is holding.
    expect(mic(root).classList.contains('mic--visible')).toBe(false);
  });

  it('offers the way on only once the genie has had its turn with the shape', () => {
    const { root, bus } = mount();
    const asked: unknown[] = [];
    bus.on('guide:next-requested', (payload) => asked.push(payload));

    // Nothing to move on from yet.
    bus.emit('guide:phase', { phase: 'waiting' });
    expect(next(root).classList.contains('choice--visible')).toBe(false);
    // And held back through the genie's own demonstration: the first thing
    // offered after a drawing is the reward, not a way past it.
    bus.emit('guide:phase', { phase: 'holding' });
    expect(next(root).classList.contains('choice--visible')).toBe(false);

    bus.emit('guide:phase', { phase: 'admiring' });
    expect(next(root).classList.contains('choice--visible')).toBe(true);

    next(root).click();
    expect(asked).toHaveLength(1);

    // Gone again with the shape it was moving on from.
    bus.emit('guide:phase', { phase: 'waiting' });
    expect(next(root).classList.contains('choice--visible')).toBe(false);
  });

  it('takes the toys away when the genie asks again', () => {
    const { root, bus } = mount();
    bus.emit('guide:phase', { phase: 'admiring' });
    expect(hint(root).classList.contains('effects__hint--visible')).toBe(true);

    bus.emit('guide:phase', { phase: 'waiting' });

    expect(hint(root).classList.contains('effects__hint--visible')).toBe(false);
    expect(bar(root).classList.contains('effects--visible')).toBe(false);
  });
});
