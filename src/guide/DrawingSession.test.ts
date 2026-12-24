import { describe, expect, it, vi } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { getDrawable, type Drawable } from '@/config/drawables';
import { DrawingSession, type SessionPhase } from './DrawingSession';
import { ScriptedGuideBrain } from './ScriptedGuideBrain';
import type { GuideBrain, GuideTurn } from './GuideBrain';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());
const star = getDrawable('star') as Drawable;
const alif = getDrawable('alif') as Drawable;

/** Advances the session's own clock, the way the ticker would. */
/**
 * Long enough for a whole drawing: the dust gathering, the genie's own
 * demonstration on the finished shape, and the beat of quiet after it.
 *
 * Named rather than written as a number at each call, because it grew once —
 * when the demonstration was added — and two tests then reported the session
 * as stuck in `admiring` when it was merely still showing off.
 */
const A_WHOLE_DRAWING_SECONDS = 9;

function advance(session: DrawingSession, seconds: number): void {
  const step = 1 / 60;
  for (let elapsed = 0; elapsed < seconds; elapsed += step) session.update(step);
}

/** Lets a brain's promise settle before the next assertion. */
async function settle(): Promise<void> {
  for (let i = 0; i < 6; i++) await Promise.resolve();
}

function createSession(brain: GuideBrain): {
  session: DrawingSession;
  lines: string[];
  offers: Drawable[][];
  phases: SessionPhase[];
  thinking: boolean[];
} {
  const lines: string[] = [];
  const offers: Drawable[][] = [];
  const phases: SessionPhase[] = [];
  const thinking: boolean[] = [];
  const session = new DrawingSession(silent(), brain, {
    onLine: (line) => lines.push(line),
    onOffer: (offer) => offers.push([...offer]),
    onPhase: (phase) => phases.push(phase),
    onThinking: (busy) => thinking.push(busy),
  });
  return { session, lines, offers, phases, thinking };
}

