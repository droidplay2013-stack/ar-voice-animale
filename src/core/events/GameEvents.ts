import type { CommandOutcome, CommandRequest } from '@/commands/Command';
import type { StateChange } from '@/app/GameState';
import type { DeviceCapabilities } from '@/platform/Capabilities';
import type { PerformanceSample } from '@/core/PerformanceMonitor';

/**
 * The complete list of messages that cross subsystem boundaries.
 *
 * Naming: `<domain>:<thing-that-happened>`. Two families exist deliberately —
 *   `ui:*`      intents raised by the UI ("the child pressed PLAY")
 *   everything else: facts reported by a subsystem ("the animal sat down")
 * The UI may only *emit* `ui:*` and *listen* to the rest; that is what keeps
 * game logic out of the DOM layer.
 */
export interface GameEvents {
  // ---- lifecycle -----------------------------------------------------------
  'app:ready': { capabilities: DeviceCapabilities };
  'app:error': { scope: string; message: string; recoverable: boolean };
  /** Transient message for the child (toast). Emitted by game logic, rendered by the UI. */
  'app:notice': { message: string; tone: 'info' | 'warn' };
  'state:changed': StateChange;
  /** Averaged frame timing, emitted about twice a second while the world runs. */
  'perf:sample': PerformanceSample;

  // ---- ui intents ----------------------------------------------------------
  'ui:play-requested': Record<string, never>;
  'ui:missions-requested': Record<string, never>;
  'ui:music-requested': Record<string, never>;
  /** Start a track. Carries the file so the HUD owns the playlist, not the game. */
  'ui:music-play': { url: string };
  /** The English quiz: what to offer, and what the child pressed. */
  'quiz:choices': { letters: readonly string[] };
  'quiz:answered': { letter: string };
  /**
   * The child is ready for the next letter.
   *
   * The quiz used to move on by itself after a few seconds. It cannot any
   * more: the shout and the clap only have something to act on *after* an
   * answer, so a timer that clears the reward is a timer that takes the toys
   * away. Now the reward stays until this says otherwise.
   */
  'quiz:next-requested': Record<string, never>;
  /**
   * The child is finished with the shape the genie drew, and wants another
   * turn. The studio carries the same timer problem the quiz had and the same
   * answer: the shape stays until this says otherwise. It also counts as the
   * child taking their turn, so one press both moves on and opens the ears —
   * two presses to get back to talking would be one too many.
   */
  'guide:next-requested': Record<string, never>;
  'ui:english-requested': Record<string, never>;
  'ui:arabic-requested': Record<string, never>;
  'ui:music-stop': Record<string, never>;
  'ui:exit-requested': Record<string, never>;
  'ui:mic-toggled': { active: boolean };
  /**
   * "Listen to me again."
   *
   * Recognition gives itself up after a long enough silence, which it must —
   * a broken microphone looks exactly like a quiet room from inside the
   * engine, and restarting for ever would cost battery and chime for ever.
   * But something has to be able to say "I am here now", and in the dog's mode
   * nothing could: the ears closed and the dog was deaf for the rest of the
   * session with no way back.
   */
  'ui:listen-again': Record<string, never>;

  // ---- assets (phase 4) ----------------------------------------------------
  /** ratio is 0..1, or -1 when the server sends no content length. */
  'assets:progress': { animalId: string; ratio: number };
  /** `actions` are everything the animal can perform — clips plus sound-only ones. */
  'assets:ready': { animalId: string; actions: readonly string[]; timelineDuration: number };
  'assets:failed': { animalId: string; message: string };
  /** Temporary inspection controls; replaced by the command system in phase 9. */
  'ui:clip-requested': { clip: string };
  /**
   * A command asked for by a button rather than by voice.
   *
   * The clip buttons can only ask for animations the model actually has, which
   * on this dog is four. Coming over, jumping and dancing are generated rather
   * than played, so they had no button at all — and when recognition fails,
   * which it does, the three best things the dog can do were unreachable.
   */
  'ui:command-requested': { action: string };
  'ui:scrub-requested': { seconds: number };
  'ui:intro-requested': Record<string, never>;

  // ---- guide / effects -----------------------------------------------------
  'guide:intro-started': { letter: string; word: string };
  /** What the guide is saying right now, so it can be read as well as heard. */
  'guide:line': { text: string; expression: string };
  'guide:intro-finished': Record<string, never>;
  /**
   * The genie has drawn the letter and is waiting to be told what it is.
   *
   * `choices` is the letter plus three others, shuffled. The HUD shows them as
   * tiles, because the spoken answer cannot be the only way in: a refused
   * microphone, a noisy room or an accent the engine will not take would leave
   * the child staring at a question with no way past it, and the animal is on
   * the far side of it.
   */
  'guide:intro-asked': { letter: string; choices: readonly string[] };
  /** The child named the letter the genie drew — by tile or out loud. */
  'ui:intro-answered': { letter: string };

