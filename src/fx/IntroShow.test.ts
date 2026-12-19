import { describe, expect, it, vi } from 'vitest';
import { BoxGeometry, Mesh } from 'three';

import { IntroShow, type IntroLine } from './IntroShow';
import { INTRO_LINES, introPraiseLines } from '@/config/introLines';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';

const silentLogger = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

function advance(show: IntroShow, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 60); i++) show.update(1 / 60);
}

function createShow(options: Partial<Parameters<typeof IntroShow.prototype.play>[0]> = {}) {
  const lines: IntroLine[] = [];
  const show = new IntroShow(silentLogger(), {
    guideSparkles: 16,
    dustCount: 64,
    onLine: (line) => lines.push(line),
  });
  const onReveal = vi.fn();
  const onFinished = vi.fn();
  show.play({ letter: 'ك', word: 'كلب', onReveal, onFinished, ...options });
  return { show, lines, onReveal, onFinished };
}

describe('IntroShow', () => {
  it('greets, asks about the letter, then introduces the animal', () => {
    const { show, lines } = createShow();

    advance(show, 20);

    expect(lines.map((line) => line.text)).toEqual([
      INTRO_LINES.greeting,
      'ما هذا الحرف؟',
      // The letter and the thing, in the one sentence that links them. It was
      // «أحسنت! ك… أول حرف من» — a sentence about spelling, said to a child who
      // cannot read yet.
      ...introPraiseLines('كاف', 'كلب'),
      INTRO_LINES.meet,
    ]);
    // And no parting instruction: `CommandLesson` owns everything said from
    // the moment the animal is there, and it used to teach «اجلس» immediately
    // after this said it too.
    expect(lines.map((line) => line.text).join(' ')).not.toContain('اجلس');
    show.dispose();
  });

  describe('when it waits for the child to answer', () => {
    it('stops after the question and says nothing more until told', () => {
      const onAsked = vi.fn();
      const { show, lines, onReveal } = createShow({ onAsked });

      advance(show, 20);

      // **A question that answers itself teaches that answering is optional.**
      // Twenty seconds — more than twice the whole unheld show — and it is
      // still waiting.
      expect(lines.map((line) => line.text)).toEqual([INTRO_LINES.greeting, INTRO_LINES.ask]);
      expect(onAsked).toHaveBeenCalledWith('ك');
      expect(onReveal).not.toHaveBeenCalled();
      expect(show.isAsking).toBe(true);
      show.dispose();
    });

    it('rejoices and brings the animal out once the child has it', () => {
      const { show, lines, onReveal, onFinished } = createShow({ onAsked: vi.fn() });
      advance(show, 20);

      show.answer();
      advance(show, 12);

      expect(lines.map((line) => line.text)).toContain(introPraiseLines('كاف', 'كلب')[1]);
      expect(onReveal).toHaveBeenCalled();
      expect(onFinished).toHaveBeenCalled();
      expect(show.isAsking).toBe(false);
      show.dispose();
    });

    it('ignores a second answer, so the animal arrives once', () => {
      const { show, onReveal } = createShow({ onAsked: vi.fn() });
      advance(show, 20);

      // A press and a spoken word landing together is what an excited child
      // actually produces.
      show.answer();
      show.answer();
      advance(show, 12);

      expect(onReveal).toHaveBeenCalledTimes(1);
      show.dispose();
    });

    it('cannot be answered after it has been stopped', () => {
      const { show, onReveal } = createShow({ onAsked: vi.fn() });
      advance(show, 20);

      show.stop();
      show.answer();
      advance(show, 12);

      // Or leaving the mode mid-question would bring a dog out over whatever
      // came next.
      expect(onReveal).not.toHaveBeenCalled();
      show.dispose();
    });
  });

  it('asks the question while a child is still watching', () => {
    const { show, lines } = createShow();

    // Six seconds, not three: the greeting is a recorded line now rather than a
    // short invented one, and the question waits for it to finish instead of
    // landing on top of it. The bound is a child's patience, not a schedule —
    // the number is here so that a greeting long enough to lose them fails.
    advance(show, 6);

    expect(lines.map((line) => line.text)).toContain(INTRO_LINES.ask);
    show.dispose();
  });

  it('keeps the guide present the whole time — it never becomes the letter', () => {
    const { show } = createShow();
    const guide = show.object3D.children[0]!;

    advance(show, 1);
    expect(guide.visible).toBe(true);

    advance(show, 8);
    expect(guide.visible).toBe(true);
    show.dispose();
  });

  it('reveals the model only after the dust has taken its shape', () => {
    const target = new Mesh(new BoxGeometry(1, 1, 1));
    const { show, onReveal } = createShow({ target });

    advance(show, 10);
    expect(onReveal).not.toHaveBeenCalled();

    advance(show, 5);
    expect(onReveal).toHaveBeenCalledTimes(1);
    show.dispose();
  });

  it('finishes and stops playing', () => {
    const { show, onFinished } = createShow();
    expect(show.isPlaying).toBe(true);

    advance(show, 20);

    expect(onFinished).toHaveBeenCalledTimes(1);
    expect(show.isPlaying).toBe(false);
    show.dispose();
  });

  it('still reaches the animal when letters cannot be rasterised', () => {
    // No 2D canvas in the test environment: the dust stays a cloud, but the
    // sequence must not stall and leave the animal invisible.
    const { show, onReveal, onFinished } = createShow();

    advance(show, 20);

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
    show.dispose();
  });

  it('moves the mouth on its own clock, not on the speech engine’s', () => {
    // Speech timing is unpredictable across devices and may be absent entirely;
    // the guide must still look like it is talking.
    const { show } = createShow();
    // Found by name, not by walking indices: the guide's body has changed shape
    // once already and every positional lookup broke with it.
    const face = show.object3D.getObjectByName('guide-face')!;
    const mouths = face.children.filter((child) => child instanceof Mesh).slice(-2);
    const [smile, openMouth] = mouths;

    advance(show, 1.2); // mid-greeting
    expect(openMouth!.visible).toBe(true);

    advance(show, 2.6); // the line has finished, and the next has not begun
    expect(smile!.visible).toBe(true);
    show.dispose();
  });

  it('offers each line to a speech engine when one is configured', () => {
    const speak = vi.fn<(text: string, cb: { onStart(): void; onEnd(): void }) => void>();
    const show = new IntroShow(silentLogger(), { guideSparkles: 16, dustCount: 64, speak });
    show.play({ letter: 'ك', word: 'كلب' });

    advance(show, 6);

    expect(speak.mock.calls.map((call) => call[0])).toContain(INTRO_LINES.ask);
    show.dispose();
  });

  it('fires every beat once, whatever the frame step', () => {
    const { show, onReveal, onFinished } = createShow();

    for (let i = 0; i < 4000; i++) show.update(0.005);

    expect(onReveal).toHaveBeenCalledTimes(1);
    expect(onFinished).toHaveBeenCalledTimes(1);
    show.dispose();
  });

  it('abandons a running show when restarted', () => {
    const { show, onFinished } = createShow();

    advance(show, 2);
    show.play({ letter: 'ق', word: 'قطة' });
    advance(show, 20);

    expect(onFinished).not.toHaveBeenCalled();
    show.dispose();
  });

  describe('layout', () => {
    const guideX = (show: IntroShow): number => show.guideCenter.x;
    const stageX = (show: IntroShow): number => show.stageCenter.x;

    it('puts the guide clearly to the left and its stage to the right', () => {
      const { show } = createShow();

      show.layout(0.44); // a portrait phone
      expect(guideX(show)).toBeLessThan(0);
      expect(stageX(show)).toBeGreaterThan(0);
      show.dispose();
    });

    it('leaves empty space between them at any frame width', () => {
      const { show } = createShow();

      for (const halfWidth of [0.3, 0.44, 0.9, 1.8]) {
        show.layout(halfWidth);
        // The guide's halo reaches ~0.16 m; the stage's text ~0.14 m.
        const gap = stageX(show) - 0.14 - (guideX(show) + 0.16);
        expect(gap, `half-width ${halfWidth}`).toBeGreaterThan(0.05);
      }
      show.dispose();
    });

    it('spreads them further apart on a wider frame', () => {
      const { show } = createShow();

      show.layout(0.44);
      const narrow = stageX(show) - guideX(show);
      show.layout(0.9);
      const wide = stageX(show) - guideX(show);

      // Fixed coordinates would leave both clustered in the middle of a wide
      // window, which is exactly what went wrong on a desktop screen.
      expect(wide).toBeGreaterThan(narrow);
      show.dispose();
    });

    it('stops spreading once the frame is absurdly wide', () => {
      const { show } = createShow();

      show.layout(3);
      const veryWide = stageX(show) - guideX(show);
      show.layout(20);

      expect(stageX(show) - guideX(show)).toBe(veryWide);
      show.dispose();
    });
  });

  it('stops cleanly', () => {
    const { show, onFinished } = createShow();

    show.stop();
    advance(show, 20);

    expect(show.isPlaying).toBe(false);
    expect(onFinished).not.toHaveBeenCalled();
    show.dispose();
  });
});