describe('DrawingSession', () => {
  it('says it is waiting on the brain, and says when it has stopped', async () => {
    // What the screen puts a mark on: the gap between a request leaving and
    // an answer arriving. Both ends matter equally — a mark that goes up and
    // never comes down is worse than none, because it then says nothing.
    const { session, thinking } = createSession(new ScriptedGuideBrain());

    // The greeting is a request too, and reports as one.
    session.start();
    await settle();
    expect(thinking).toEqual([true, false]);

    session.choose(star);
    expect(thinking).toEqual([true, false, true]);

    await settle();
    expect(thinking).toEqual([true, false, true, false]);
    session.dispose();
  });

  it('stops saying it is thinking when the brain fails', async () => {
    // The case that would strand the mark. A brain that throws still has to
    // clear it, or every later wait in that session is invisible because the
    // screen already shows one.
    const broken: GuideBrain = {
      id: 'broken',
      greet: async () => {
        throw new Error('no');
      },
      respondTo: async () => {
        throw new Error('no');
      },
    };
    const { session, thinking } = createSession(broken);

    session.start();
    await settle();

    expect(thinking).toEqual([true, false]);
    // And the session recovered rather than stalling, so the child can ask.
    expect(session.currentPhase).toBe('waiting');
    session.dispose();
  });

  it('greets, then hands the floor to the child and waits', async () => {
    const { session, lines, offers } = createSession(new ScriptedGuideBrain());

    session.start();
    await settle();

    expect(lines).toHaveLength(1);
    expect(session.currentPhase).toBe('waiting');
    // Waiting means waiting: no timer runs it on past the child.
    advance(session, 30);
    expect(session.currentPhase).toBe('waiting');
    expect(offers.at(-1)?.length).toBeGreaterThan(0);
    session.dispose();
  });

  it('draws what the child picked, then asks again', async () => {
    const { session, lines, phases } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();

    session.choose(star);
    await settle();
    expect(session.currentPhase).toBe('drawing');

    advance(session, A_WHOLE_DRAWING_SECONDS);
    session.next();

    // The loop closes: after admiring the drawing it is asking once more, which
    // is the whole difference between this and the opening show.
    expect(session.currentPhase).toBe('waiting');
    expect(phases).toContain('admiring');
    expect(lines.length).toBeGreaterThanOrEqual(3);
    session.dispose();
  });

  it('holds the shape out to the child only once it can be seen', async () => {
    const { session, phases } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();

    session.choose(star);
    await settle();
    // Accepted, and the dust is gathering — but the table is still empty. The
    // toys and the line naming them hang off `holding`, so a session that
    // offered them here would be pointing a child at nothing.
    expect(session.currentPhase).toBe('drawing');
    expect(phases).not.toContain('holding');

    // Part-way through the gathering the stone emerges, and that is the first
    // moment there is anything to clap at or blow on.
    advance(session, 2);
    expect(session.currentPhase).toBe('holding');

    // And it still reaches admiring and then asks again: splitting the phase
    // must not strand the turn.
    advance(session, A_WHOLE_DRAWING_SECONDS);
    expect(phases).toContain('admiring');
    session.next();
    expect(session.currentPhase).toBe('waiting');
    session.dispose();
  });

  it('reaches while it is making the shape and lets go once it is there', async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    advance(session, 0.5);
    // Hands at its sides while it is only talking, as the quiz's genie keeps
    // them the whole time through.
    expect(session.guideReaching).toBe(false);

    session.choose(star);
    await settle();
    advance(session, 0.5);
    // Gathering the dust: the drawing has to look like it comes *from* the
    // genie, not merely happen nearby at the same time.
    expect(session.guideReaching).toBe(true);

    // And then it lets go. `admiring` has no end but a press now, so hands
    // that kept reaching sat stuck out over a finished shape for as long as
    // the child played with it — «يدين المساعد اجعلها كما في احزر الحرف».
    advance(session, A_WHOLE_DRAWING_SECONDS);
    expect(session.currentPhase).toBe('admiring');
    expect(session.guideReaching).toBe(false);

    advance(session, 30);
    expect(session.guideReaching).toBe(false);
    session.dispose();
  });

  it('does not tip a shape that is not there', async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();

    // Blowing is allowed in every phase — it hides a drawing rather than
    // revealing one — but the dust is all there is to scatter at an empty
    // table, and tipping nothing teaches the child the control is noise.
    session.setBreath(1);
    advance(session, 1);

    expect(session.guideWind).toBeGreaterThan(0.3);
    expect(session.shapeLean).toBe(0);
    session.dispose();
  });

  it('ignores a second choice while it is already drawing', async () => {
    const respondTo = vi.fn(
      async (choice: Drawable): Promise<GuideTurn> => ({
        line: `${choice.name}!`,
        expression: 'excited',
        draw: choice,
      }),
    );
    const brain: GuideBrain = {
      id: 'fake',
      greet: async () => ({ line: 'مرحباً', expression: 'happy', offer: [star, alif] }),
      respondTo,
    };
    const { session } = createSession(brain);
    session.start();
    await settle();

    session.choose(star);
    session.choose(alif);
    await settle();

    // An impatient double tap must not start two drawings on top of each other.
    expect(respondTo).toHaveBeenCalledTimes(1);
    session.dispose();
  });

  it('takes the choices away while it is drawing, and gives them back after', async () => {
    const { session, offers } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    offers.length = 0;

    session.choose(star);
    await settle();
    expect(offers[0]).toEqual([]);

    advance(session, A_WHOLE_DRAWING_SECONDS);
    session.next();
    expect(offers.at(-1)?.length).toBeGreaterThan(0);
    session.dispose();
  });

  it('leaves the shape on the table until the child says to move on', async () => {
    const { session, offers, lines } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();

    session.choose(star);
    await settle();
    advance(session, A_WHOLE_DRAWING_SECONDS);
    offers.length = 0;

    // **Nothing is counting down here.** These are the only seconds in the
    // mode where the clap, the pop and the breath have anything to act on, and
    // a timer that sweeps the shape away takes the toys away just as the child
    // finds them. Half a minute of it, which is longer than any timer the
    // session ever had.
    advance(session, 30);

    expect(session.currentPhase).toBe('admiring');
    // And it has not quietly started asking again behind the shape either.
    expect(offers).toEqual([]);

    session.next();
    expect(session.currentPhase).toBe('waiting');
    expect(offers.at(-1)?.length).toBeGreaterThan(0);

    // A press with nothing to move on from does nothing at all. Without the
    // guard it says «ماذا نرسم الآن؟» again over the top of itself and offers
    // the row a second time, and the same stale press landing a moment into
    // the next drawing would sweep a shape that had only just begun.
    const saidSoFar = lines.length;
    session.next();
    expect(lines.length).toBe(saidSoFar);

    session.choose(alif);
    await settle();
    session.next();
    expect(session.currentPhase).not.toBe('waiting');
    session.dispose();
  });

  it('keeps asking when the brain fails, rather than going silent', async () => {
    const brain: GuideBrain = {
      id: 'broken',
      greet: async () => {
        throw new Error('offline');
      },
      respondTo: async () => {
        throw new Error('offline');
      },
    };
    const { session, lines } = createSession(brain);

    session.start();
    await settle();

    // A model that times out or a network that disappears must never leave a
    // child in front of a genie that has stopped talking.
    expect(lines).toHaveLength(1);
    expect(session.currentPhase).toBe('waiting');
    session.dispose();
  });

  it('says it again for a listener that arrives late', async () => {
    const { session, lines, offers } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    // The HUD is built *after* the world, every single time, so the greeting and
    // the first offer are always published before anything is listening.
    lines.length = 0;
    offers.length = 0;

    session.republish();

    expect(lines).toHaveLength(1);
    expect(offers.at(-1)?.length).toBeGreaterThan(0);
    session.dispose();
  });

  it('does not put the choices back mid-drawing when a listener arrives', async () => {
    const { session, offers } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    session.choose(star);
    await settle();
    offers.length = 0;

    session.republish();

    // Re-offering here would hand the buttons back at exactly the moment they
    // were deliberately taken away.
    expect(offers).toEqual([]);
    session.dispose();
  });

  it('drives the mouth from its own clock, never a timer', async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();

    // Nothing scheduled outside the frame loop: a stray timeout would fire into
    // a disposed session, and the whole loop would be untestable without
    // waiting for real seconds.
    expect(() => session.dispose()).not.toThrow();
  });
});