  // ---- the genie's studio --------------------------------------------------
  /** The child picked something for the genie to draw. */
  'ui:choice-made': { id: string };
  /** Open the drawing studio rather than the animal. */
  'ui:studio-requested': Record<string, never>;
  /**
   * The studio HUD is mounted and listening.
   *
   * The genie greets as soon as its world is built, which is before any screen
   * exists — so without this the first line and the first offer are published
   * into an empty room and the child is left looking at a silent genie with
   * nothing to press. The HUD announces itself and the session answers.
   */
  'ui:studio-ready': Record<string, never>;
  /**
   * What the child may choose from now. Empty while the genie is busy drawing.
   * Carries plain data, not `Drawable` objects, so the UI cannot reach into the
   * table and start deciding things.
   */
  'guide:offer': { offer: readonly { id: string; glyph: string; name: string }[] };
  /** Where the studio is in its loop. The HUD reads it; nothing else should. */
  'guide:phase': { phase: string };
  /**
   * True while a request to the model is in flight, false when it settles.
   *
   * Its own event and not a phase, because the two answer different questions
   * and do not line up. The studio is in `drawing` for the whole of the wait
   * *and* for the seconds of dust after it; the quiz is in `waiting` through
   * both, since a child whose answer was not understood is still being asked.
   * Neither phase can say «the server has this and has not answered yet», and
   * that second of nothing is exactly what needs a sign on it.
   *
   * Strictly a hint for the screen. Nothing waits on it and nothing is
   * cancelled by it — a request that never settles leaves the mark up, which
   * is honest, and the modes recover on their own either way.
   */
  'guide:thinking': { thinking: boolean };
  /**
   * How bright the child's actual room is, relative to a bright indoor scene.
   *
   * Published on change only. Devices without `light-estimation` never send it,
   * and everything keeps the neutral lighting it was built with.
   */
  'ar:light-changed': {
    intensity: number;
    /** Unit vector towards the room's brightest light. Up when unknown. */
    direction: { x: number; y: number; z: number };
  };

  /**
   * Live size adjustments, each a multiple of the configured value.
   *
   * Emitted only by the development tuning panel (`src/dev`), which is not in a
   * production build. Kept in the one typed map so the panel and `Game` cannot
   * disagree about the payload.
   */
  'dev:tuning-changed': {
    scene: number;
    guide: number;
    particles: number;
    letters: number;
    animal: number;
    nebula: number;
    guideHeight: number;
    spread: number;
    gemGlass: number;
    gemGlow: number;
    stage: number;
    partyGuide: number;
  };

  // ---- ar (phase 2-3) ------------------------------------------------------
  'ar:session-started': Record<string, never>;
  'ar:session-ended': { reason: 'user' | 'error' | 'interrupted' };
  /**
   * The headset/phone knows where it is, or has lost track of it. Emitted once
   * per change, never per frame.
   */
  'ar:tracking-changed': { tracking: boolean };
  /** The session went to the background (notification shade, app switch). */
  'ar:visibility-changed': { visible: boolean };
  'ar:surface-found': Record<string, never>;
  'ar:surface-lost': Record<string, never>;
  'ar:animal-placed': { animalId: string };