describe('ScriptedGuideBrain', () => {
  it('offers something to choose from before it asks anything of the child', async () => {
    const turn = await new ScriptedGuideBrain().greet();

    expect(turn.line.length).toBeGreaterThan(0);
    expect(turn.offer?.length).toBeGreaterThan(0);
  });

  it('mixes letters and shapes, so the offer is never all of one kind', async () => {
    const turn = await new ScriptedGuideBrain({ offerSize: 6 }).greet();
    const kinds = new Set(turn.offer?.map((drawable) => drawable.kind));

    expect(kinds).toEqual(new Set(['letter', 'shape']));
  });

  it('draws exactly what was asked for', async () => {
    const turn = await new ScriptedGuideBrain().respondTo(alif);

    expect(turn.draw).toBe(alif);
    expect(turn.line).toContain(alif.name);
  });

  it('moves on to things not yet drawn', async () => {
    const brain = new ScriptedGuideBrain({ offerSize: 6 });
    const first = await brain.greet();

    for (const drawable of first.offer ?? []) await brain.respondTo(drawable);
    const later = await brain.respondTo(alif);

    // A child who keeps being offered the same six things stops looking.
    const repeated = (later.offer ?? []).filter((drawable) =>
      (first.offer ?? []).some((seen) => seen.id === drawable.id),
    );
    expect(repeated.length).toBeLessThan((first.offer ?? []).length);
  });

  it('never runs dry once everything has been drawn', async () => {
    const brain = new ScriptedGuideBrain({ offerSize: 6 });
    // Exhaust the table many times over.
    for (let i = 0; i < 60; i++) {
      const turn = await brain.respondTo(alif);
      expect(turn.offer?.length).toBe(6);
    }
  });
});

describe('the genie speaking aloud', () => {
  it('says every line it shows', async () => {
    const spoken: string[] = [];
    const shown: string[] = [];
    const session = new DrawingSession(silent(), new ScriptedGuideBrain(), {
      onLine: (line) => shown.push(line),
      speak: (line) => spoken.push(line),
    });

    session.start();
    await Promise.resolve();
    session.choose(getDrawable('alif')!);
    await Promise.resolve();

    // The bug this guards against was real and shipped: 123 recordings existed,
    // the studio emitted its lines to the screen, and nothing ever played them.
    // Nothing failed, nothing logged — the genie was simply mute.
    expect(spoken.length).toBeGreaterThan(0);
    expect(spoken).toEqual(shown);
    session.dispose();
  });

  it('lets the audio close the mouth rather than a guess at reading speed', async () => {
    let finish = (): void => {};
    const session = new DrawingSession(silent(), new ScriptedGuideBrain(), {
      speak: (_line, callbacks) => {
        callbacks.onStart();
        finish = callbacks.onEnd;
      },
    });

    session.start();
    await Promise.resolve();

    // Ten seconds of frames: far past any estimate from the line's length. The
    // mouth must still be moving, because the clip has not ended.
    for (let i = 0; i < 600; i++) session.update(1 / 60);
    expect(session.isTalking).toBe(true);

    finish();
    expect(session.isTalking).toBe(false);
    session.dispose();
  });
});