  // ---- voice (phase 7) -----------------------------------------------------
  /**
   * Whether the game is hearing the child right now, and whether it will open
   * its ears again on its own.
   *
   * `reopens` is what lets the HUD tell «wait a moment» from «press this».
   * The browser's recogniser sleeps on purpose after a stretch of silence,
   * because every session it opens plays a tone the page cannot mute, and only
   * a tap wakes it — so there the chip is a real control. The server's ears
   * cost nothing to open, so they are simply held open for as long as a
   * question stands, and a chip that told the child to press would be asking
   * for something the game does not need. Absent means «a tap is needed»,
   * which is the safe reading.
   */
  'voice:listening-changed': { listening: boolean; reopens?: boolean };
  'voice:partial': { transcript: string; isFinal: boolean };
  'voice:result': { transcript: string; confidence: number };
  'voice:error': { code: string; message: string };
  /**
   * A listening session that ended without hearing anything, with the code the
   * engine gave for it. Not an error: `no-speech` on a quiet room is the normal
   * end of a round. It is here because on a phone each of these costs a tone,
   * and because a round that ends this way *while the child is speaking* is the
   * one symptom that distinguishes a microphone the engine never really got
   * from words it got and refused — and nothing else on the screen tells them
   * apart.
   */
  'voice:round': { code: string };
  /** Whether answering out loud is on offer at all, so the HUD can say so. */
  'voice:availability': { available: boolean };
  /** The child is blowing at the phone: 0 to 1, continuous. */
  'audio:blow': { strength: number };
  /** The tongue clicked twice, quickly. A finger snap is a clap: `audio:beat`. */
  'audio:tongue': Record<string, never>;
  /** A whistle: a single pure tone, held. 0 to 1. */
  'audio:whistle': { strength: number };
  /** The child told the animal to do something, and it was understood. */
  'command:heard': { action: string; feedback: string };
  /** Whether the room microphone opened at all, for the HUD to report. */
  'voice:room-open': { open: boolean; reason?: 'insecure' | 'unsupported' | 'denied' };
  /** The room, every frame, whatever the quiz is doing. Drives the live meter. */
  'audio:room': { level: number; blow: number };
  /**
   * How much of the room to let through, 0 (muted) to 1 (wide open).
   *
   * Sent by the control in AR. The game holds the value rather than reading the
   * stored one per frame, so this is how a change reaches it mid-round — which
   * is the point: a noisy room is discovered while playing, not before.
   */
  'audio:sensitivity': { value: number };
  /**
   * How far to darken the camera picture, 0 to 1.
   *
   * Sent by the same control. The dust cannot be made brighter without becoming
   * a smear, so a bright room is answered by lowering the room.
   */
  'ar:dim': { value: number };
  /**
   * How big the whole scene should stand, as a multiple of its designed size.
   *
   * **Three senders, one number.** The sizing panel's slider, a two-finger
   * pinch on the screen, and the automatic fit when a surface is tapped. They
   * are deliberately not three settings: an adult who nudges the slider and a
   * child who pinches are talking about the same scene, and whichever acted
   * last is what is on the table.
   *
   * `guess` marks the third: nobody chose it, so nothing remembers it, and the
   * next tap is free to guess again.
   */
  'ar:scene-scale': { value: number; guess?: true };
  /**
   * Back to the size the game chose for the place, from the panel's «إرجاع».
   *
   * Asked for rather than sent as a number, because only the game knows it: one
   * is the designed size, and on a desk that is a dog twice too big for it.
   */
  'ar:scene-refit': Record<string, never>;
  /**
   * An adult tool was opened, and names itself.
   *
   * There are two of them — the dials and the sizing panel — and they hang
   * from the same corner of the same bar over a screen a child is holding.
   * Each closes when it hears another open, so there is never more than one
   * sheet of controls over the game.
   */
  'ui:tool-opened': { tool: string };
  /**
   * An adult tool has folded away and the space it used is free again.
   *
   * The counterpart of `ui:tool-opened`, and needed because closing one tool
   * has to *restore* another rather than merely leave it closed. The two adult
   * tools cannot share a 360px screen — a dial's tray is up to 260px wide and
   * the sizing panel up to 192px, so between the gutters they overlap by about
   * a hundred — and «قائمة الأحجام تتداخل مع مؤشر المايك والإضاءة» came back a
   * second time because folding the panel still leaves its header strip in the
   * tray's path.
   */
  'ui:tool-closed': { tool: string };
  /**
   * What the board is sending, for the monitor on screen.
   *
   * Throttled, not per reading: the board speaks 50 times a second and a panel
   * repainted that often is a blur rather than a stream. Absent entirely when
   * the phone is the source, because then there is no board to show — which is
   * the point of showing it.
   */
  'board:reading': { label: string; lines: readonly string[]; count: number };
  /** Something was heard and no letter was found in it. */
  /**
   * Something was heard and no letter was found in it.
   *
   * Carries the words, so the screen can show them. Without them the child and
   * the adult beside them see only that it failed, and cannot tell a
   * microphone that heard nothing from one that heard the right word and
   * refused it — which need different fixes and look identical.
   */
  'voice:not-understood': { said?: string };

  // ---- commands (phase 8-9) ------------------------------------------------
  'command:requested': CommandRequest;
  'command:completed': CommandOutcome;

  // ---- missions (phase 10) -------------------------------------------------
  'mission:started': { missionId: string };
  'mission:progress': { missionId: string; completed: number; total: number };
  'mission:completed': { missionId: string; stars: number };
  'mission:failed': { missionId: string };

  // ---- audio (phase 12-13) -------------------------------------------------
  'audio:beat': { intensity: number; timeMs: number };
  'audio:level': { volume: number; bass: number };
}