describe('when the genie starts talking', () => {
  it('does not greet until it is told to start', async () => {
    const lines: string[] = [];
    const session = new DrawingSession(silent(), new ScriptedGuideBrain(), {
      onLine: (line) => lines.push(line),
    });

    // Constructing the studio must not open the conversation. In AR the scene
    // is built while still invisible, waiting for the child to tap a surface;
    // greeting an empty room means the child arrives after the welcome is over.
    for (let i = 0; i < 120; i++) session.update(1 / 60);
    expect(lines).toEqual([]);

    session.start();
    await Promise.resolve();
    expect(lines.length).toBeGreaterThan(0);
    session.dispose();
  });
});

describe('cheering and clapping at the shape', () => {
  async function withShape() {
    const session = new DrawingSession(silent(), new ScriptedGuideBrain());
    session.start();
    await Promise.resolve();
    session.choose(getDrawable('alif')!);
    await Promise.resolve();
    // Far enough in that the stone has emerged from the dust (1.19 s), and not
    // so far that the turn is over and it has been put away again (3.6 s).
    for (let i = 0; i < 120; i++) session.update(1 / 60);
    return session;
  }

  it('ignores a cheer when there is nothing on the table', () => {
    const session = new DrawingSession(silent(), new ScriptedGuideBrain());

    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);

    // Cheering at an empty table must do nothing, or the child learns the
    // control is noise and stops believing it.
    expect(session.shapeSwell).toBe(1);
    session.dispose();
  });

  it('grows the shape while the child cheers', async () => {
    const session = await withShape();

    session.setExcitement(1);
    for (let i = 0; i < 60; i++) session.update(1 / 60);

    expect(session.shapeSwell).toBeGreaterThan(1.1);
    session.dispose();
  });

  it('ignores a clap when there is nothing to hop', () => {
    const session = new DrawingSession(silent(), new ScriptedGuideBrain());

    session.celebrate();
    session.update(1 / 60);

    expect(session.shapeLift).toBe(0);
    session.dispose();
  });

  it('hops the shape when the child claps', async () => {
    const session = await withShape();

    session.celebrate();
    session.update(1 / 60);

    expect(session.shapeLift).toBeGreaterThan(0);
    session.dispose();
  });
});

/**
 * The genie showing the child what the toys do.
 *
 * Five buttons and a caption naming them do not teach a four-year-old what
 * «انفخ» means — what teaches the gesture is seeing the drawing answer one. So
 * the genie hops it and turns it, the shape it has just finished, and then
 * gets out of the way.
 */
describe('the genie demonstrates on its own drawing', () => {
  it('does nothing while the shape is still being drawn', async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    session.choose(star);
    await settle();

    // Playing with a shape that is not there yet would show the child a
    // gesture working on nothing.
    expect(session.isShowingOff).toBe(false);
    session.dispose();
  });

  it('hops and turns the finished shape, then stops', async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    session.choose(star);
    await settle();

    // Through the drawing and into the admiring beat.
    advance(session, 4.0);
    expect(session.isShowingOff).toBe(true);

    // The turn comes next.
    advance(session, 0.6);
    expect(session.shapeSpin).toBeGreaterThan(0);

    // And it ends, leaving the toys to the child rather than playing with them
    // for as long as the shape is up.
    advance(session, A_WHOLE_DRAWING_SECONDS);
    expect(session.isShowingOff).toBe(false);
    session.dispose();
  });

  it('never blows on it: the wind is the child\'s alone', async () => {
    // «حركة النفخ لا تطبقها الا عند النفخ»
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    session.choose(star);
    await settle();
    let most = 0;
    for (let i = 0; i < A_WHOLE_DRAWING_SECONDS * 60; i++) {
      session.update(1 / 60);
      most = Math.max(most, session.guideWind, session.shapeLean);
    }
    expect(most).toBe(0);

    session.setBreath(0.8);
    advance(session, 0.5);
    expect(session.guideWind).toBeGreaterThan(0);
    expect(session.shapeLean).toBeGreaterThan(0);
    session.dispose();
  });

  it("stops the moment the child joins in", async () => {
    const { session } = createSession(new ScriptedGuideBrain());
    session.start();
    await settle();
    session.choose(star);
    await settle();
    advance(session, 4.2);
    expect(session.isShowingOff).toBe(true);

    // The demonstration is an offer. The moment it is taken up it is in the
    // way — two breaths on one shape, one of them nobody's.
    session.setBreath(0.7);

    expect(session.isShowingOff).toBe(false);
    session.dispose();
  });
});
