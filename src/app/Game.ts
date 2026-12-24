import { Group, MathUtils, Matrix4, Vector3, type Object3D } from 'three';
import type { Disposable } from '@/core/Disposable';
import { ClaudeReplies } from '@/guide/ClaudeReplies';
import { REPLY_LINES } from '@/config/replyLines';
import { DisposableStore } from '@/core/Disposable';
import { PerformanceMonitor, PERF_WINDOW_SECONDS } from '@/core/PerformanceMonitor';
import type { Logger } from '@/core/Logger';
import { windowScheduler, type FrameInfo } from '@/core/Ticker';
import { ARStartFailure, type ARManager, type ARStartResult } from '@/ar/ARManager';
import { HitTestManager, type SurfaceHit } from '@/ar/HitTestManager';
import { LightSense } from '@/ar/LightSense';
import {
  isFloorHit,
  isPlaceable,
  sceneScaleForDistance,
  sceneScaleForLetters,
} from '@/ar/placement';
import { comingGap, fitDogScene, type DogSceneFit } from '@/ar/dogScene';
import {
  clampSceneScale,
  DEFAULT_SCENE_SCALE,
  readSceneScale,
  writeSceneScale,
  type SceneKind,
} from '@/world/sceneScale';
import { installPinchZoom, type PinchZoom } from '@/ui/pinchZoom';
import { isInterfaceTarget } from '@/ui/interactive';

/**
 * How long after the last size change the size is written down, in ms.
 *
 * Long enough that a whole pinch is one write, short enough that nobody closes
 * the tab in the gap. A quarter of a second: a gesture is tens of reports and
 * this turns all of them into one.
 */
const SCENE_SCALE_WRITE_DELAY_MS = 250;
import { Reticle } from '@/world/Reticle';
import { AssetManager } from '@/assets/AssetManager';
import { prepareModel } from '@/assets/ModelPreparer';
import { AnimalAnimator } from '@/animals/AnimalAnimator';
import type { Destination } from '@/animals/DogMotion';
import { DogMotion } from '@/animals/DogMotion';
import { AliveClock } from '@/animals/AliveClock';
import { CommandLesson } from '@/animals/CommandLesson';
import { letterChoices } from '@/animals/letterChoices';
import { INTRO_LINES } from '@/config/introLines';
import { hearLetter } from '@/quiz/hearLetter';
import { GaitGesture } from '@/animals/GaitGesture';
import { JawGesture } from '@/animals/JawGesture';
import { WindBuffet } from '@/animals/WindBuffet';
import { AnimalClip, AnimalSound, isLoopingClip } from '@/animals/Animal';
import { AudioManager, type Playback } from '@/audio/AudioManager';
import {
  DEFAULT_ANIMAL_ID,
  getAnimalDefinition,
  introLetterOf,
  introWordOf,
  type AnimalDefinition,
} from '@/config/animals';
import { gameConfig } from '@/config/gameConfig';
import { GUIDE_LINES } from '@/config/guideLines';
import { IntroShow } from '@/fx/IntroShow';
import { SpeechVoice } from '@/audio/SpeechVoice';
import { DrawingSession } from '@/guide/DrawingSession';
import { MusicAnalyser } from '@/audio/MusicAnalyser';
import { PartySession } from '@/party/PartySession';
import { LetterQuizSession } from '@/quiz/LetterQuizSession';
import { ARABIC_LETTERS } from '@/config/arabic';
import { ARABIC_LINES } from '@/config/arabicLines';
import { ENGLISH_QUIZ } from '@/config/english';
import { ENGLISH_LINES } from '@/config/englishLines';
import { ClaudeGuideBrain } from '@/guide/ClaudeGuideBrain';
import type { GuideBrain } from '@/guide/GuideBrain';
import { ScriptedGuideBrain } from '@/guide/ScriptedGuideBrain';
import { DRAWABLES, getDrawable } from '@/config/drawables';
import { ARStage } from '@/world/ARStage';
import { PreviewStage } from '@/world/PreviewStage';
import type { Stage } from '@/world/Stage';
import { WorldRenderer } from '@/world/WorldRenderer';
import type { GameContext } from './GameContext';
import { clearGlyphStencils } from '@/fx/ShapeSampler';
import { VoiceAnswering } from '@/quiz/VoiceAnswering';
import type { HearableLetter } from '@/quiz/hearLetter';
import { SpeechErrorCode } from '@/voice/SpeechRecognizer';
import { chooseRecognition, createRecognizer } from '@/voice/createRecognizer';
import type { SpeechRecognizer } from '@/voice/SpeechRecognizer';
import { hearDrawableAmong } from '@/guide/hearDrawable';
import { isLeadIn } from '@/guide/leadIn';
import { studioNeedsTap } from '@/guide/studioTurn';
import { pressToTalk } from '@/voice/listeningPolicy';
import { effectsOwnMicrophone } from '@/audio/roomTurn';
import type { SampleSource } from '@/audio/ArduinoTransport';
import { BoardWatcher } from '@/audio/BoardWatcher';
import { chooseRoomSense } from '@/audio/chooseRoomSense';
import type { RoomSense } from '@/audio/RoomSense';
import { emptySound, gate, readSensitivity } from '@/audio/sensitivity';
import { readCameraDim } from '@/fx/cameraDimPreference';
import { parseCommand } from '@/commands/LocalCommandParser';
import { CLIP_FOR_COMMAND, MOTION_FOR_COMMAND } from '@/commands/animalCommands';
import { Onset } from '@/audio/onset';
import { OwnVoice } from '@/audio/ownVoice';
import { HeldSound, PlayersNoises } from '@/audio/playersNoises';
import { mustTakeTurns } from '@/voice/sharesMicrophone';
import { MicrophoneTurns } from '@/audio/MicrophoneTurns';
import { CommandAction } from '@/commands/Command';
import { COMMAND_DEFINITIONS } from '@/config/commands';
import { ANIMAL_LINES } from '@/config/animalLines';

/** Which world the session is running in. The update order is the same for both. */
export type GameMode = 'preview' | 'ar';

/**
 * What the session is *about*, which is a separate question from where it is
 * drawn. Both play in AR and both play in the flat preview.
 */
export type GameContent = 'animal' | 'studio' | 'party' | 'english' | 'arabic';

/**
 * How far above the animal, and how far toward the child, the dust show is
 * staged in AR — in metres.
 *
 * High enough that a child is not craning at the floor, close enough that the
 * animal it is about to become is in the same glance.
 */
/**
 * How often the board monitor repaints, in milliseconds.
 *
 * Eight times a second: fast enough that the lines are visibly arriving, slow
 * enough that each one can be read before it leaves.
 */
const BOARD_MONITOR_PERIOD = 125;

/**
 * The studio floats lower than the opening show, in metres above the anchor.
 *
 * The show introduces an animal standing on the floor, so it is staged above
 * it — see `ar/dogScene`. The studio *is* the whole scene — a genie and a cloud
 * with nothing beneath them — so it belongs at about the height of a table in
 * front of the child, where it is in frame whether the phone is held level or
 * tipped down towards the floor.
 */
const AR_STUDIO_RISE = 0;

/**
 * How far the child may drift before a following animal sets off again, in
 * metres, on top of the gap it keeps.
 */
const FOLLOW_SLACK = 0.15;

/** How far the animal runs out on a fetch before turning round, in metres. */
const FETCH_DISTANCE = 1.2;

/**
 * The longest the guide may claim to be speaking, in seconds.
 *
 * Not a line length — a ceiling. The longest recorded line is under four.
 */
const MAX_TALKING_SECONDS = 10;

/**
 * The poses that leave the dog off its feet.
 *
 * Measured, not assumed. Roll-over's window ends with the dog back on all four
 * — the trick is a roll *and a recovery* — and shaking a paw is done from
 * standing in the first place. Only sitting and lying down end down, and only
 * those two need getting up from.
 *
 * It matters because the only way out of a held pose is to play it backwards,
 * and a dog asked to come after a roll-over spent 8.4 seconds undoing the roll
 * before it moved: «حركة تعال … لا تستجيب بعد استخدام حركات اخرى».
 */
/**
 * How loud a whistle counts as started, and how quiet as finished.
 *
 * Two thresholds, not one: a whistle wavers, and a single threshold crossed
 * four times on the way up is four orders.
 */
const WHISTLE_ON = 0.6;
const WHISTLE_OFF = 0.35;

/**
 * The same two thresholds for a breath, which now orders a roll.
 *
 * `MicLevel` already smooths the blow with an attack and a decay, so the
 * number arrives as a ramp rather than a switch, and a ramp crossed on a
 * single threshold is several orders on the way up. Asked for directly:
 * «النفخ يجعله يتدحرج».
 */
const BLOW_ON = 0.5;
const BLOW_OFF = 0.25;

const POSES_OFF_ITS_FEET: ReadonlySet<AnimalClip> = new Set([
  AnimalClip.Sit,
  AnimalClip.LieDown,
]);

/** Jumps per «اقفز». One looks like a glitch; two reads as deliberate. */
const HOPS_PER_JUMP = 2;

/**
 * How long after the introduction's last line the ears open regardless, in
 * seconds beyond the line's own slot.
 */
/**
 * How long the genie waits for the letter before answering its own question.
 *
 * Thirty seconds is a long time to a four-year-old and is meant to be: the
 * tiles are right there, and anything shorter would snatch the question away
 * from a child who was still looking at it. The introduction is a welcome, not
 * an examination — nobody is kept out of the mode for getting it wrong.
 */
const INTRO_PATIENCE_SECONDS = 30;

const EARS_BACKSTOP_SECONDS = 2;

/**
 * How tall to take the dog to be before his definition has been read, in metres.
 *
 * It is read when the mode opens, well before anybody can tap. A tap that beat
 * it anyway should still place a scene.
 */
const DOG_HEIGHT_IF_UNKNOWN = 0.55;

/** Half the width the show lays itself out in when there is no framed box. */
const AR_INTRO_HALF_WIDTH = 0.46;

/** Shortest honest description of a thrown thing, for a message on a phone. */
function describeCause(error: unknown): string {
  if (error instanceof Error) return error.name === 'Error' ? error.message : error.name;
  return String(error);
}

/** Config allows one path or several; callers always want a list. */
function soundPaths(definition: AnimalDefinition, sound: AnimalSound): readonly string[] {
  const entry = definition.sounds[sound];
  if (!entry) return [];
  return typeof entry === 'string' ? [entry] : entry;
}

/**
 * Owns the play session: the renderer, the stage in front of it, the animal in
 * the stage, and the single per-frame update order.
 *
 * Everything it creates is registered on `this.resources`, so `stop()` releases
 * the GPU context, the canvas and every listener in one call.
 *
 * It runs in one of two modes. `startPreview()` builds a lit virtual platform;
 * `startAR()` opens an XR session, hands the `Ticker` the session's clock and
 * builds the same world with the real room behind it. Loading, animation, audio
 * and the per-frame order below are shared — the mode only decides which
 * `Stage` is built and who drives the frames.
 */
export class Game implements Disposable {
  private readonly logger: Logger;
  private readonly assets: AssetManager;
  private readonly audio: AudioManager;
  private readonly speech: SpeechVoice;
  private readonly music: MusicAnalyser;
  private party: PartySession | undefined;
  private english: LetterQuizSession | undefined;
  /** Present only while a letter quiz is running and the device can hear. */
  private voice: VoiceAnswering | undefined;
  /** Chooses a recorded reply for a child who said something unexpected. */
  private replies: ClaudeReplies | undefined;
  /** The room's own loudness, for the shout and the clap. */
  /**
   * The ears for the effects — whichever ones the adult chose.
   *
   * Typed as the interface rather than as `MicLevel` so that the board is not
   * a special case anywhere in this file. Everything below calls six members
   * and `RoomSense` is exactly those six; `chooseRoomSense` decides which
   * object, in the same way `chooseRecognition` decides which recogniser.
   */
  private room: RoomSense | undefined;
  /** Whose turn it is with the microphone, in the dog's mode. */
  private turns: MicrophoneTurns | undefined;
  /**
   * How much of the room to let through, 0 (muted) to 1 (wide open).
   *
   * Held rather than read per frame: this is read once a frame for the whole
   * game, and `localStorage` on the frame path is a synchronous disk-backed
   * call. Changed by the control in AR, which sets it directly.
   */
  /**
   * The simulated board, watching the same microphone and deciding nothing.
   *
   * It is here so the demonstration can be seen while the game is being
   * played — «في داخل اللعبة ايضا اظهر مؤشر ان المحاكي يعمل» — without the
   * game depending on it for anything. The four effects come from the FFT.
   */
  private watcher: BoardWatcher | undefined;

  private sensitivity = readSensitivity();
  /**
   * How far the camera picture is darkened, 0 to 1.
   *
   * Held as well as applied, because the stage outlives neither the setting nor
   * the session: a stage built after the adult chose a value has to be told
   * about it, or the room comes back to full brightness on the next round.
   */
  private cameraDim = readCameraDim();
  /**
   * How big the whole scene stands. See `world/sceneScale`.
   *
   * Held here as well as on the stage, because stages are built and thrown away
   * with each session and the size an adult set on a desk has to survive
   * leaving the mode and coming back to it.
   */
  private sceneScale = DEFAULT_SCENE_SCALE;
  /**
   * The sizes somebody set by hand this session.
   *
   * The automatic fit is a *first guess*, not a correction: once the adult has
   * moved the slider or the child has pinched, re-fitting on the next tap would
   * be the game overruling a person who is looking at the result. So the fit
   * runs only while nobody has had an opinion — and an opinion about the dog is
   * not one about the letters. See `SceneKind`.
   */
  private readonly chosenScale = new Map<SceneKind, number>();
  /** The size the game would give the scene where it stands, chosen or not. */
  private fittedScale = DEFAULT_SCENE_SCALE;
  /** How the dog's opening show is sized and hung. See `fitDogScene`. */
  private introPlace: Pick<DogSceneFit, 'show' | 'rise'> = { show: 1, rise: 0 };
  /** The two-finger gesture, held so `select` can ask whether one is running. */
  private pinch: PinchZoom | undefined;
  /** The pending write of the size. See `setSceneScale`. */
  private sceneScaleWrite: ReturnType<typeof setTimeout> | undefined;
  /** Reused, so the gate allocates nothing on the frame path. */
  private readonly gated = emptySound();
  /** When the monitor was last repainted, on the performance clock. */
  private boardShownAt = 0;
  /** Latched, so one long whistle is one roll rather than sixty. */
  private readonly whistleOnset = new Onset(WHISTLE_ON, WHISTLE_OFF);
  /** Said once per session, when the dog actually lands somewhere. */
  private animalIntroduced = false;
  /** Teaches the child one command at a time; absent once it has finished. */
  private lesson: CommandLesson | undefined;
  /** Where the animal is standing and which way it is looking, when it walks. */
  private motion: DogMotion | undefined;
  /** True while the animal is walking after the child rather than to a spot. */
  private following = false;
  /** Which half of a fetch is being run, if one is. */
  private fetchLeg: 'out' | 'back' | undefined;
  /** Set when a journey should end in a bark: «جاي!» and then a woof. */
  private barkOnArrival = false;
  /** Scratch for the child's position, so following allocates nothing. */
  private readonly childPosition = new Vector3();
  /** The dog's ears. Built with the session, opened only once there is a dog. */
  private animalEars: SpeechRecognizer | undefined;
  /** True while the guide's own voice is in the room. */
  private animalTalking = false;
  /** What the dog does when nobody asked it to do anything. */
  private readonly alive = new AliveClock();
  /**
   * The child has asked the dog to listen, on ears that charge a tone for it.
   *
   * Latched for the session rather than per command: the dog is a mode for
   * saying many things in a row, and a press per word would be worse than the
   * chime it saves. One press says «I am going to talk to you now».
   */
  private animalAsked = false;
  /** How long it has claimed to be talking, so a lost callback cannot deafen it. */
  private talkingFor = 0;
  private resources = new DisposableStore();
  /** Listeners that outlive a session, disposed with the Game itself. */
  private readonly permanent = new DisposableStore();
  /**
   * Last sizes asked for by the development panel.
   *
   * Held here rather than acted on and forgotten, because the panel and the
   * things it resizes have different lifetimes: it publishes at boot, while the
   * animal does not exist until a session has started and finished loading, and
   * the guide not until the show is built. Remembering means every one of them
   * gets the current sizes whenever it does appear.
   */
  private tuning = {
    scene: 1,
    guide: 1,
    particles: 1,
    letters: 1,
    animal: 1,
    nebula: 1,
    guideHeight: 1,
    spread: 1,
    gemGlass: 0.25,
    gemGlow: 1,
    stage: 1,
    partyGuide: 1,
  };
  private renderer: WorldRenderer | undefined;
  private stage: Stage | undefined;
  private animator: AnimalAnimator | undefined;
  private jaw: JawGesture | undefined;
  /** The generated walk. The model ships no walk cycle; the rig has legs. */
  private gait: GaitGesture | undefined;
  /**
   * Where the dog is going once it is back on its feet.
   *
   * A dog told «تعال» while it is lying down used to set off lying down, which
   * is a sitting pose sliding across a table — «اذا كان نائما او جالسا فليقف
   * قبل ان يمشي». The journey waits here while the animator plays the pose's
   * own exit, and the walk's standing reference is taken during that exit, so
   * waiting is what makes the walk right as well as the posture.
   */
  private standingUpFor: Destination | undefined;
  /** Edge latches for the two transient noises. See `answerNoises`. */
  private wasClapping = false;
  private wasClicking = false;
  /** And for the breath, which is a ramp rather than an instant. */
  private readonly blowOnset = new Onset(BLOW_ON, BLOW_OFF);
  /** The phone's own voice, which its microphone hears back. */
  private readonly ownVoice = new OwnVoice();
  /** The letter modes' noises, without the genie's own voice among them. */
  private readonly players = new PlayersNoises();
  private readonly heldShout = new HeldSound((volume) =>
    this.context.bus.emit('audio:level', { volume, bass: volume }),
  );
  private readonly heldWhistle = new HeldSound((strength) =>
    this.context.bus.emit('audio:whistle', { strength }),
  );
  private readonly heldBreath = new HeldSound((strength) =>
    this.context.bus.emit('audio:blow', { strength }),
  );
  /** The dog braced against a child's breath. */
  private windBuffet: WindBuffet | undefined;
  private intro: IntroShow | undefined;
  private introGiveUp: ReturnType<typeof setTimeout> | undefined;
  /** The letter the genie is asking about, and the row it is offering. */
  private introLetter: string | undefined;
  private introOffer: readonly string[] = [];
  private studio: DrawingSession | undefined;
  private surfaces: HitTestManager | undefined;
  private light: LightSense | undefined;
  private reticle: Reticle | undefined;
  /** Set once the scene has been dropped onto a real surface. */
  private placed = false;
  /** Whether the session's origin is on the real floor, so heights mean something. */
  private hasFloorOrigin = false;
  /** Whether the genie has begun talking, so becoming visible twice is harmless. */
  private studioTalking = false;
  private studioEars: SpeechRecognizer | undefined;
  /** Whether the genie's voice is playing right now, for the ear watchdog. */
  private studioTalkingNow = false;
  /** A shape has been drawn, so the next turn is the child's to ask for. */
  private studioDrewSomething = false;
  /** The child has tapped the chip, which is what opens the ears after that. */
  private studioAsked = false;
  /**
   * Bumped every time a session starts or stops.
   *
   * Anything that awaits across a session boundary compares this before
   * touching the scene. Without it an in-flight load lands in whatever world
   * happens to exist when it finishes, which is a different one.
   */
  private sessionGeneration = 0;
  private englishAsking = false;
  /**
   * A tap waiting to be honoured on the next frame.
   *
   * `select` arrives from a DOM event, which is *outside* the XR frame
   * callback — and outside it there is no `XRFrame`, so there is nothing to hit
   * test against. The tap is remembered and acted on where the frame exists.
   */
  private placementRequested = false;
  /** Reused each frame so following an anchor allocates nothing. */
  private readonly anchorPose = new Matrix4();
  private content: GameContent = 'animal';
  private animal: Object3D | undefined;
  /**
   * Wraps the animal so it can be resized without leaving the ground.
   *
   * `prepareModel` offsets the model so its feet sit at y = 0 *in its parent*.
   * Scaling the model itself scales that offset too and the animal sinks or
   * floats; scaling a parent pinned to the ground cannot.
   */
  private animalScaler: Group | undefined;
  private definition: AnimalDefinition | undefined;
  /** Barks currently sounding; their loudness drives the jaw. */
  private barks: Playback[] = [];
  private running = false;
  private mode: GameMode = 'preview';
  /** Last reported tracking state, so the change is emitted once and not per frame. */
  private tracking = false;
  /** Aspect the camera was last framed for; reframing is only needed on change. */
  private framedAspect = 0;
  /**
   * Half the visible width at the composition, in metres, from the last framing.
   * Kept because the intro is built long after the camera is framed and still
   * has to be laid out for the frame it will appear in.
   */
  private frameHalfWidth = 0;
  private readonly compositionTarget = new Vector3();
  private readonly viewerPosition = new Vector3();

  constructor(
    private readonly context: GameContext,
    private readonly stageContainer: HTMLElement,
    private readonly ar: ARManager,
  ) {
    this.logger = context.logger.child('Game');
    // Permanent, not per-session: a size chosen in the menu has to still be
    // there when the world is eventually built.
    this.permanent.add(
      context.bus.on('dev:tuning-changed', (tuning) => {
        this.tuning = tuning;
        this.applyTuning();
      }),
    );
    this.assets = new AssetManager(context.logger);
    this.audio = new AudioManager(context.logger);
    this.speech = new SpeechVoice(
      context.logger,
      context.config.voice.locale,
      context.config.guide.speech,
    );
    this.music = this.resources.add(new MusicAnalyser(context.logger));
  }

  get isRunning(): boolean {
    return this.running;
  }

  /** True while an XR session is live, as opposed to the flat 3D preview. */
  get isAR(): boolean {
    return this.mode === 'ar' && this.ar.isActive;
  }

  /**
   * The 3D preview: a virtual platform, no camera feed.
   *
   * Throws if the device cannot provide a WebGL context; `App` turns that into
   * the error screen.
   */
  startPreview(content: GameContent = 'animal'): void {
    if (this.running) return;
    this.mode = 'preview';
    this.content = content;
    // Only the animal's modes are waiting for a model, so only they want the
    // placeholder standing in for one.
    this.buildWorld(() => new PreviewStage({ expectsAnimal: content === 'animal' }));
    this.updateFraming(true);
    this.beginSession();
    this.logger.info('preview session started');
  }

  /**
   * The AR session: the same animal, standing on the real floor.
   *
   * Must be called straight out of the tap that asked for it — a session is
   * only granted while the user gesture is still warm, so the request is the
   * first thing that happens here and every `await` comes after it.
   *
   * Returns the failure rather than throwing it: a refused camera is an
   * ordinary outcome that ends in the preview, not an error screen.
   */
  async startAR(content: GameContent = 'animal'): Promise<ARStartResult> {
    if (this.running) this.stop();
    this.content = content;
    // Still inside the gesture, which is the only moment the browser lets us
    // wake the audio context — and the recorded voice, which is a separate
    // permission on a separate element. The genie greets the child on a state
    // change rather than on this tap, so without this the browser refuses its
    // very first line and the whole recorded voice goes silent.
    this.audio.unlock();
    this.speech.unlock();
    this.openMicrophone(content);
    // Asked before anything listens: can the server transcribe for us, or does
    // this mode hear through the browser and its tone? Asked again on every
    // mode, not once per session, so a switch thrown on the start page takes
    // effect and a key that died overnight is noticed. Awaited here because
    // every mode below builds its ears from the answer, and it is one local
    // request — the AR session itself takes far longer.
    await chooseRecognition(this.context.logger);
    // Again, now that the answer is this mode's: the dog's noises need the
    // microphone and may only have it when the server is doing the hearing.
    this.openMicrophone(content);

    const result = await this.ar.start();
    if (!result.ok) return result;

    try {
      this.mode = 'ar';
      const { ar } = this.context.config;
      // The simulated device marks its own sessions; a real one never will, so
      // the reference room cannot leak onto a phone.
      const simulated = Reflect.get(result.session as object, 'isSimulated') === true;
      this.buildWorld(
        () => new ARStage(ar.fallbackPlacementDistance, { simulatedRoom: simulated }),
      );
      // The stage is new and the setting is not: an adult who darkened the room
      // last round would otherwise find it at full brightness again, with the
      // slider still showing the value it is no longer applying.
      if (this.stage instanceof ARStage) this.stage.setCameraDim(this.cameraDim);
      const referenceSpace = await this.renderer!.attachSession(result.session);

      // Hit testing has to start on the session, not the renderer: it is the
      // session that knows about the room.
      this.surfaces = this.resources.add(
        new HitTestManager(this.context.bus, this.context.logger),
      );
      this.surfaces.start(result.session);
      this.light = this.resources.add(new LightSense(this.context.bus, this.context.logger));
      this.light.start(result.session);
      this.placed = false;
      this.resources.addFn(() => {
        this.surfaces = undefined;
        this.light = undefined;
        this.reticle = undefined;
      });

      // **Two fingers resize the scene, the way two fingers resize a photo.**
      //
      // On the overlay root, not the canvas. The old comment here reasoned that
      // `.screen--overlay` is `pointer-events: none` so taps fall through to
      // the canvas — but they fall through to the overlay root *behind* the
      // screen, which is that element's own parent, and never reach the canvas
      // at all. In a real session they could not: with `dom-overlay` the
      // browser composites the camera, the rendered frame and this one element,
      // and the canvas is not in the page's hit testing. So the pinch was
      // listening on an element that never sees a finger, and two fingers on
      // the screen did nothing — or worse, were taken by the browser as a page
      // zoom, which is still there when the child comes back to the menu.
      const pinch = installPinchZoom(this.ar.overlayRoot ?? this.stageContainer, {
        current: () => this.sceneScale,
        // **Announced, not applied.** Calling `setSceneScale` from here reached
        // the stage and nothing else — so the scene resized under the child's
        // fingers while «حجم المشهد كله» went on showing whatever it last
        // published, and the next touch of that slider yanked the scene back to
        // the stale number. Sent on the bus, the pinch and the slider are one
        // control: the slider follows the fingers, and `Game`'s own listener
        // does the applying for all three senders alike.
        onScale: (value) => this.context.bus.emit('ar:scene-scale', { value }),
      });
      this.pinch = pinch;
      this.resources.addFn(() => {
        pinch.dispose();
        this.pinch = undefined;
      });

      // Tapping the screen moves the scene to wherever the phone is pointing —
      // unless the tap was one finger of a pinch, which fires `select` on every
      // finger that lifts. Without this the scene the child is resizing jumps
      // to wherever the phone was pointing, twice.
      // **And unless the tap was on a control.** WebXR raises `select` for a
      // press anywhere on the screen, the DOM overlay included — so every press
      // of «اضغط لتتكلم», of a clip button, of a dial, also moved the scene to
      // wherever the phone was pointing and put the dog back where it started.
      // Reported as «عند الضغط على أي زر يأخذ كأنه تتش للشاشة فيحرك المشهد»,
      // and it is also why placement looked erratic in every mode: until
      // somebody pinches, each placement re-runs the size fit, so a HUD press
      // while the phone pointed at a far floor resized the whole room.
      //
      // Two guards, because they fail in different places. `beforexrselect` is
      // the mechanism the DOM Overlay module provides for exactly this and is
      // the one to rely on; the remembered pointer covers a browser that does
      // not raise it, at the cost of one property.
      const overlay = this.ar.overlayRoot;
      let pressedAControl = false;
      const onPointerDown = (event: Event): void => {
        pressedAControl = isInterfaceTarget(event.target);
      };
      const onBeforeSelect = (event: Event): void => {
        if (isInterfaceTarget(event.target)) event.preventDefault();
      };
      if (overlay) {
        overlay.addEventListener('pointerdown', onPointerDown, true);
        overlay.addEventListener('beforexrselect', onBeforeSelect);
        this.resources.addFn(() => {
          overlay.removeEventListener('pointerdown', onPointerDown, true);
          overlay.removeEventListener('beforexrselect', onBeforeSelect);
        });
      }

      const onSelect = (): void => {
        if (this.pinch?.isPinching) return;
        if (pressedAControl) {
          pressedAControl = false;
          return;
        }
        this.moveToSurface();
      };
      result.session.addEventListener('select', onSelect);
      this.resources.addFn(() => result.session.removeEventListener('select', onSelect));
      if (this.stage instanceof ARStage) {
        this.reticle = this.resources.add(new Reticle());
        this.stage.scene.add(this.reticle.object3D);
      }
      // Remembered because the party's floor-only rule depends on it: without a
      // floor-relative origin, heights mean nothing and the rule must be skipped
      // rather than trusted.
      this.hasFloorOrigin = referenceSpace === 'local-floor';
      if (!this.hasFloorOrigin && this.stage instanceof ARStage) {
        // No floor from the device: assume one under the child's hand.
        this.logger.warn('no floor-relative space; assuming an eye height');
        this.stage.setFloorOffset(ar.assumedEyeHeight);
      }
      // The clock is already three's; attaching the session is what moves it
      // from the page's rhythm to the compositor's, inside three.
      this.beginSession();
      this.logger.info('AR session started');
      return result;
    } catch (error) {
      this.logger.error('could not bind the AR session to the renderer', error);
      // Silently: this path is about to return a failure, which `App` answers
      // with the flat 3D preview. An announced end would arrive a task later
      // and tear that preview down again.
      //
      // And before the teardown, not after: three.js may already be listening
      // for this session's end, and needs its renderer alive to clean up.
      await this.ar.end({ announce: false });
      this.teardown();
      // The reason is carried into the message on purpose: this failure happens
      // on a phone, where nobody can open a console, and a bare "it did not
      // work" costs a whole round trip to diagnose.
      return {
        ok: false,
        failure: ARStartFailure.Failed,
        message: `تعذّر تشغيل الواقع المعزّز (${describeCause(error)}).`,
      };
    }
  }

  /**
   * Asks the browser to close the session and returns.
   *
   * The world keeps rendering until the `ar:session-ended` fact comes back and
   * `App` calls `stop()`; tearing the renderer down first would pull the
   * framebuffer out from under a session that is still alive.
   */
  async endAR(): Promise<void> {
    await this.ar.end();
  }

  stop(): void {
    if (!this.running) return;
    this.running = false;
    this.context.ticker.stop();
    // Off the renderer's loop before the renderer is destroyed.
    this.context.ticker.setScheduler(windowScheduler);
    if (this.mode === 'ar') void this.ar.end();
    this.teardown();
    this.speech.cancel();
    // The two standing facts stop standing: whatever this mode said about
    // hearing was about *its* recogniser, which has just been disposed. A mode
    // that opens without one of its own must not inherit the last one's chip.
    this.context.bus.forget('voice:listening-changed', 'voice:availability', 'guide:phase');
    this.barks = [];
    this.mode = 'preview';
    this.logger.info('session stopped');
  }

  dispose(): void {
    this.stop();
    this.permanent.dispose();
    this.assets.dispose();
    this.audio.dispose();
    this.speech.dispose();
  }

  /**
   * Renderer plus stage, built together: neither is useful alone, and a
   * half-built world must never be left behind for the next start.
   */
  private buildWorld(createStage: () => Stage): void {
    this.resources = new DisposableStore();
    try {
      this.renderer = this.resources.add(new WorldRenderer(this.stageContainer, this.context));
      this.stage = this.resources.add(createStage());
      // The stage is new and the size is not. Same reason as the dimmer: an
      // adult who sized the scene to their desk last round should not find it
      // back at the designed size with the slider still showing what it is no
      // longer applying.
      this.fittedScale = DEFAULT_SCENE_SCALE;
      this.sceneScale =
        this.chosenScale.get(this.sceneKind) ?? readSceneScale(undefined, this.sceneKind);
      this.stage.setSceneScale(this.sceneScale);
      // For the sizing panel, whose slider would otherwise go on showing the
      // size of the mode before this one.
      this.context.bus.emit('ar:scene-scale', { value: this.sceneScale, guess: true });
      // three.js's own loop drives both modes. It is installed by the renderer
      // before any session exists, which is what lets three swap the clock from
      // the page's to the session's when AR starts — see RendererFrameScheduler.
      this.context.ticker.setScheduler(this.renderer.frameScheduler);
    } catch (error) {
      this.teardown();
      this.logger.error('failed to start the 3D world', error);
      throw error;
    }
  }

  /** Everything both modes do once their world exists. */
  private beginSession(): void {
    const monitor = new PerformanceMonitor((sample) => {
      this.context.bus.emit('perf:sample', sample);
      // The same numbers the HUD shows, put to work: a phone that cannot hold
      // the frame rate is drawing more pixels than it can afford.
      this.renderer?.reportFrameRate(sample.fps, PERF_WINDOW_SECONDS);
    });
    this.resources.add(this.context.ticker.add((frame) => this.update(frame, monitor)));
    this.resources.add(
      this.context.bus.on('ui:clip-requested', ({ clip }) => this.playClip(clip as AnimalClip)),
    );
    this.resources.add(
      // Through exactly the same door as a spoken order, so a button and a
      // word are the same event to everything downstream — the lesson included,
      // which is how a child who cannot be heard still gets taught.
      this.context.bus.on('ui:command-requested', ({ action }) =>
        this.runCommand(action as CommandAction, action),
      ),
    );
    this.resources.add(
      this.context.bus.on('ui:scrub-requested', ({ seconds }) => this.animator?.scrub(seconds)),
    );
    this.resources.add(this.context.bus.on('ui:intro-requested', () => this.playIntro()));
    this.resources.add(
      this.context.bus.on('ar:scene-scale', ({ value, guess }) =>
        this.setSceneScale(value, guess !== true),
      ),
    );
    this.resources.add(
      this.context.bus.on('ar:scene-refit', () =>
        this.context.bus.emit('ar:scene-scale', { value: this.fittedScale, guess: true }),
      ),
    );
    this.resources.add(
      this.context.bus.on('ar:dim', ({ value }) => {
        this.cameraDim = Math.min(1, Math.max(0, value));
        // Only AR has a camera to darken; the preview stage has a room of its
        // own and dimming it would be dimming a backdrop, not a photograph.
        if (this.stage instanceof ARStage) this.stage.setCameraDim(this.cameraDim);
      }),
    );
    this.resources.add(
      this.context.bus.on('audio:sensitivity', ({ value }) => {
        // Held for the frame path and written through for the next session.
        // Both: a setting that only lasts the round has to be found again every
        // round, and a room's noise does not change between them.
        // Applied, not stored: the dial that was turned already wrote it, and a
        // second owner of the same key is a second thing that can disagree.
        this.sensitivity = Math.min(1, Math.max(0, value));
      }),
    );
    this.resources.add(
      this.context.bus.on('ui:intro-answered', ({ letter }) => this.guessTheLetter(letter)),
    );
    this.resources.add(
      this.context.bus.on('ui:studio-ready', () => {
        this.studio?.republish();
        this.english?.republish();
      }),
    );
    this.resources.add(
      this.context.bus.on('ar:light-changed', ({ intensity, direction }) => {
        this.studio?.setRoomLight(intensity);
        this.party?.setRoomLight(intensity);
        this.english?.setRoomLight(intensity);
        // And the shadow moves to where that light would actually throw it.
        // Directly underneath is the one arrangement a real light almost never
        // produces, and it is what the eye uses to decide a thing has been
        // pasted onto the picture rather than put in the room.
        if (this.stage instanceof ARStage) this.stage.lightFrom(direction, AR_STUDIO_RISE);
      }),
    );
    this.resources.add(
      this.context.bus.on('ui:choice-made', ({ id }) => {
        const drawable = getDrawable(id);
        if (drawable) this.studio?.choose(drawable);
      }),
    );

    this.running = true;
    this.sessionGeneration++;
    this.context.ticker.start();
    this.audio.unlock();
    this.speech.unlock();
    this.openMicrophone(this.content);

    if (this.content === 'party') {
      this.openParty();
      return;
    }
    if (this.content === 'english' || this.content === 'arabic') {
      this.openQuiz();
      return;
    }
    if (this.content === 'animal') this.startAnimalCommands();
    if (this.content === 'studio') {
      this.openStudio();
      return;
    }
    // Rendering starts immediately; the animal arrives when it arrives.
    void this.loadAnimal(DEFAULT_ANIMAL_ID);
  }

  private teardown(): void {
    this.sessionGeneration++;
    // Flushed rather than dropped: a size set a moment before leaving the mode
    // is exactly the size that has to be there on coming back.
    if (this.sceneScaleWrite !== undefined) {
      clearTimeout(this.sceneScaleWrite);
      this.sceneScaleWrite = undefined;
      writeSceneScale(this.sceneScale, undefined, this.sceneKind);
    }
    // The letters this mode was drawing are of no use to the next one.
    clearGlyphStencils();
    this.music.pause();
    this.party = undefined;
    this.english = undefined;
    this.watcher?.stop();
    this.watcher = undefined;
    this.turns = undefined;
    this.room?.dispose();
    this.room = undefined;
    this.resources.dispose();
    this.renderer = undefined;
    this.stage = undefined;
    this.animator = undefined;
    this.jaw = undefined;
    this.gait = undefined;
    this.windBuffet = undefined;
    this.standingUpFor = undefined;
    this.intro = undefined;
    this.studio = undefined;
    this.animal = undefined;
    this.animalScaler = undefined;
    this.tracking = false;
    this.framedAspect = 0;
    this.frameHalfWidth = 0;

    // Placement and "has it spoken yet" belong to a session, not to the game.
    // Left standing, a second visit to any mode believes it is already placed
    // and already talking: the scene never moves to the surface the child taps
    // and the guide never says its first line.
    this.placed = false;
    this.placementRequested = false;
    this.hasFloorOrigin = false;
    this.studioTalking = false;
    this.englishAsking = false;
    this.animalIntroduced = false;
    this.lesson = undefined;
    this.motion = undefined;
    this.following = false;
    this.fetchLeg = undefined;
    this.barkOnArrival = false;
    this.animalEars = undefined;
    // Per session: a press belongs to the dog that was on the table when it
    // was made.
    this.animalAsked = false;
    this.animalTalking = false;
    this.talkingFor = 0;
  }

  /**
   * Loading is deliberately non-blocking and failure-tolerant: the stage shows
   * its placeholder until the model is ready, and keeps showing it if the model
   * never arrives.
   */
  private async loadAnimal(animalId: string): Promise<void> {
    // Which session asked for this. Compared again after the download, because
    // "is a session running?" is not the question — a child who leaves the dog
    // for the English quiz while its model is still downloading starts a new
    // session, and the old guard passed happily and dropped a dog into the
    // middle of the lesson.
    const session = this.sessionGeneration;
    const definition = getAnimalDefinition(animalId);
    if (!definition?.available) {
      this.logger.warn(`animal "${animalId}" has no assets yet`);
      return;
    }

    this.definition = definition;
    const { bus } = this.context;
    void this.audio.preload(soundPaths(definition, AnimalSound.Bark));

    try {
      const model = await this.assets.loadModel(definition.modelPath, ({ ratio }) =>
        bus.emit('assets:progress', { animalId, ratio }),
      );

      // The session may have been stopped — or replaced by a different one —
      // while the model was downloading.
      if (!this.running || !this.stage || this.sessionGeneration !== session) return;

      const prepared = prepareModel(model.scene, {
        heightMeters: definition.heightMeters,
        ...(definition.yawOffsetDegrees !== undefined
          ? { yawOffsetDegrees: definition.yawOffsetDegrees }
          : {}),
      });
      this.logger.info('model prepared', prepared);

      this.animal = model.scene;
      this.motion = new DogMotion();
      this.animalScaler = new Group();
      this.animalScaler.add(model.scene);
      // Hidden in AR until the child puts it somewhere, exactly as the studio
      // and the quizzes are. It was not, and `revealStudio` has been setting
      // `visible = true` on something already visible ever since: the dog
      // simply appeared, hanging wherever the session's origin happened to
      // be, before anyone had chosen a surface. A thing that arrives *on* the
      // table is magic; one that is already floating there and then jumps to
      // the table when tapped is a bug.
      this.animalScaler.visible = this.mode !== 'ar';
      this.stage.showAnimal(this.animalScaler);
      // Whatever the panel asked for before this existed.
      this.applyTuning();
      this.animator = this.resources.add(
        new AnimalAnimator(model.scene, model.animations, definition.clips, this.context.logger),
      );
      this.animator.play(AnimalClip.Idle);

      if (definition.jaw) {
        this.jaw = new JawGesture(model.scene, definition.jaw, this.context.logger);
      }
      if (definition.gait) {
        this.gait = new GaitGesture(model.scene, definition.gait, this.context.logger);
      }
      // Needs no definition: it leans the root, which every model has, rather
      // than a named bone that only some rigs carry.
      this.windBuffet = new WindBuffet(model.scene);

      bus.emit('assets:ready', {
        animalId,
        actions: [...this.animator.available, ...(this.canBark() ? [AnimalClip.Bark] : [])],
        timelineDuration: this.animator.timelineDuration,
      });

      // The dust show can only condense into the animal once it exists — and
      // in AR, not until there is a floor to condense it onto. Greeting an
      // empty room means the child arrives after the welcome is over, which
      // is the same rule the genie's own greeting already follows.
      if (this.mode !== 'ar') {
        // The lesson follows from the show's own `onFinished`, on every
        // platform: the dog cannot be talked to before it is there.
        this.playIntro();
      } else if (this.placed) {
        // **The dog is late to its own scene.**
        //
        // This is the fault behind «المشهد لا يظهر», and it is the cost of
        // hiding the dog until a surface is chosen: on a phone the tap almost
        // always beats the download. `revealStudio` ran at that tap, found no
        // dog to show and showed nothing — then this load finished and set
        // `visible = false` on it, because the mode is AR. A blank room, with
        // no dust, no greeting, and nothing anywhere to say why.
        //
        // So a dog that arrives after its floor reveals itself. `revealStudio`
        // is written to be safe to call twice. Turned to the child first, which
        // the tap would have done had he been there for it.
        this.setTheDogRight();
        this.revealStudio();
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.logger.error(`could not load "${animalId}"`, error);
      bus.emit('assets:failed', { animalId, message });
      bus.emit('app:notice', { message: 'تعذّر تحميل الكلب — سيظهر شكل مؤقّت.', tone: 'warn' });
    }
  }

  private playClip(clip: AnimalClip): void {
    // Barking is not a timeline clip on this model: it is a sound plus a
    // generated jaw movement, performed on top of whatever pose is held.
    if (clip === AnimalClip.Bark) {
      this.bark();
      return;
    }
    // Tricks play once and hold their final pose (the dog stays sitting).
    // Automatically settling back into Idle afterwards is phase 5's job.
    this.animator?.play(clip, { loop: isLoopingClip(clip) });
  }

  /**
   * "Woof woof" — a real dog almost never barks once, and a single bark reads as
   * a sound effect rather than an animal. The burst is scheduled on the audio
   * clock, and the jaw follows each bark by itself because it tracks loudness.
   */
  private bark(): void {
    if (!this.definition) return;
    const paths = soundPaths(this.definition, AnimalSound.Bark);
    if (paths.length === 0) return;

    const pattern = this.definition.barkPattern ?? { count: 2, gapSeconds: 0.26 };
    this.audio.unlock();

    let played = 0;
    let delay = 0;
    for (let i = 0; i < pattern.count; i++) {
      const path = paths[Math.floor(Math.random() * paths.length)] as string;
      const playback = this.audio.play(path, {
        // Pitch scatter plus a slightly softer second bark: the same sample
        // twice at the same pitch sounds like a machine, not an animal.
        pitchVariation: 0.08,
        volume: i === 0 ? 1 : 0.88,
        delaySeconds: delay,
        analyse: true,
      });
      if (playback) {
        this.barks.push(playback);
        played += 1;
      }
      delay += pattern.gapSeconds + (Math.random() * 0.08 - 0.04);
    }

    // Silent device or blocked audio: fall back to the timed mouth movement so
    // the dog still visibly barks.
    if (played === 0) this.jaw?.trigger(pattern.count);
  }

  /**
   * The opening show: dust gathers, draws the animal's first letter, spells its
   * name, then pours itself into the animal's silhouette and hands over.
   *
   * The model is hidden while the dust holds its shape, so the swap happens
   * behind a cloud that already looks like a dog.
   */
  private playIntro(): void {
    if (!this.stage || !this.animal || !this.definition) return;

    if (!this.intro) {
      this.intro = this.resources.add(
        new IntroShow(this.context.logger, {
          // **The flag was being applied twice, and the second one was wrong.**
          // `config.guide.speech` gates the *device's* synthesiser, for lines a
          // language model invented and nobody recorded — it says so where it
          // is declared, and `SpeechVoice` is handed it for exactly that. Used
          // here as well it withheld the whole voice, recordings included, so
          // the genie met the dog in silence while saying the same five lines
          // he says out loud in the quiz. All five are in the bank.
          //
          // Reported as «العب مع الكلب لا زال المساعد لا ينطق». Pass it always
          // and let SpeechVoice choose: a recording if it has one, the device
          // if the adult allowed it, and otherwise a pause of the right length
          // so his mouth still moves for a line that is only on screen.
          speak: (text: string, callbacks: { onStart(): void; onEnd(): void }) =>
            this.speech.speak(text, callbacks),
          onLine: (line) => this.context.bus.emit('guide:line', line),
        }),
      );
      this.intro.setPixelRatio(
        Math.min(window.devicePixelRatio, this.context.config.rendering.maxPixelRatio),
      );
      this.stage.scene.add(this.intro.object3D);
      this.applyTuning();
    }

    this.stageIntro();

    const letter = introLetterOf(this.definition);
    const word = introWordOf(this.definition);
    const animal = this.animal;

    animal.visible = false;
    this.context.bus.emit('guide:intro-started', { letter, word });
    this.intro.play({
      letter,
      word,
      target: animal,
      // **The question waits for an answer now.** It used to ask «ما هذا
      // الحرف؟» and congratulate the child three and a half seconds later
      // whichever way, having heard nothing — a question that answers itself,
      // which teaches a child that answering is optional. Asked for directly:
      // «يقول احزر ما هذا الحرف… وعندما احزر الحرف يبتهج».
      onAsked: (asked) => this.askTheLetter(asked),
      onReveal: () => {
        animal.visible = true;
        // **And he says something.** He used to walk out of the dust in total
        // silence while the genie talked about him, which is how a prop
        // arrives, not how an animal does. The bark is the first thing a child
        // gets from the dog that is the dog's own — everything before it is the
        // genie describing him. Asked for as «أريد للكلب أن ينبح ويتفاعل مع
        // الطفل ليبين أنه حي».
        this.bark();
      },
      onFinished: () => {
        this.context.bus.emit('guide:intro-finished', {});
        // **And only now the lesson.** It used to start at the same instant
        // the show did, so the genie's introduction and the dog's first lesson
        // talked over each other from the first second — and both of them
        // taught «اجلس».
        if (this.content === 'animal' && !this.animalIntroduced) {
          this.animalIntroduced = true;
          this.beginAnimalLesson();
        }
      },
    });
  }

  /**
   * Holds the show at the question and gives the child a way to answer it.
   *
   * Two ways, deliberately. Out loud is the one the mode is about, and tiles
   * are the one that always works: a refused microphone or a word the engine
   * will not take would otherwise leave a child in front of a question with the
   * animal locked behind it.
   *
   * And it gives up. Thirty seconds and the genie answers its own question
   * rather than leaving a four-year-old stuck at a gate — the introduction is
   * a welcome, not an examination.
   */
  private askTheLetter(letter: string): void {
    const choices = letterChoices(letter);
    this.introLetter = letter;
    this.introOffer = choices;
    this.context.bus.emit('guide:intro-asked', { letter, choices });
    this.listenToChild();
    const giveUp = setTimeout(() => this.answerTheLetter(letter), INTRO_PATIENCE_SECONDS * 1000);
    this.introGiveUp = giveUp;
    this.resources.addFn(() => clearTimeout(giveUp));
  }

  /** The letter was named. The genie rejoices and the animal arrives. */
  private answerTheLetter(letter: string): void {
    if (!this.intro?.isAsking) return;
    if (this.introGiveUp) clearTimeout(this.introGiveUp);
    this.introGiveUp = undefined;
    // An empty row closes the question, the same way an empty offer closes the
    // genie's in the studio: the tiles go, rather than going grey. A greyed
    // tile still invites the press it is about to refuse.
    this.context.bus.emit('guide:intro-asked', { letter, choices: [] });
    this.intro.answer();
  }

  /**
   * A tile was pressed, or a letter was named out loud.
   *
   * A wrong one asks again rather than saying so. «لا» to a four-year-old at
   * the gate of a mode is a reason to stop pressing; the question coming back
   * is a reason to look at the letter again, and nothing is lost by guessing.
   */
  private guessTheLetter(guess: string): void {
    const asked = this.introLetter;
    if (!asked || !this.intro?.isAsking) return;
    if (guess === asked) {
      this.answerTheLetter(asked);
      return;
    }
    this.sayToChild(INTRO_LINES.ask);
  }

  /** The same guess, arriving as speech. Every reading, not just the top one. */
  private answerTheLetterAloud(readings: readonly string[], transcript: string): void {
    const asked = this.introLetter;
    if (!asked) return;
    const choices = this.introOffer.length > 0 ? this.introOffer : [asked];
    for (const reading of readings.length > 0 ? readings : [transcript]) {
      const heard = hearLetter(reading, choices, ARABIC_LETTERS);
      if (heard) {
        this.guessTheLetter(heard);
        return;
      }
    }
  }

  /**
   * Applies the development tuning panel's sizes.
   *
   * Everything here is a multiple of the configured value, so a panel that is
   * never mounted changes nothing, and the numbers it produces can be copied
   * straight back into `config/animals.ts` and the effect classes.
   */
  /**
   * Sets how big the whole scene stands, and remembers it if somebody chose it.
   *
   * The one place the three senders meet — the sizing slider, the pinch and
   * the automatic fit. Written to whichever stage is up, which is what makes it
   * live in every mode: nothing is rebuilt and no mode is told.
   *
   * A guess is applied and forgotten. Written down like the other two, the size
   * one desk happened to need was the size the next mode opened at.
   */
  private setSceneScale(value: number, byHand = true): void {
    this.sceneScale = clampSceneScale(value);
    this.stage?.setSceneScale(this.sceneScale);

    if (this.sceneScaleWrite !== undefined) clearTimeout(this.sceneScaleWrite);
    this.sceneScaleWrite = undefined;
    const kind = this.sceneKind;
    if (!byHand) {
      this.chosenScale.delete(kind);
      return;
    }
    this.chosenScale.set(kind, this.sceneScale);

    // **Applied now, stored in a moment.** A pinch reports every pointer move,
    // which on a phone is sixty to a hundred and twenty times a second, and
    // `localStorage.setItem` is synchronous — writing on each one would put a
    // disk write inside the gesture and make the one thing that has to feel
    // smooth the one thing that stutters. The scene follows the fingers with
    // nothing in the way; the setting catches up once they stop.
    this.sceneScaleWrite = setTimeout(() => {
      this.sceneScaleWrite = undefined;
      writeSceneScale(this.sceneScale, undefined, kind);
    }, SCENE_SCALE_WRITE_DELAY_MS);
  }

  /** Whose size is being set: the dog is fitted differently from the rest. */
  private get sceneKind(): SceneKind {
    return this.content === 'animal' ? 'dog' : 'letters';
  }

  private applyTuning(): void {
    this.animalScaler?.scale.setScalar(this.tuning.animal);
    this.intro?.setTuning(this.tuning);
    // **The scene's own size is deliberately not here.** It used to be, written
    // on the drawing studio's group — which is why «حجم المشهد كله» moved the
    // drawing and nothing else: not the dog, not either letter quiz, not the
    // party. It lives on the stage now, where it reaches every mode.
    //
    // And it is not re-applied from here, because this method runs on far more
    // than a slider: on every model that finishes loading, for one. A pinch
    // followed by a model arriving would have snapped the scene back to
    // whatever the panel last published, with no slider having moved. The size
    // has exactly one owner — `setSceneScale` — and three senders that reach
    // it directly through `ar:scene-scale`.
    this.studio?.setTuning(this.tuning);
    // **The quiz takes the same nine the studio does.** It used to take one —
    // the glow — on the reasoning that every size in it was fixed. It was not:
    // it owns the same guide, dust and gem, so nine of the panel's rows moved
    // something in «ارسم لي» and nothing in either letter quiz, which is the
    // mode a child is in the longest and the one where the sizes most need
    // judging. «في قائمة الأحجام أغلبها لا يعمل.»
    this.english?.setTuning(this.tuning);
    // The party has its own two dials, and no share of the studio's: a dance
    // floor on a carpet and a genie on a desk are not one composition.
    this.party?.setScale(this.tuning.stage, this.tuning.partyGuide);
  }

  /**
   * Opens the music party: the floor, the genie on it, and the notes.
   *
   * Like the studio it needs no assets and no network, and like the studio it
   * waits in AR until the child has put it somewhere — a dance floor hovering
   * in an unplaced void is not a dance floor.
   */
  private openParty(): void {
    if (!this.stage) return;

    const party = new PartySession(this.context.logger, {
      // The genie's own words, through the same event the studio uses — so the
      // HUD, the recorded voice and the mouth animation all work unchanged.
      onLine: (text) => {
        this.context.bus.emit('guide:line', { text, expression: 'happy' });
        this.speech.speak(text);
      },
    });
    this.party = this.resources.add(party);
    party.setPixelRatio();
    this.stage.scene.add(party.object3D);
    party.object3D.visible = this.mode !== 'ar';
    this.stageShow(party.object3D, () => undefined);
    party.setScale(this.tuning.stage, this.tuning.partyGuide);
    if (this.mode !== 'ar') party.start();
  }

  /**
   * Opens the English quiz.
   *
   * Built on the studio's parts — the same genie, the same dust, the same
   * stone — because it is the same lesson approached from the other side, and
   * a child who has learned what the dust means in one mode should not have to
   * learn it again in the other.
   */
  private openQuiz(): void {
    if (!this.stage) return;

    // Which alphabet, and nothing else about the mode, is what differs.
    const alphabet =
      this.content === 'arabic'
        ? { letters: ARABIC_LETTERS, lines: ARABIC_LINES }
        : { letters: ENGLISH_QUIZ.letters, lines: ENGLISH_LINES };

    const quiz = new LetterQuizSession(this.context.logger, alphabet, {
      onLine: (text) => this.context.bus.emit('guide:line', { text, expression: 'happy' }),
      // Given rather than spoken directly, so the mouth is driven by the sound
      // itself: `SpeechVoice` decides per line whether it has a recording, may
      // fall back to the device, or should stay silent and let the text carry
      // it — and calls back either way.
      // Wrapped so the microphone knows. The guide's recorded voice comes out
      // of the same phone the microphone is on, and it says the answer aloud —
      // «أحسنت! هذا حرف جيم». A microphone left open hears the game answer its
      // own question, and the child never gets a turn.
      speak: (text, callbacks) =>
        this.speech.speak(text, {
          onStart: () => {
            this.voice?.setTalking(true);
            callbacks.onStart();
          },
          onEnd: () => {
            this.voice?.setTalking(false);
            callbacks.onEnd();
          },
        }),
      onChoices: (letters) => {
        this.context.bus.emit('quiz:choices', { letters });
        this.voice?.setChoices(letters);
      },
      // The HUD shows the shout and clap buttons only once there is something
      // to shout at, and the phase is how it knows.
      onPhase: (phase) => {
        // **The recogniser lets go first.** Reversed, the effects ask the
        // browser for a microphone that speech recognition is still holding,
        // and on Android that call does not fail loudly — it hands back a
        // stream that reads silence. Every effect was dead for that reason,
        // and nothing anywhere said so.
        this.voice?.setPhase(phase);
        this.context.bus.emit('guide:phase', { phase });
      },
    });
    this.english = this.resources.add(quiz);
    quiz.setPixelRatio(
      Math.min(window.devicePixelRatio, this.context.config.rendering.maxPixelRatio),
    );
    this.stage.scene.add(quiz.object3D);
    quiz.object3D.visible = this.mode !== 'ar';
    this.stageShow(quiz.object3D, (halfWidth) => quiz.layout(halfWidth));
    quiz.object3D.scale.setScalar(this.tuning.scene);

    // **Listened to in the language of the letters, not of the lesson.**
    // The guide teaches in Arabic either way, but the child saying a letter's
    // name is saying an English word — "jay", "bee" — and an Arabic engine
    // transliterating foreign phonemes is guessing. It guessed wrong often
    // enough that J and B were simply unanswerable out loud.
    this.startVoiceAnswering(
      alphabet.letters,
      this.content === 'arabic' ? this.context.config.voice.locale : 'en-US',
      // **And back to Arabic if the phone has no English.** Asking for `en-US`
      // on a phone set up in Arabic is answered with `language-not-supported`,
      // which killed the session the moment the chip was pressed. The English
      // letters carry the Arabic spelling of every name — «بي», «سي», «جاي» —
      // so a fallback round is a mode that works rather than a mode with no
      // voice in it. Nothing to fall back *to* in the Arabic lesson, which is
      // already in the phone's own language.
      this.content === 'arabic' ? undefined : this.context.config.voice.locale,
    );

    this.resources.add(
      this.context.bus.on('quiz:answered', ({ letter }) => this.english?.answer(letter)),
    );
    this.resources.add(
      this.context.bus.on('quiz:next-requested', () => this.english?.next()),
    );
    // The same two events the studio listens to, and the same two the
    // microphone will emit when voice lands.
    this.resources.add(
      this.context.bus.on('audio:level', ({ volume }) => this.english?.setExcitement(volume)),
    );
    this.resources.add(
      this.context.bus.on('audio:beat', ({ intensity }) => this.english?.celebrate(intensity)),
    );
    this.resources.add(
      this.context.bus.on('audio:blow', ({ strength }) => this.english?.setBreath(strength)),
    );
    this.resources.add(this.context.bus.on('audio:tongue', () => this.english?.twirl()));
    this.resources.add(
      this.context.bus.on('audio:whistle', ({ strength }) => this.english?.setWhistle(strength)),
    );
    if (this.mode !== 'ar') quiz.start();
  }

  /**
   * Lets the child answer the letter quiz by saying it.
   *
   * Built here rather than inside the session because the session is about
   * running a lesson and knows nothing about microphones — the same reason it
   * is handed a `speak` callback rather than owning a voice.
   *
   * Degrades to nothing at all. A browser with no recognition, or a refused
   * microphone, leaves the four buttons exactly as they were: speaking is a
   * second way to answer, never the only one.
   */
  private startVoiceAnswering(
    letters: readonly HearableLetter[],
    locale: string,
    fallbackLocale?: string,
  ): void {
    const recognizer = createRecognizer(this.context.logger, {
      locale,
      ...(fallbackLocale ? { fallbackLocale } : {}),
      interimResults: this.context.config.voice.interimResults,
      autoRestart: this.context.config.voice.autoRestart,
      // **A standing question is not an empty room.** The low default is for
      // the dog, which waits on a child who may have left; here somebody has
      // just been asked something and is entitled to think about it. The
      // question ends by itself, so the chiming is bounded either way — and
      // the alternative is ears that close while the four letters are still
      // on the table, which is the mode simply not working.
      silenceBudget: this.context.config.voice.questionSilenceBudget,
    });
    if (!recognizer.isSupported) {
      recognizer.dispose();
      this.context.bus.emit('voice:availability', { available: false });
      return;
    }

    // The rounds that end in silence, which `VoiceAnswering` never sees: the
    // recogniser swallows `no-speech` to keep it off the screen, and that is
    // right for the child and wrong for whoever is holding the phone trying to
    // work out why it is deaf.
    this.resources.add(
      recognizer.onRound?.((code) => this.context.bus.emit('voice:round', { code })) ?? {
        dispose: () => undefined,
      },
    );

    const voice = new VoiceAnswering(this.context.logger, recognizer, {
      alphabet: letters,
      onAnswer: (letter) => this.context.bus.emit('quiz:answered', { letter }),
      onNotUnderstood: (said) => this.answerAnyway(said),
      // Shown on screen as it arrives. Without it a child who speaks and gets
      // nothing cannot tell whether the game is deaf, mishearing, or simply
      // not listening yet — and neither can the adult trying to help them.
      onHeard: (transcript, isFinal) =>
        this.context.bus.emit('voice:partial', { transcript, isFinal }),
      onListeningChanged: (listening) => this.reportListening(recognizer, listening),
      onError: (code) => {
        this.context.bus.emit('voice:error', { code, message: code });
        if (!voice.isAvailable) this.context.bus.emit('voice:availability', { available: false });
      },
    });
    this.voice = voice;
    this.replies = this.context.config.ai.enabled
      ? new ClaudeReplies(this.context.logger, {
          proxyUrl: this.context.config.ai.proxyUrl,
          timeoutMs: this.context.config.ai.timeoutMs,
        })
      : undefined;
    this.resources.addFn(() => {
      this.replies = undefined;
    });
    // The chip's tap. A question can stand for longer than the ears stay open
    // — they let go after about ten seconds of silence now, so as not to chime
    // at a child who is thinking — and this is the way back to it.
    this.resources.add(this.context.bus.on('ui:listen-again', () => voice.listenAgain()));
    this.resources.addFn(() => {
      voice.dispose();
      recognizer.dispose();
      this.voice = undefined;
    });
    this.context.bus.emit('voice:availability', { available: true });
    // **The chip, from the moment the mode knows it can hear.** It used to
    // appear at the first listening state, which on the press-to-talk path
    // never arrives: nothing opens the ears until the chip is pressed, and the
    // chip was not on screen to press.
    this.reportListening(recognizer, false);
  }

  /**
   * Tells the HUD whether the game is hearing, and whether it will go on
   * hearing without being asked.
   *
   * One place, because the three modes emit it from three different callbacks
   * and the second half of the fact — `reopens` — is read from the recogniser
   * that is actually in use. A mode that forgot it would put «اضغط وتكلّم» in
   * front of a child whose ears never closed.
   */
  private reportListening(ears: SpeechRecognizer, listening: boolean): void {
    this.context.bus.emit('voice:listening-changed', {
      listening,
      reopens: !(ears.chimes ?? true),
    });
  }

  /**
   * Opens the microphone for the shout and the clap, and only then.
   *
   * The two users of the microphone are kept strictly apart in **time**, which
   * is what makes having both possible at all: recognition listens while the
   * question stands, these effects listen once it is answered, and the quiz is
   * never in both phases at once. Two things capturing one microphone
   * simultaneously is undefined on Android and sounds exactly like a bug.
   *
   * Nothing here can fail in a way the child notices. A refused microphone
   * leaves the two buttons doing what they already did.
   */
  /**
   * Turns what the microphone hears into events, and touches nothing else.
   *
   * A method of its own rather than a block inside the frame loop, because it
   * briefly was one and an early `return` in it skipped the rest of the frame
   * — the animation mixer, the jaw, and the render. For as long as a question
   * stood with the microphone open, the picture simply froze. Out here the
   * same mistake costs a frame of sound and nothing else.
   */
  /**
   * Shows the board sending what it sends.
   *
   * **Why this is on screen at all.** Both sources end in the same four
   * booleans, so from the outside a board and an FFT are indistinguishable and
   * the project's central claim — that the *board* understands the effects and
   * the microphone only converts — has to be taken on trust. A monitor showing
   * the board's own protocol, `R <level> <zcr> <peak>`, is the claim made
   * checkable: it is there when the arithmetic is the board's and absent when
   * it is not.
   *
   * **Throttled on purpose.** The board speaks 50 times a second. A panel
   * repainted every reading is a blur, and 50 events a second through the bus
   * is real work for nothing; eight a second reads as a stream and costs
   * nothing.
   */
  /**
   * Puts the simulated board behind the microphone the game is already using.
   *
   * **It borrows and never owns.** The watcher is handed the live `MicLevel`
   * and never starts, releases or disposes it — that belongs to the game and
   * to the handover with the speech recogniser. A watcher that closed the
   * device would take the microphone out from under the round it is decorating.
   */
  private watchTheBoard(room: RoomSense): void {
    const samples = room as unknown as Partial<SampleSource>;
    // Only a microphone can be watched: a board over USB reports its own lines
    // and has nothing for the sketch's arithmetic to chew on.
    if (typeof samples.rawWindow !== 'function') return;
    this.watcher ??= new BoardWatcher(samples as SampleSource);
    this.watcher.start();
  }

  private publishBoardLines(room: RoomSense): void {
    // The watcher's lines first: on this path the room is the phone's
    // microphone and has no monitor of its own, and the board is the thing
    // being shown.
    const monitor = this.watcher?.monitor ?? room.monitor;
    if (!monitor) return;

    const now = performance.now();
    if (now - this.boardShownAt < BOARD_MONITOR_PERIOD) return;
    this.boardShownAt = now;

    this.context.bus.emit('board:reading', monitor);
  }

  private publishRoomSound(): void {
    const room = this.room;
    const talking = (this.english ?? this.studio)?.isTalking === true;
    if (!room?.isOpen) {
      this.players.hear(undefined, talking, performance.now());
      return;
    }
    this.publishBoardLines(room);
    // Whichever of the two modes is running. They are different sessions with
    // different phase names, but the question asked of them is the same one:
    // is there a shape on the table to play with yet?
    const playable = this.english
      ? ['correct', 'word', 'ready'].includes(this.english.currentPhase)
      : this.studio
        ? ['drawing', 'holding', 'admiring'].includes(this.studio.currentPhase)
        : // The dog has no phases: a child may whistle at it whenever they
          // like, which is the whole character of the mode. `answerNoises`
          // handles the mode's own question, which is whether the dog is busy.
          this.content === 'animal'
          ? true
          : undefined;
    if (playable === undefined) return;

    // **Everything the room produces passes the adult's gate first.** One
    // place, deliberately: the level that swells the letter, the blow that
    // hides it and the three noises the dog answers all come through here, and
    // a gate applied to some of them would be a setting that half works.
    const sound = gate(room.read(), this.sensitivity, this.gated);

    if (this.content === 'animal') {
      // The meter, so a parent can see the microphone is alive, and the three
      // noises bound to the three tricks they each belong to.
      this.context.bus.emit('audio:room', {
        level: sound.level,
        blow: Math.max(sound.blow, sound.whistle),
      });
      // **The dog leans into the breath too.** `WindBuffet` is built on the
      // dog's own model and was only ever fed on the letter path, which this
      // branch returns before reaching — so the storm the child was promised
      // reached the genie and never the animal it was aimed at.
      this.windBuffet?.setWind(sound.blow);
      this.answerNoises(sound);
      return;
    }
    // Always published, whatever the phase: the HUD shows this as a live
    // meter, and a meter that only moves after an answer cannot tell a parent
    // whether the microphone works at all.
    // The meter shows whichever of the breath-shaped sounds is loudest, so a
    // whistle moves it too — otherwise a child whistling at a silent bar
    // concludes the microphone is dead.
    this.context.bus.emit('audio:room', {
      level: sound.level,
      blow: Math.max(sound.blow, sound.whistle),
    });
    // The meter above shows the room as it is. What acts on the letter is only
    // what the player did: see `PlayersNoises`.
    const made = this.players.hear(sound, talking, performance.now());
    // Blowing is allowed at any time — it hides the letter rather than
    // revealing it, so there is nothing to protect during the question.
    this.heldBreath.now(made.blow);
    // And the dog braces against it, as the genie does. Straight in rather
    // than through a listener, because this is where the number already is
    // and a second subscriber would only arrive a frame later.
    this.windBuffet?.setWind(made.blow);

    // Told that it is over even when the turn has passed, or a shout cut short
    // by the next question would leave the letter swollen.
    this.heldShout.now(playable ? made.level : 0);
    this.heldWhistle.now(playable ? made.whistle : 0);
    if (!playable) return;
    // Through the bus rather than straight into the session, so the microphone
    // and the two buttons arrive by the same road and nothing downstream can
    // tell which of them a child used.
    if (made.clap) {
      this.context.bus.emit('audio:beat', { intensity: 1, timeMs: performance.now() });
    }
    if (made.tongue) this.context.bus.emit('audio:tongue', {});
  }

  /**
   * The four noises a child makes at a dog, each bound to the trick it fits.
   *
   * The child asked for this exact set, in these words: «التصفير يجعله ياتي,
   * الفرقعة او التصفيق يجعله ينام، النفخ يجعله يتدحرج». So:
   *
   * - a whistle calls it over,
   * - a clap (or a finger snap) **or** two clicks of the tongue put it to sleep,
   * - a breath rolls it, while the same breath leans its body.
   *
   * **The half-second wait for a second clap is gone.** It existed only to
   * tell one clap from two, and a clap and the tongue mean the same thing here, so
   * there is nothing left to find out: the first strike acts at once, which is
   * also what a child expects of a dog.
   *
   * **Edge-latched, every one of them.** A whistle is held for a second or
   * more, a breath for longer still, a clap carries across several frames, and
   * sixty orders a second is not a dog, it is a seizure. Each fires once, at
   * the start of the noise.
   *
   * **And nothing interrupts a trick in progress.** A clap during a roll-over
   * used to be a second order on top of the first; now the dog finishes what
   * it is doing. This is also what keeps a dog from being whistled across the
   * table and clapped to sleep in the same breath.
   */
  private answerNoises(sound: {
    readonly clap: boolean;
    readonly tongue: boolean;
    readonly whistle: number;
    readonly blow: number;
  }): void {
    const startedWhistling = this.whistleOnset.started(sound.whistle);
    const startedBlowing = this.blowOnset.started(sound.blow);

    // Asked first and every frame: it keeps its own clock of the phone's voice.
    if (this.cannotHearNoises() || this.busyWithATrick()) {
      // Latches still advance while it is busy, or the noise that was ignored
      // fires the instant the trick ends.
      this.wasClapping = sound.clap;
      this.wasClicking = sound.tongue;
      return;
    }

    // A whistle calls it over — «التصفير يجعله ياتي». It barks on arrival, so
    // the child still gets a noise back, just at the end of the walk.
    if (startedWhistling) {
      this.orderByNoise(CommandAction.Come);
      return;
    }
    // A clap or the tongue lays it down — «الفرقعة او التصفيق يجعله ينام». Both
    // latches are advanced whichever of the two fired, so one heard inside
    // the same clap does not order a second sleep on top of the first.
    if ((sound.clap && !this.wasClapping) || (sound.tongue && !this.wasClicking)) {
      this.wasClapping = sound.clap;
      this.wasClicking = sound.tongue;
      // Already asleep: replaying the clip would snap it upright first.
      if (this.animator?.playing !== AnimalClip.LieDown) {
        this.orderByNoise(CommandAction.LieDown);
      }
      return;
    }
    this.wasClapping = sound.clap;
    this.wasClicking = sound.tongue;
    // And a breath rolls it — «النفخ يجعله يتدحرج». Last of the four, because
    // a breath is the slowest to build: a clap inside the first frames of one
    // is still a clap, and should be heard as one.
    if (startedBlowing) {
      this.orderByNoise(CommandAction.RollOver);
    }
  }

  /**
   * While the phone itself is making the noise, or there is no dog yet.
   *
   * The microphone runs with echo cancellation off, because that is what eats a
   * clap — so it hears the speaker too, and a bark is as sharp as a clap. The
   * dog would bark on arriving and put itself to sleep.
   */
  private cannotHearNoises(): boolean {
    const speaking = this.animalTalking || this.barks.length > 0;
    const now = performance.now();
    return (
      this.ownVoice.masks(speaking, now) ||
      this.turns?.hearsTheTone(now) === true ||
      this.animal?.visible !== true
    );
  }

  /** True while the dog is in the middle of doing something it was told. */
  private busyWithATrick(): boolean {
    if (this.motion?.busy) return true;
    if (this.standingUpFor) return true;
    // Getting up counts; so does a trick, but only until it lands. A one-shot
    // clip stays `playing` for as long as its last pose is held, so asking for
    // that alone left a sleeping dog deaf to every noise after the first.
    if (this.animator?.transitioning) return true;
    const held = this.animator?.playing;
    return held !== undefined && !isLoopingClip(held) && this.animator?.holding === false;
  }

  private openMicrophone(content: GameContent): void {
    // Only the modes whose effects are *noises*.
    if (
      content !== 'animal' &&
      content !== 'english' &&
      content !== 'arabic' &&
      content !== 'studio'
    ) {
      return;
    }
    const room = (this.room ??= chooseRoomSense(this.context.logger));
    // The dog has no phases to take turns by. On a phone hearing through the
    // browser his turns are the child's presses: see `MicrophoneTurns`.
    const turns = (this.turns ??= new MicrophoneTurns(room));

    // **They take turns, and the turn is the phase.**
    //
    // This was built, removed, and rebuilt, and the removal was a mistake made
    // on contaminated evidence. The belief that the two cannot share a
    // microphone came first from a session where recognition failed while this
    // was held — but the page was on plain http then, where
    // `SpeechRecognition` is refused outright, so the sharing was never what
    // broke it. Removing the handover looked right and produced the decisive
    // test: with https working, the effects hear every clap and snap — which
    // proves `getUserMedia` has the device — and not one spoken answer gets
    // through. On Android the two really cannot share it.
    //
    // What the detour was worth is everything else on this path, because the
    // handover broke the effects three times before and each break is now
    // closed: a request landing mid-acquisition waits rather than being
    // dropped, the recogniser is told to let go *before* this asks, the ask
    // waits a quarter second for the device to actually come free, and the
    // audio context is never torn down — only the stream.
    //
    // Opened here first, inside the tap, for the permission and the context,
    // then handed straight back so the first question can be answered aloud.
    void turns.open().then((open) => {
      this.context.bus.emit('voice:room-open', {
        open,
        ...(room.refusedBecause ? { reason: room.refusedBecause } : {}),
      });
      if (!open) return;
      // The board watches the device the game already holds. It is started
      // after the grant and before the handover, because `release()` keeps the
      // permission and the audio context — only the stream goes — so the
      // watcher simply reads nothing until the next turn comes round.
      this.watchTheBoard(room);
      // The dog keeps it. Handing it back is for modes whose phases will ask
      // for it again, and the dog has none: released here, it was never
      // reopened, and no whistle, clap or breath ever reached the animal.
      if (content !== 'animal') room.release();
    });
    if (content === 'animal') return;

    this.resources.add(
      this.context.bus.on('guide:phase', ({ phase }) => {
        // The effects only matter once there is a shape to play with, and
        // recognition only matters while a question stands. The two needs are
        // disjoint in time, which is the only reason one device can serve
        // both.
        //
        // The list of phases is `effectsOwnMicrophone`, in its own file: the
        // studio's phases were missing from it, which cost that mode every
        // clap, whistle and breath, and a mistake in either direction is
        // silent.
        const mine = effectsOwnMicrophone(phase);
        if (mine) void room.start();
        else room.release();
      }),
    );
  }

  /**
   * Lets the child talk to the animal.
   *
   * The dog's half of the microphone, and the oldest promise in the project:
   * a child says a word and the dog does it. It was written as «يا كلب اجلس»
   * for four months; the model turned out to have no sitting animation at all,
   * so the word is «نم» — see `config/commands.ts`. Simpler than the quiz's
   * half, because
   * there is no turn-taking to get right — nothing else in this mode needs the
   * recogniser, and the dog has no phase in which being spoken to is wrong.
   *
   * Degrades to nothing. The clip buttons were the way to do this and still
   * are; speaking is a second way.
   */
  /**
   * Teaches the child to talk to the dog, one command at a time.
   *
   * The schedule lives in `CommandLesson`, which has no timers of its own and
   * is driven from the frame loop — so what the child hears, how long they are
   * given, and when the guide gives up are all tested without waiting for any
   * of it. This method is only the wiring: it says the lines, and it opens the
   * dog's ears when a line ends.
   */
  private beginAnimalLesson(): void {
    const lesson = new CommandLesson({
      // **One word, then out of the way.**
      //
      // This has now been cut twice. It taught sit, come and jump; then the
      // four the model animates cleanly; and it is one again, asked for as
      // «اكتفِ فقط بإخبار الطفل أن يقول له اجلس. ثم بعدها يخبر الطفل أن يتحدث
      // معه فإنه يسمعه». Played end to end, four prompts is a lesson a child
      // sits through rather than a dog they are playing with — each one has to
      // be waited out before the next, and the dog is doing nothing in between.
      //
      // One prompt is enough to make the discovery, which is the only thing
      // the lesson is for: that saying a word out loud moves the dog. What to
      // say next is a question the child now knows how to ask, and the buttons
      // along the bottom answer it without anyone being talked at.
      //
      // The four the dog does well are still the four — `polishedMoves.ts`
      // still orders the button bar by them. Only the talking got shorter.
      steps: [{ action: CommandAction.LieDown, teach: ANIMAL_LINES.example }],
      lines: {
        opening: ANIMAL_LINES.playWith,
        // No spoken praise: the dog barks, the HUD says «جلس!», and the child
        // can see it sitting.
        //
        // A silence gets the prompt again, then this. It is the encouragement
        // rather than a list of other words — a child who did not manage
        // «اجلس» is not helped by being handed three more.
        nudge: ANIMAL_LINES.invite,
        giveUp: ANIMAL_LINES.useButtons,
        // The send-off, and the whole point of the mode: it goes on listening.
        // It said «كلّمه» until the engine was caught saying «كلما» instead —
        // see `audio/pronounce.ts` for why that word is gone.
        finale: ANIMAL_LINES.invite,
      },
      say: (line) => this.sayToChild(line),
    });
    this.lesson = lesson;
    this.resources.addFn(() => lesson.cancel());
    lesson.start();

    // A backstop, because `onEnd` is a promise the voice cannot always keep:
    // `cancel` does not fire it. The child must end up with a dog that listens
    // whatever the speech did, and `listenToChild` is idempotent.
    const backstop = setTimeout(() => this.listenToChild(), EARS_BACKSTOP_SECONDS * 1000);
    this.resources.addFn(() => clearTimeout(backstop));
  }

  /**
   * Runs the lesson's clock, and guards the flag that stops it.
   *
   * The clock runs only while the room is quiet: the wait for a child must not
   * run down while the phone itself is talking, and the pause before the next
   * instruction is a pause *after* the previous line.
   *
   * Which makes `animalTalking` load-bearing, and it is set by hand and
   * cleared by a callback — so if that callback never arrives, the lesson
   * stops for ever and `obey` ignores every word the child says, leaving a dog
   * that is deaf with no way back. A stalled audio fetch does that, and so
   * does a `cancel` from anywhere else in the game. The ceiling below is twice
   * the longest line in the bank: reaching it means the callback was lost, and
   * the right thing to do with a lost callback is to carry on without it.
   */
  private updateAnimalLesson(delta: number): void {
    if (!this.animalTalking) {
      this.talkingFor = 0;
      // Not while the child has just pressed to speak: the genie's next line
      // would start over their word, and close the ears that were hearing it.
      if (mustTakeTurns(this.animalEars) && this.animalEars?.isListening) return;
      this.lesson?.tick(delta);
      return;
    }

    this.talkingFor += delta;
    if (this.talkingFor <= MAX_TALKING_SECONDS) return;

    this.logger.warn('the guide never finished speaking; carrying on without it');
    this.talkingFor = 0;
    this.animalTalking = false;
    this.animalEars?.setQuiet?.(false);
    this.listenToChild();
  }

  /**
   * Says one line of the lesson, on screen and out loud.
   *
   * The screen is not optional and the voice is: three of these lines have no
   * recording yet, and the device's own synthesis is off by default because
   * Arabic synthetic voices sound like an adult reading a form. A line nobody
   * recorded is read, not heard — which is why the text goes out first.
   */
  private sayToChild(line: string): void {
    this.context.bus.emit('guide:line', { text: line, expression: 'happy' });
    // **Marked as talking here, not in `onStart`.** A recorded line has to be
    // fetched before it can begin, and `onStart` fires when it begins. The
    // lesson's own clock is stopped while the phone is talking, so a clip that
    // took longer to arrive than the pause between two lines would let the next
    // line be spoken — and `speak` replaces whatever is playing, so the line
    // that was still loading would be cut off by its own successor.
    this.animalTalking = true;
    // No new listening session while the phone is the thing making noise: it
    // costs a tone over the guide's own voice, and the engine would hear
    // «نم» out of the speaker and put the dog down by itself.
    this.animalEars?.setQuiet?.(true);
    this.speech.speak(line, {
      onEnd: () => {
        this.animalTalking = false;
        this.animalEars?.setQuiet?.(false);
        // Now it is the child's turn, so this is the moment the ears open and
        // the system's listening tone finally means what it sounds like.
        this.listenToChild();
      },
    });
  }

  /**
   * Opens the dog's ears, or remembers that they are wanted.
   *
   * Never over the guide's own voice. Every `start()` costs the system's
   * listening tone, and a tone landing on the line that is inviting the child
   * to speak reads as a fault; worse, the engine would hear «نم» out of the
   * phone's own speaker and the dog would obey without the child saying a word.
   */
  private listenToChild(options: { asked?: boolean } = {}): void {
    if (!this.animalEars) return;
    // Not over the guide's own voice. Every line of the lesson calls this
    // again as it ends, so a wish made mid-sentence is granted a moment later
    // rather than needing to be remembered.
    if (this.animalTalking) return;
    if (options.asked) this.animalAsked = true;
    // **On ears that chime, only when the child asks.** Every session those
    // open plays Android's listening tone and the page cannot mute it, so the
    // lesson calling this at the end of every line chimed its way through the
    // whole introduction. The tone follows a press now and nothing else; on
    // the server's silent ears nothing is held back. See `listeningPolicy`.
    if (pressToTalk(this.animalEars) && !this.animalAsked) {
      // Stopped rather than left unopened: the recogniser restarts itself when
      // a session ends, so declining to call `start()` holds nothing back.
      this.animalEars.stop();
      return;
    }
    this.animalEars.start();
  }

  /**
   * Closes the ears for words once an order has been understood, where they and
   * the noises share one microphone.
   *
   * Left open they would hold it through several silent rounds more, and a
   * child who said «اجلس» and then whistled would be whistling at a deaf dog.
   * The next word is one press away, as every word on those ears already is.
   */
  private giveTheNoisesTheirTurn(): void {
    if (!mustTakeTurns(this.animalEars)) return;
    this.animalAsked = false;
    this.animalEars?.stop();
  }

  private startAnimalCommands(): void {
    const recognizer = createRecognizer(this.context.logger, {
      locale: this.context.config.voice.locale,
      interimResults: this.context.config.voice.interimResults,
      autoRestart: this.context.config.voice.autoRestart,
    });
    if (!recognizer.isSupported) {
      recognizer.dispose();
      this.context.bus.emit('voice:availability', { available: false });
      return;
    }

    this.resources.add(
      recognizer.onResult((result) => {
        this.context.bus.emit('voice:partial', {
          transcript: result.transcript,
          isFinal: result.isFinal,
        });
        // Only a settled phrase. An interim is the engine halfway through a
        // word, and half of «استلق» is «است» — which is nothing, until the
        // moment it briefly looks like something else.
        if (!result.isFinal) return;
        // **While the genie is asking, every word is an answer to it.** The
        // dog is not on the table yet, so there is nothing for a command to
        // reach — and «كاف» is not a command in any case.
        if (this.intro?.isAsking) {
          this.answerTheLetterAloud(result.alternatives, result.transcript);
          if (!this.intro.isAsking) this.giveTheNoisesTheirTurn();
          return;
        }
        if (this.obey(result.alternatives)) this.giveTheNoisesTheirTurn();
      }),
    );
    this.resources.add(
      recognizer.onRound?.((code) => this.context.bus.emit('voice:round', { code })) ?? {
        dispose: () => undefined,
      },
    );
    this.resources.add(
      recognizer.onStateChange((listening) => {
        this.reportListening(recognizer, listening);
        if (!mustTakeTurns(recognizer)) return;
        // One press is one turn. Remembered past its end, the next line the
        // genie spoke would take the microphone from the noises again.
        if (!listening) this.animalAsked = false;
        this.turns?.wordsAreHeard(listening, performance.now());
      }),
    );
    this.animalEars = recognizer;
    // **Not started here.** It was, and that is what made the mode both noisy
    // and deaf: the ears opened at the tap that began the session, which is
    // several seconds of hunting for a surface and eight more of introduction
    // before the child can possibly say anything. Every silent round in that
    // time chimed, and the engine gives itself up after twenty of them — so
    // the budget was spent before the first «اجلس» and the dog never heard it.
    //
    // They open when the introduction finishes, and `ui:listen-again` opens
    // them again afterwards, which is the only way back from a silence long
    // enough for the engine to let go.
    this.resources.add(
      this.context.bus.on('ui:listen-again', () => this.listenToChild({ asked: true })),
    );
    this.context.bus.emit('voice:availability', { available: true });
    // **The chip, from the moment the mode knows it can hear.** It used to
    // appear at the first listening state, which on the press-to-talk path
    // never arrives — nothing opens the ears until the chip is pressed, and the
    // chip was not on screen to press. A mode you cannot talk to and cannot see
    // why.
    this.reportListening(recognizer, false);
    this.resources.addFn(() => recognizer.dispose());
  }

  /**
   * Answers a child who said something that was not a letter.
   *
   * The guide's answer to this has always been one sentence — «لم أسمعك
   * جيداً» — whatever they said, and a child who asked for water and was
   * told to say it again has learnt that talking does not work. The proxy is
   * asked which of the genie's recorded replies fits, and the scripted line is
   * what it falls back to, so this is purely additive: the worst outcome is
   * what already happened.
   *
   * The screen is told at once and the reply arrives after. Waiting for the
   * model before showing anything would leave a second of nothing where the
   * child is looking for a sign they were heard at all.
   */
  private answerAnyway(said: string): void {
    this.context.bus.emit('voice:not-understood', { said });
    const replies = this.replies;
    if (!replies) return;

    const asked = said;
    // The quiz asks the model too, and from the child's side it is the same
    // wait: they said something, the screen wrote it down, and nothing more
    // happened. Cleared in `finally` so a network error does not leave the
    // mark up for the rest of the game.
    this.context.bus.emit('guide:thinking', { thinking: true });
    void replies
      .forWhatWasSaid(asked)
      .finally(() => this.context.bus.emit('guide:thinking', { thinking: false }))
      .then((reply) => {
        // Dropped if the question moved on while the model was thinking. The
        // child answered, or gave up and pressed a button, and a line about
        // the thing they said ten seconds ago arriving over the next question
        // is worse than no line at all.
        if (!reply || !this.voice || this.content === 'animal') return;
        const line = REPLY_LINES[reply];
        this.context.bus.emit('guide:line', { text: line, expression: 'asking' });
        this.speech.speak(line, {
          onStart: () => this.voice?.setTalking(true),
          onEnd: () => this.voice?.setTalking(false),
        });
      });
  }

  /**
   * The trick a whistle asks for.
   *
   * Separate from `obey` because nothing was *said* — there is no transcript
   * to parse and no feedback line that quotes one.
   */
  /**
   * One of the three noises, turned into an order.
   *
   * **Which noise means which trick is not arbitrary.** A child calls a dog by
   * whistling, claps at something to make it jump, and snaps to get a trick out
   * of it — so a whistle brings it over barking, a clap makes it jump, and a
   * snap rolls it over. Asked for as «اربطهم حسب تناسبهم مع الحركة».
   *
   * Through the same door as a spoken order, so a noise stops a dog that is
   * walking instead of rolling it over while it slides — and so the caption
   * says the same thing either way. A child who whistles and a child who says
   * «تعال» are asking for exactly the same thing and get exactly the same
   * answer.
   */
  private orderByNoise(action: CommandAction): void {
    if (this.content !== 'animal') return;
    if (!this.performCommand(action)) return;
    const definition = COMMAND_DEFINITIONS.find((entry) => entry.action === action);
    this.context.bus.emit('command:heard', {
      action,
      feedback: definition?.feedback ?? '',
    });
  }

  /** Does what the child just asked, if it was a thing the animal can do. */
  /** Whether what was heard was an order. */
  private obey(readings: readonly string[]): boolean {
    // Anything heard while the phone is talking is the phone. The example line
    // ends «جرّب أن تقول: اجلس», and a dog that sits at its own invitation
    // takes the one trick the child was about to perform.
    if (this.animalTalking) return false;
    // Down the list, as the quiz does: the command list is short and closed,
    // so a reading past the first costs nothing to try and is often the one
    // the child actually said.
    let action: CommandAction | undefined;
    let transcript = readings[0] ?? '';
    for (const reading of readings) {
      action = parseCommand(reading);
      if (action) {
        transcript = reading;
        break;
      }
    }
    if (!action) return false;

    this.logger.info(`heard "${transcript}" as ${action}`);
    this.runCommand(action, transcript);
    return true;
  }

  /** Carries out one order, however it arrived, and answers for it. */
  private runCommand(action: CommandAction, source: string): void {
    const definition = COMMAND_DEFINITIONS.find((entry) => entry.action === action);
    if (this.performCommand(action)) {
      this.context.bus.emit('command:heard', {
        action,
        feedback: definition?.feedback ?? '',
      });
      // The lesson moves on whatever the child said, not only the word it
      // asked for: a child told «اجلس» who says «تعال» has made exactly the
      // discovery this is here to produce.
      this.lesson?.heard(action);
      return;
    }

    // **Heard, understood, and beyond this animal.** The old code logged this
    // and returned, so the child got nothing — identical, from where they are
    // standing, to a dog that never heard them. A real dog that cannot do what
    // you asked still looks up and barks.
    this.logger.info(`"${source}" asks for ${action}, which is beyond this animal`);
    this.bark();
    this.context.bus.emit('command:heard', {
      action,
      feedback: 'سمعتُك! لكنّي لا أعرف هذه بعد 🐾',
    });
  }

  /**
   * Makes the animal do one thing. Returns false if it genuinely cannot.
   *
   * Two sources, in order: an animation if the model has one, and generated
   * motion if it does not. Both are tables in `commands/animalCommands.ts`, so
   * adding a command is data rather than another branch here.
   */
  private performCommand(action: CommandAction): boolean {
    // Any order at all ends a walkies, including another journey — `Follow`
    // sets it again two lines later.
    this.following = false;

    const clip = CLIP_FOR_COMMAND[action];
    if (clip && (clip === AnimalClip.Bark || this.animator?.supports(clip))) {
      // A dog told to sit stops walking first, and must not be left sliding
      // across the table with a sitting animation playing on top of it.
      this.motion?.halt();
      this.fetchLeg = undefined;
      // A dog told to sit while it is still getting up to walk sits down.
      this.standingUpFor = undefined;
      this.playClip(clip);
      return true;
    }

    const move = MOTION_FOR_COMMAND[action];
    const motion = this.motion;
    if (!move || !motion || !this.animalScaler) return false;

    switch (move.kind) {
      case 'travel':
        return this.travelToChild(move.speed);
      case 'follow':
        this.following = true;
        return this.travelToChild(move.speed);
      case 'fetch':
        return this.startFetch(move.speed);
      case 'hop':
        this.fetchLeg = undefined;
        motion.hop(HOPS_PER_JUMP);
        return true;
      case 'spin':
        this.fetchLeg = undefined;
        motion.spin(1);
        return true;
    }
  }

  /**
   * Sets off, or stands up and then sets off.
   *
   * The animator already knows how to leave a held pose — it plays the clip's
   * own exit, or rewinds it when there is none. What it cannot do is tell the
   * motion to wait, so that happens here.
   */
  private setOff(destination: Destination): void {
    const animator = this.animator;
    const held = animator?.playing;
    if (!animator || !held || isLoopingClip(held)) {
      this.standingUpFor = undefined;
      this.motion?.travelTo(destination);
      return;
    }

    if (POSES_OFF_ITS_FEET.has(held)) {
      // Off its feet, so it has to get up first, and the journey waits. Both
      // of these are quick: sitting rewinds in 0.36 s, lying down has an
      // animated exit that runs forward in 1.6 s.
      this.standingUpFor = destination;
      animator.play(AnimalClip.Idle);
      return;
    }

    // A trick that ends on the dog's feet. Back to the resting clip, but
    // without unwinding the trick to get there — see `PlayOptions.skipExit`.
    this.standingUpFor = undefined;
    animator.play(AnimalClip.Idle, { skipExit: true });
    this.motion?.travelTo(destination);
  }

  /** Metres per second for one of the animal's two gaits. */
  private speedOf(gait: 'walk' | 'run'): number {
    const definition = this.definition;
    if (!definition) return 0.6;
    return gait === 'run' ? definition.runSpeed : definition.walkSpeed;
  }

  /** Sets off towards the child, and barks when it gets there. */
  private travelToChild(gait: 'walk' | 'run'): boolean {
    const spot = this.childSpot();
    if (!spot || !this.motion) return false;
    this.fetchLeg = undefined;
    this.barkOnArrival = true;
    this.setOff({
      x: spot.x,
      z: spot.z,
      speed: this.speedOf(gait),
      stopDistance: comingGap(Math.hypot(spot.x, spot.z)),
    });
    return true;
  }

  /**
   * Runs away, turns round, and brings itself back.
   *
   * There is no ball in the scene, and inventing one the child cannot see
   * would be worse than this: what reads is the going and the returning, which
   * is what a child watches when a dog fetches anything.
   */
  private startFetch(gait: 'walk' | 'run'): boolean {
    const spot = this.childSpot();
    if (!spot || !this.motion) return false;
    const away = Math.hypot(spot.x, spot.z);
    if (away < 1e-3) return false;
    this.fetchLeg = 'out';
    this.barkOnArrival = true;
    this.setOff({
      // Directly away from the child, as far as it is allowed to go.
      x: (-spot.x / away) * FETCH_DISTANCE,
      z: (-spot.z / away) * FETCH_DISTANCE,
      speed: this.speedOf(gait),
      stopDistance: 0,
    });
    return true;
  }

  /** Where the child is standing, in the animal's own parent's metres. */
  private childSpot(): { x: number; z: number } | undefined {
    const dog = this.animalScaler;
    const camera = this.renderer?.viewCamera;
    if (!dog?.parent || !camera) return undefined;
    camera.getWorldPosition(this.childPosition);
    dog.parent.worldToLocal(this.childPosition);
    return { x: this.childPosition.x, z: this.childPosition.z };
  }

  /**
   * Moves the animal, every frame, for the commands no clip can answer.
   *
   * The animator keeps playing whatever pose is held underneath; this only
   * ever touches position and heading.
   */
  private updateAnimalMotion(delta: number): void {
    const motion = this.motion;
    const dog = this.animalScaler;
    if (!motion || !dog) return;

    // On its feet at last: the pose's exit has finished playing, so the journey
    // it was holding up can start.
    const waiting = this.standingUpFor;
    if (waiting && this.animator?.transitioning === false) {
      this.standingUpFor = undefined;
      motion.travelTo(waiting);
    }

    // **The simulation runs every frame, busy or not.** This used to return
    // here, and everything below it — `motion.update`, and with it `settle` —
    // stopped running the instant a journey ended. `settle` is the only thing
    // that fades the generated walk back out of the legs, so the gesture was
    // left frozen at whatever authority it last had: full, with a stride phase
    // stuck mid-step, or with a hop's 22° crouch and 34° tuck held on all four
    // legs for the rest of the session. And `captureStanding` only runs while
    // the gesture is quiet, so the standing reference went stale with it.
    //
    // Both of the faults reported came out of that one line. «تجعل ارجله
    // jitters» is the frozen walk fighting each new clip; «احيانا تختفي الرجل
    // الامامية التي يصافح بها» is a shake-paw clip raising a leg that a
    // stuck tuck immediately folds back into the chest.
    //
    // Running it always costs four quaternion slerps on a still dog, which is
    // nothing, and it is what lets the legs come back to the clip gradually
    // instead of being dropped.
    const reading = motion.update(delta);
    dog.position.set(reading.x, reading.lift, reading.z);
    dog.rotation.y = reading.yaw;
    // The legs. Applied after the mixer, in `renderFrame`, so only handed over
    // here — the body's part of the motion is the two lines above.
    this.gait?.drive(reading);
    // The shadow belongs to the stage, not to the animal, so it has to be told.
    if (this.stage instanceof ARStage) this.stage.setAnimalOffset(reading.x, reading.z);
    if (reading.finished) this.arrive();

    // Only the bookkeeping of a journey in progress is skipped when there is
    // none. A dog standing still has nowhere to be re-aimed.
    if (!motion.busy && !this.following) return;

    // A child being followed is a moving target, and the goalposts move with
    // them rather than the journey starting over — see `DogMotion.retarget`.
    if (this.following) {
      const spot = this.childSpot();
      const here = motion.reading;
      const gap = spot ? comingGap(Math.hypot(spot.x, spot.z)) : 0;
      // Only once the child has actually walked off. A dog standing beside a
      // child who is standing still would otherwise be handed a fresh journey
      // sixty times a second, arriving on every one of them.
      if (spot && Math.hypot(spot.x - here.x, spot.z - here.z) > gap + FOLLOW_SLACK) {
        motion.retarget({
          x: spot.x,
          z: spot.z,
          speed: this.speedOf('walk'),
          stopDistance: gap,
        });
      }
    }
  }

  /** The end of a journey: the second leg of a fetch, or a bark. */
  private arrive(): void {
    if (this.fetchLeg === 'out') {
      const spot = this.childSpot();
      if (spot && this.motion) {
        this.fetchLeg = 'back';
        // It has the ball, and says so before it sets off back.
        this.bark();
        this.motion.travelTo({
          x: spot.x,
          z: spot.z,
          speed: this.speedOf('run'),
          stopDistance: comingGap(Math.hypot(spot.x, spot.z)),
        });
        return;
      }
    }
    this.fetchLeg = undefined;
    if (!this.barkOnArrival) return;
    this.barkOnArrival = false;
    this.bark();
  }

  /** Starts a track, from inside the gesture that asked for it. */
  async playMusic(url: string): Promise<boolean> {
    return this.music.play(url);
  }

  pauseMusic(): void {
    this.music.pause();
  }

  get musicPlaying(): boolean {
    return this.music.isPlaying;
  }

  /**
   * Chooses the genie's mind.
   *
   * The scripted brain is built either way and never thrown away — when AI is
   * enabled it becomes the fallback the model layer stands on, so a missing
   * proxy, a dropped request or a nonsense answer costs the child nothing but a
   * simpler sentence. There is no configuration in which the genie has no mind.
   */
  private makeGuideBrain(): GuideBrain {
    const scripted = new ScriptedGuideBrain();
    if (!gameConfig.ai.enabled) return scripted;

    return new ClaudeGuideBrain({
      proxyUrl: gameConfig.ai.proxyUrl,
      timeoutMs: gameConfig.ai.timeoutMs,
      fallback: scripted,
      logger: this.context.logger,
    });
  }

  /**
   * Opens the genie's studio: the guide, its dust, and the loop between them.
   *
   * Needs no assets, and no network it cannot do without: the guide's mind may
   * reach for a model, but it opens and plays whether or not one answers.
   */
  private openStudio(): void {
    if (!this.stage) return;

    const studio = new DrawingSession(this.context.logger, this.makeGuideBrain(), {
      onLine: (text) => this.context.bus.emit('guide:line', { text, expression: 'happy' }),
      // Always given, unlike the intro's: the studio's lines are the recorded
      // ones, and `SpeechVoice` decides per line whether it has a recording,
      // may fall back to the device, or should stay silent and let the text
      // carry it. That judgement does not belong here.
      // **Wrapped, so the genie does not answer its own question.** The quiz
      // learned this first: a microphone left open while the phone speaks
      // hears the phone, and Android charges a tone for the listening session
      // that hears it. It was a bare pass-through here because nothing was
      // listening.
      speak: (text, callbacks) => {
        // **Quiet the moment the line is asked for, not when the sound
        // starts.** A clip has to be fetched and decoded before it plays, and
        // ending the listening session costs a tone of its own on Android —
        // so quieting in `onStart` lands that tone under the genie's first
        // syllable, which is the beep heard «عند بدء التحدث». Asked for
        // here instead, it falls in the gap before the voice, where it reads
        // as the game letting go rather than interrupting.
        this.studioTalkingNow = true;
        this.studioEars?.setQuiet?.(true);
        return this.speech.speak(text, {
          onStart: () => {
            this.studioTalkingNow = true;
            this.studioEars?.setQuiet?.(true);
            callbacks.onStart();
          },
          onEnd: () => {
            this.studioTalkingNow = false;
            this.studioEars?.setQuiet?.(false);
            // The genie has stopped and it is the child's turn, which is the
            // one moment in the mode when a tone means «your turn» rather than
            // noise over somebody speaking.
            this.listenInStudio();
            callbacks.onEnd();
          },
        });
      },
      onOffer: (offer) =>
        this.context.bus.emit('guide:offer', {
          offer: offer.map((drawable) => ({
            id: drawable.id,
            glyph: drawable.glyph,
            name: drawable.name,
          })),
        }),
      onThinking: (thinking) => this.context.bus.emit('guide:thinking', { thinking }),
      onPhase: (phase) => {
        this.context.bus.emit('guide:phase', { phase });
        // Both keyed on the shape's arrival, not on the request. A request
        // the genie declines draws nothing, and a child who was refused should
        // not have to start tapping; and a tap buys the one turn that ends in
        // a shape, which is the turn the child asked for.
        if (phase === 'holding') {
          this.studioDrewSomething = true;
          this.studioAsked = false;
        }
        // `waiting` is the genie having asked and stopped. Reached without a
        // spoken line when a device has no recording and the text carries it,
        // so the ears cannot hang off `onEnd` alone.
        if (phase === 'waiting') this.listenInStudio();
        // **And they close the moment it is not the child's turn to ask.**
        // Nothing opened them outside `waiting`, but a session already running
        // when the request landed kept running through the drawing and the
        // playing after it — so a clap, a shout or a cheer arrived as speech,
        // and the genie answered a request nobody made. Asked for as «ثم لا
        // يستمع للكلام»: once the shape is on the table the child's voice is a
        // toy, not an instruction.
        else this.studioEars?.stop();
      },
    });
    // The greeting is said the instant the studio opens — the one line with no
    // earlier turn to hide its download behind. Which of the three is used is
    // random, so all three are fetched; they are ~40 kB each.
    for (const greeting of GUIDE_LINES.greetings) this.speech.preload(greeting);

    this.studio = this.resources.add(studio);
    this.studioTalking = false;

    // The child's cheering and clapping, whatever produced them. Today two
    // buttons in the HUD; when the microphone lands it emits the same two
    // events and none of this changes.
    this.resources.add(
      this.context.bus.on('audio:level', ({ volume }) => this.studio?.setExcitement(volume)),
    );
    this.resources.add(
      this.context.bus.on('audio:beat', ({ intensity }) => this.studio?.celebrate(intensity)),
    );
    this.resources.add(this.context.bus.on('audio:tongue', () => this.studio?.twirl()));
    this.resources.add(
      this.context.bus.on('audio:whistle', ({ strength }) => this.studio?.setWhistle(strength)),
    );
    this.resources.add(
      this.context.bus.on('audio:blow', ({ strength }) => this.studio?.setBreath(strength)),
    );
    studio.setPixelRatio(
      Math.min(window.devicePixelRatio, this.context.config.rendering.maxPixelRatio),
    );
    this.stage.scene.add(studio.object3D);
    // In AR the scene waits, unseen, until the child taps a surface for it.
    studio.object3D.visible = this.mode !== 'ar';
    this.stageShow(studio.object3D, (halfWidth) => studio.layout(halfWidth));
    this.applyTuning();

    // **Ears, which this mode never had.** See `startStudioEars`: the child can
    // ask for any of the forty things in the catalogue, where the buttons offer
    // three.
    this.startStudioEars();

    // In the preview the genie is on screen already, so it may speak at once.
    // In AR it is invisible until the child taps a surface, and greeting an
    // empty room means the child arrives after the welcome is over — the line
    // gone from the screen and the voice finished. The conversation waits for
    // the genie to actually be there.
    if (this.mode !== 'ar') this.startStudioTalking();
  }

  /**
   * Whether this mode will stand on the surface the child just tapped.
   *
   * Only the party is fussy, and only about one thing: it wants the **ground**.
   * A two-metre dance floor draped over a dining table is not a dance floor, it
   * is a tablecloth, and the child cannot stand in it. The studio is the
   * opposite — a genie 7 cm tall belongs on a desk — so it takes any surface.
   *
   * Skipped entirely without a floor-relative origin, because then a height is
   * measured from wherever the phone happened to start and the rule would
   * reject the actual floor.
   */
  private acceptsSurface(hit: SurfaceHit): boolean {
    if (this.content !== 'party' || !this.hasFloorOrigin) return true;
    // A WebXR pose matrix is column-major, so the translation is the last
    // column and its Y component is element 13.
    const height = hit.matrix[13] ?? 0;
    if (isFloorHit(height)) return true;
    this.logger.info(`not the floor: the surface tapped is ${height.toFixed(2)} m up`);
    this.context.bus.emit('app:notice', {
      message: 'الحفلة تحتاج مساحة على الأرض 🕺',
      tone: 'info',
    });
    return false;
  }

  /**
   * Gives the studio ears.
   *
   * **The mode shipped deaf.** `config/drawables.ts` has carried a `phrases`
   * list on every one of its forty entries from the start, with a comment
   * saying it was for when voice landed, and `findDrawableByPhrase` has sat
   * beside it with no caller but its own test. Voice landed in the quiz and in
   * the dog's mode and never here, so a child saying «ارسملي قطة» to a genie
   * that had just asked them what to draw was heard by nothing at all.
   *
   * What it buys is not convenience. The buttons offer three things; the
   * catalogue holds forty, and speaking is the only way to reach the other
   * thirty-seven. That is the difference between choosing from a menu and
   * asking for what you want, which is the whole premise of the mode.
   */
  private startStudioEars(): void {
    const recognizer = createRecognizer(this.context.logger, {
      locale: this.context.config.voice.locale,
      interimResults: this.context.config.voice.interimResults,
      autoRestart: this.context.config.voice.autoRestart,
      // The genie has asked a question and is waiting with no timer at all, so
      // this is the standing-question budget rather than the dog's.
      silenceBudget: this.context.config.voice.questionSilenceBudget,
    });
    if (!recognizer.isSupported) {
      recognizer.dispose();
      this.context.bus.emit('voice:availability', { available: false });
      return;
    }

    this.resources.add(
      recognizer.onResult((result) => {
        this.context.bus.emit('voice:partial', {
          transcript: result.transcript,
          isFinal: result.isFinal,
        });
        if (!result.isFinal) return;
        // What the microphone picks up while the phone is talking is the
        // phone. The guard the quiz and the dog both carry; the studio was
        // written after both and went without it.
        //
        // No test can fail on its absence, and that is the point: `setQuiet`
        // ends the session outright, so the engine is shut before a word of
        // the genie's own line reaches here. This is the second lock, for the
        // result Chrome finalises on a session's way down.
        if (this.studioTalkingNow) return;
        // Every reading, not just the top one — see `hearDrawableAmong`.
        this.drawWhatWasAsked(result.alternatives, result.transcript);
      }),
    );
    this.resources.add(
      recognizer.onRound?.((code) => this.context.bus.emit('voice:round', { code })) ?? {
        dispose: () => undefined,
      },
    );
    this.resources.add(
      recognizer.onStateChange((listening) => this.reportListening(recognizer, listening)),
    );
    this.resources.add(
      recognizer.onError((error) => {
        // Said, not swallowed. A refused microphone is the one failure a tap
        // cannot fix, and the HUD has to stop promising that asking works.
        this.context.bus.emit('voice:error', { code: error.code, message: error.message });
        if (error.code === SpeechErrorCode.PermissionDenied) {
          this.context.bus.emit('voice:availability', { available: false });
        }
      }),
    );
    this.studioEars = recognizer;
    this.resources.add(
      this.context.bus.on('ui:listen-again', () => {
        // The tap. It is the only thing that opens the ears once a shape has
        // been drawn, so it has to pass through the hold above.
        this.studioAsked = true;
        this.listenInStudio();
      }),
    );
    this.resources.add(
      this.context.bus.on('guide:next-requested', () => {
        // **One press, both jobs.** A child pressing «التالي» has finished
        // playing with the shape and is asking for another turn, which is
        // exactly what the tap on the chip means — so this counts as the tap.
        // Otherwise they would press «التالي» and then have to find the chip
        // and press that too, for the same intention.
        //
        // Set before `next()`, because `next()` reaches `waiting` and the
        // phase itself calls `listenInStudio`.
        this.studioAsked = true;
        this.studio?.next();
      }),
    );
    this.context.bus.emit('voice:availability', { available: true });
    // **The chip, from the moment the mode knows it can hear.** It used to
    // appear at the first listening state, which on the press-to-talk path
    // never arrives: nothing opens the ears until the chip is pressed, and the
    // chip was not on screen to press.
    this.reportListening(recognizer, false);
    this.resources.addFn(() => {
      recognizer.dispose();
      this.studioEars = undefined;
    });
  }

  /**
   * **A watchdog, because one missed call makes the mode deaf again.**
   *
   * The ears are opened from two places — the genie's line ending, and the
   * phase reaching `waiting` — and both are correct. But the mode is only as
   * good as the least reliable of them: a clip whose `onEnd` never arrives, a
   * phase reached by a route nobody thought of, a session the engine declines
   * once, and the genie waits with no timer on it in front of a child whose
   * every word goes nowhere. That failure is silent and total, and it is
   * exactly the failure this mode shipped with.
   *
   * So the frame loop checks the one invariant instead of trusting the events:
   * **if the genie is waiting and nothing is listening, listen.** It costs a
   * comparison a frame, and it makes the whole class of ordering bug a
   * half-second delay rather than a dead mode.
   */
  /** The studio's turn rule, read from the live recogniser. See `studioTurn`. */
  private get studioNeedsTap(): boolean {
    return studioNeedsTap({
      drewSomething: this.studioDrewSomething,
      tapped: this.studioAsked,
      chimes: this.studioEars?.chimes ?? true,
    });
  }

  private keepStudioListening(): void {
    if (!this.studioEars || !this.studio) return;
    if (this.studio.currentPhase !== 'waiting') return;
    if (this.studioEars.isListening) return;
    // Not while the genie is talking: `setQuiet` already holds the session
    // closed deliberately, and `start()` here would be fighting it.
    if (this.studioTalkingNow) return;
    // And not when the turn is waiting on a tap. This runs every frame, so
    // reaching past the hold in `listenInStudio` would not merely weaken it —
    // it would reopen the ears sixty times a second and make the tap
    // meaningless.
    if (this.studioNeedsTap) return;
    this.studioEars.start();
  }

  /**
   * Opens the studio's ears, if it is the child's turn.
   *
   * Never while the genie is talking and never while it is drawing: Android
   * chimes at the start of every listening session and the page cannot mute
   * it, so an ear opened over the genie's own voice costs a tone and hears
   * nothing but the phone's speaker.
   */
  private listenInStudio(): void {
    if (!this.studioEars || !this.studio) return;
    if (this.studio.currentPhase !== 'waiting') return;
    // **After the first drawing the next turn is taken, not offered.**
    //
    // Opening the ears the moment the genie stops costs the system tone, and
    // on the turn after a shape the child is usually still playing with it —
    // so the tone arrives as an interruption of the reward, reads as «say
    // something now», and is followed by the silent rounds that spend four
    // more. Asked for directly: «ما بدي طنطة وكأنه يستعد للسماع… يجب أن أضغط».
    //
    // The first turn still opens itself, because nothing has taught the child
    // that the chip is a button yet and a mode that is silent until pressed is
    // a mode that looks broken. From the second turn the chip sits there
    // saying «اضغط وتكلّم», which is the one clearly visible listening state
    // the research on voice interfaces for children recommends.
    if (this.studioNeedsTap) {
      // **Stopped, not merely left unopened.** The recogniser restarts itself
      // whenever a session ends — that is what `autoRestart` is — so declining
      // to call `start()` holds nothing back: the ears would churn on their own
      // and the tone would be exactly where it was. `stop()` clears the wanting.
      this.studioEars.stop();
      this.reportListening(this.studioEars, false);
      return;
    }
    // **The tap is not spent here.** It used to be, and that is why «اضغط
    // وتكلّم» did nothing: the chip appears at `waiting`, which is reached
    // while «ماذا نرسم الآن؟» is still playing, so a tap in that window armed
    // the recogniser, `begin()` deferred it for the speech — and then the
    // clip's own `onEnd` called back in here with the tap already cleared,
    // took the hold, and called `stop()`. The press was undone by the line
    // that invited it. It is spent when a shape appears instead; see `onPhase`.
    this.studioEars.start();
  }

  /**
   * Draws what the child asked for out loud.
   *
   * Searched against the **whole** catalogue rather than the three on offer.
   * Narrowing it to the buttons would make the match more reliable and the
   * feature pointless.
   */
  private drawWhatWasAsked(readings: readonly string[], transcript: string): void {
    if (!this.studio) return;
    const asked = hearDrawableAmong(readings.length ? readings : [transcript], DRAWABLES);
    if (asked) {
      this.context.logger.info('the child asked for a drawing', { id: asked.id });
      this.studio.choose(asked);
      return;
    }
    // **Only the opening of a sentence.** Chrome settles an utterance on a
    // pause rather than on a sentence, and «ارسم لي… نجمة» has a pause in the
    // middle because the thinking happens after the asking. Declining there
    // talks over the half the child is still saying. See `isLeadIn`.
    if (readings.some((reading) => isLeadIn(reading))) {
      this.context.logger.debug(`heard "${transcript}" and took it for an unfinished sentence`);
      this.studioEars?.stillSpeaking?.();
      return;
    }
    // Heard, and in none of the readings. Said as such — see `declineAloud`.
    this.context.logger.debug(`heard "${transcript}" and found nothing to draw in it`);
    this.studio.declineAloud();
  }

  /** Opens the conversation, once, whenever the genie becomes visible. */
  private startStudioTalking(): void {
    if (!this.studio || this.studioTalking) return;
    this.studioTalking = true;
    this.studio.start();
  }

  /** The same rule for the quiz: no question until there is something to see. */
  private startEnglishAsking(): void {
    if (!this.english || this.englishAsking) return;
    this.englishAsking = true;
    this.english.start();
  }

  /**
   * Puts the show where the child is looking.
   *
   * In the preview that is the origin, framed by the camera. In AR there is no
   * framing to speak of — the camera is the child's hand — so the show is
   * staged in the room instead: just above the animal it is about to introduce,
   * a little toward the viewer, turned to face them.
   */
  private stageIntro(): void {
    const intro = this.intro;
    if (!intro) return;
    this.stageShow(intro.object3D, (halfWidth) => intro.layout(halfWidth));
    // **In the show's own coordinates, which is why it is negative.** The show
    // hangs `rise` above the anchor and the animal stands on it, so from inside
    // the show the floor is that far down. Without this the dust clamps the
    // animal's silhouette flat onto the plane at the genie's feet and the
    // hand-over happens behind a sheet rather than behind a dog.
    const { rise, show } = this.introPlace;
    intro.setSurfaceHeight(this.mode === 'ar' ? -rise / show : 0);
  }

  /**
   * Puts a show — the opening one or the studio — where the child is looking.
   *
   * Shared because the two face exactly the same problem: in the preview there
   * is a framed composition to fit into, and in AR there is no framing at all,
   * only a room and a person holding a phone somewhere in it.
   */
  private stageShow(group: Object3D, layout: (halfWidth: number) => void): void {
    if (this.mode === 'ar' && this.stage instanceof ARStage) {
      // **On the anchor, which is the spot that was tapped.** Every mode hangs
      // its show here now. The dog's used to be the exception: it was given a
      // world position read off the anchor plus a third of a metre along world
      // z, and left parented to the scene. Two things followed, and both were
      // reported as one — «فوفو يظهر ليس مكان ما اضغط لكن بعيد اجعله
      // كما في احزر الحرف». World z is a compass bearing, not a direction
      // towards anybody, so the approach pushed him a third of a metre to some
      // arbitrary side of the tap rather than towards the child. And a child of
      // the scene does not follow the anchor, so a second tap moved the room's
      // floor out from under a genie who stayed where he first appeared.
      //
      // The rise is the only thing that still differs, and it is a local offset
      // either way: the dog's show is staged above an animal standing on the
      // floor, the studio *is* the whole scene and sits at the surface. The
      // dog's also has a size of its own, because he is fitted to the picture
      // and the genie beside him is the genie of every other mode.
      if (this.content === 'animal') {
        group.position.set(0, this.introPlace.rise, 0);
        group.scale.setScalar(this.introPlace.show);
      } else {
        group.position.set(0, AR_STUDIO_RISE, 0);
      }
      this.stage.position.add(group);
      layout(AR_INTRO_HALF_WIDTH);
      this.faceShowToViewer(group);
      return;
    }

    group.position.set(0, 0, 0);
    group.rotation.set(0, 0, 0);
    // The camera was framed before the show existed, and `updateFraming` only
    // runs again when the window changes shape — so without this the guide and
    // its stage would keep their constructor defaults forever.
    layout(this.frameHalfWidth);
  }

  /**
   * Turns the show to face the child, about the vertical axis only.
   *
   * Tipping it to look straight at a phone held low would leave the letter
   * lying at an angle the child has to read around; a letter stays upright.
   */
  private faceShowToViewer(group: Object3D): void {
    if (!this.renderer) return;
    this.renderer.viewCamera.getWorldPosition(this.viewerPosition);
    // **Both points in the same frame.** `group.position` is local to its
    // parent and the camera's is not, so subtracting one from the other is only
    // the right angle while the parent sits at the origin unrotated. That was
    // true of the scene root the dog's show used to hang from, and never true
    // of the anchor — which is wherever in the room the child tapped, and which
    // every show hangs from now.
    const parent = group.parent;
    if (parent) parent.worldToLocal(this.viewerPosition);
    group.rotation.y = Math.atan2(
      this.viewerPosition.x - group.position.x,
      this.viewerPosition.z - group.position.z,
    );
  }

  /**
   * Ties the mouth to the sound: the jaw opens as loud as the bark currently is.
   * Measuring the waveform is what keeps the two in sync — a hand-tuned curve
   * can only approximate the attack of a recording.
   */
  private driveJawFromBarks(): void {
    if (this.barks.length === 0) return;

    let loudest = 0;
    this.barks = this.barks.filter((playback) => !playback.finished);
    for (const playback of this.barks) {
      loudest = Math.max(loudest, playback.level);
    }
    this.jaw?.drive(loudest);
  }

  /**
   * The dog does something of its own accord every few seconds.
   *
   * The decision is `AliveClock`'s, which owns no timers and is tested on its
   * own. This is the wiring: it reads the world and carries the answer out.
   */
  private updateAnimalLiveliness(delta: number): void {
    if (this.content !== 'animal' || this.animal?.visible !== true) return;

    const held = this.animator?.playing;
    const act = this.alive.tick(delta, {
      talking: this.animalTalking,
      moving: this.motion?.busy === true,
      canBark: this.canBark(),
      // The same two poses `setOff` has to stand the dog up out of, and for the
      // same reason: these are the ones that end with it off its feet.
      settled: held !== undefined && POSES_OFF_ITS_FEET.has(held),
    });

    if (act === 'bark') this.barkToTheChild();
    else if (act === 'hop') this.motion?.hop(1);
  }

  /**
   * A bark with the ears shut for as long as it lasts.
   *
   * The same guard `sayToChild` puts round the genie's voice, for the same
   * reason: the phone is about to make a noise, and its own microphone is
   * listening. A bark is not a word, so it would not be *understood* as a
   * command — but an open recognition session settles on a pause, and a bark
   * arriving mid-word would end the child's turn for them, halfway through it.
   */
  private barkToTheChild(): void {
    const pattern = this.definition?.barkPattern ?? { count: 2, gapSeconds: 0.26 };
    const seconds = pattern.count * pattern.gapSeconds + 0.4;

    this.animalEars?.setQuiet?.(true);
    this.bark();
    window.setTimeout(() => this.animalEars?.setQuiet?.(false), seconds * 1000);
  }

  private canBark(): boolean {
    return this.definition !== undefined && soundPaths(this.definition, AnimalSound.Bark).length > 0;
  }

  /**
   * The single per-frame entry point. Subsystems that need time are updated from
   * here in a fixed order — nothing subscribes to the ticker on its own.
   */
  private update(frame: FrameInfo, monitor: PerformanceMonitor): void {
    if (!this.renderer || !this.stage) return;
    const startedAt = performance.now();

    // 0. reframe if the window changed shape (in AR the pose comes from the
    //    device, so there is nothing to frame — only tracking to report)
    if (this.mode === 'ar') {
      this.reportTracking();
      this.updatePlacement();
      const xrFrame = this.renderer.currentFrame;
      if (xrFrame) this.light?.read(xrFrame);
      // The opening show turns to keep up with a child who is still finding
      // where to stand. The studio does not, and neither does the quiz: both
      // are placed on a surface, and a thing on a table does not swivel to
      // follow you round it. Turning it every frame took away the one thing
      // augmented reality offers over a video — that you can walk round the
      // letter and see its other side. Each is still turned to face the child
      // once, by `stageShow`, at the moment it is put down.
      if (this.intro?.isPlaying) this.faceShowToViewer(this.intro.object3D);
    } else {
      this.updateFraming();
    }

    // 1. simulate
    this.stage.update(frame.delta);
    this.updateAnimalMotion(frame.delta);
    this.updateAnimalLesson(frame.delta);
    this.updateAnimalLiveliness(frame.delta);
    // The guide billboards itself, so it needs the camera that is actually
    // looking — in a session that is the device's, not ours.
    this.intro?.update(frame.delta, this.renderer.viewCamera);
    this.studio?.update(frame.delta, this.renderer.viewCamera);
    this.keepStudioListening();
    this.english?.update(frame.delta, this.renderer.viewCamera);
    // **The party was built, put in the scene, started — and never ticked.**
    // Nothing in the project called `PartySession.update`, so the genie's fade
    // never advanced and he stayed invisible on his own dance floor, and the
    // floor and the notes never saw a beat. Both halves of «فقرة الموسيقى
    // والحفلة المساعد لا يظهر والأضواء لا تتحرك مع الموسيقى» are this one line.
    //
    // The pulse is read only while something is playing: `read()` returns the
    // last pulse it made when there is no graph, and a stale beat driving the
    // lights is worse than none — they would twitch to music that stopped.
    this.party?.update(
      frame.delta,
      this.music.isPlaying ? this.music.read() : undefined,
      this.renderer.viewCamera,
    );
    // The ears, watched rather than assumed. See `VoiceAnswering.tick`: on the
    // server's silent ears a standing question means open ears, and nothing
    // else notices when they close.
    this.voice?.tick();
    this.publishRoomSound();
    this.animator?.update(frame.delta);
    // 1b. layer generated motion on top — the mixer has just overwritten every
    //     bone, so the jaw must be bent after it, never before.
    this.driveJawFromBarks();
    this.jaw?.update(frame.delta);
    this.gait?.update();
    this.windBuffet?.update(frame.delta);
    // 2. draw
    this.renderer.render(this.stage.scene);
    // 3. measure — the raw interval, not the clamped one the simulation uses,
    //    and how much of it was actually ours.
    monitor.frame(frame.raw, (performance.now() - startedAt) / 1000);
  }

  /**
   * Finds a surface, drops the scene on it, and then keeps it there.
   *
   * The keeping is the part that matters. Everything positioned relative to the
   * session's origin slides as the device corrects its map of the room; an
   * anchor is re-localised against real features every frame, so following its
   * pose is what makes the scene stay on the table rather than drift off it.
   */
  private updatePlacement(): void {
    const stage = this.stage;
    const frame = this.renderer?.currentFrame;
    const referenceSpace = this.renderer?.currentReferenceSpace;
    if (!this.surfaces || !frame || !referenceSpace || !(stage instanceof ARStage)) return;

    // A browser that cannot hit test can never be tapped usefully, so waiting
    // for a tap would wait for ever. Put the scene down and let it be played.
    if (!this.placed && this.surfaces.cannotHitTest) {
      this.placeAhead(stage);
      this.context.bus.emit('ar:animal-placed', { animalId: this.content });
      return;
    }

    // **Nothing appears until the child taps.** There was a clock here: twelve
    // seconds without a surface being chosen and the scene placed itself in
    // front of whoever was holding the phone. It was written for a room that
    // offers nothing — a plain wall, a dark room, a glass table — where a child
    // would otherwise hold a camera for ever, and it was still wrong, because a
    // clock cannot tell that room from a child who is looking at the ring and
    // deciding. Narrowing it to «only count an empty room» was not enough
    // either: «المشهد في الواقع المعزز يتفعل لوحده عندما لا اضغط. اريده فقط ان
    // يتفعل عندما اضغط على مكان ما.»
    //
    // So the clock is gone, and nobody is stranded by its going: a tap now
    // always places something. On the surface under the finger if there is one,
    // and otherwise straight ahead at the fallback distance — see below. The
    // decision is entirely the child's, and it is a decision they cannot fail to
    // make, which is the part the clock was standing in for.

    const { ar } = this.context.config;
    const limits = { min: ar.minPlacementDistance, max: ar.maxPlacementDistance };

    // A tap is answered before anything else, so it can move a scene that is
    // already anchored.
    if (this.placementRequested) {
      this.placementRequested = false;
      const requested = this.surfaces.read(frame, referenceSpace);
      if (requested && isPlaceable(requested.distance, limits) && this.acceptsSurface(requested)) {
        void this.placeOn(requested);
        return;
      }
      // **A tap at a wall, or at nothing, used to be forgotten.** That was
      // survivable only while a clock placed the scene anyway; without one it
      // would be a child tapping a dark room and nothing ever happening. So the
      // first tap of a session always lands: with no surface to put it on, the
      // scene goes straight ahead at the designed distance, and a later tap on a
      // real surface still moves it there.
      if (!this.placed) {
        this.logger.info('placed ahead: the tap found no surface');
        this.placeAhead(stage);
        // The HUD waits on this. Without it the setting-up instruction stays on
        // screen over a lesson that has already started.
        this.context.bus.emit('ar:animal-placed', { animalId: this.content });
        this.context.bus.emit('app:notice', {
          message: 'لم أجد سطحاً — وضعته أمامك. انقر على طاولة لنقله 👆',
          tone: 'info',
        });
        return;
      }
    }

    // Once anchored this is the only thing that runs: follow the surface.
    const anchored = this.surfaces.anchorPose(frame, referenceSpace);
    if (anchored) {
      stage.followAnchor(this.anchorPose.fromArray(anchored));
      this.reticle?.hide();
      return;
    }

    const hit = this.surfaces.read(frame, referenceSpace);
    const usable = hit !== undefined && isPlaceable(hit.distance, limits);

    // The reticle only ever promises where the scene *will* go, so it has no
    // business being on screen once the scene is there. Anchoring is async, and
    // the frames between placing and the anchor arriving would otherwise put it
    // back — leaving a cursor sitting under a genie for the rest of the session.
    if (!usable || this.placed) {
      this.reticle?.hide();
      return;
    }

    // Nothing is placed until the child asks for it. Choosing the spot is the
    // one decision here that is genuinely theirs — it is their table.
    this.reticle?.showAt(this.anchorPose.fromArray(hit.matrix));
  }

  /**
   * Puts the scene where the phone is pointing, on a tap.
   *
   * This is the **only** way the scene is ever placed. Placing it automatically
   * meant guessing, and the guess was wrong in the most ordinary case there is:
   * a phone tilted slightly down meets the floor metres away, so the scene
   * landed across the room where nobody had pointed.
   */
  private moveToSurface(): void {
    // Only remembered here. `select` is a DOM event and fires outside the XR
    // frame callback, where `getFrame()` returns nothing at all — so the actual
    // hit test happens on the next frame, where a frame exists.
    this.placementRequested = true;
    this.setTheDogRight();
  }

  /**
   * Stands the dog up, faces it at the child, and puts it back where it began.
   *
   * **The tap is the way out.** A dog in a room is a thing that gets into
   * states: it walks behind the child, it ends a roll facing a wall, it is
   * asked for a trick at the moment the anchor moves and is left standing in
   * the air beside the floor it was on. Asked for directly — «الكلب عندما
   * يتم وضعه بطريقة خاطئة اريد ان اضغط على الشاشة ليعدل وضعه للطبيعي» and
   * «لو حصل تعليق للكلب اجعل الكبسة ... تعيده لوضع البداية».
   *
   * It is the same gesture that moves the scene, and deliberately so: both are
   * «put this back the way it should be», and a child who has one thing to try
   * when something looks wrong will try it. A tap that misses every surface
   * still does this much, so the gesture is never a no-op.
   *
   * **Natural means facing the player, not facing north.** `DogMotion.reset`
   * on its own restores the heading the mode started in, which is the anchor's
   * forward — a direction that means nothing to somebody who has since walked
   * round the table.
   */
  private setTheDogRight(): void {
    if (this.content !== 'animal' || !this.motion) return;

    // Every piece of unfinished business, dropped: a journey, a walkies, a
    // fetch half-done, and a pose waiting on an exit that will now never come.
    this.following = false;
    this.fetchLeg = undefined;
    this.barkOnArrival = false;
    this.standingUpFor = undefined;

    const spot = this.childSpot();
    this.motion.reset(spot ? Math.atan2(spot.x, spot.z) : 0);
    // Straight to standing, without playing its way out of whatever it held:
    // the point of the tap is that it is immediate.
    this.animator?.play(AnimalClip.Idle, { skipExit: true });
    this.logger.info('the dog was set right by a tap');
  }

  /**
   * Drops the scene onto a surface.
   *
   * The scene keeps **nearly** its real size — about half a metre across, built
   * to sit on a desk — however near or far it is placed. Sizing it by viewing
   * distance keeps it filling the screen, which is the opposite of what makes it
   * look real: a genie that is the same size on screen from every distance is a
   * sticker, not an object on a table.
   *
   * **This note said «real size» flatly, and the code underneath it had not
   * agreed for some time.** `sceneScaleForDistance` was added for «يتم ضبط
   * المشهد حسب الحجم المناسب للمكان» and could multiply the scene by two and a
   * half on a tap that missed the desk, which is how a genie a metre up came to
   * float at two and a half. So how far it may go is said there, for each kind
   * of scene, and what the phone can see of the place has the last word: see
   * `fitToThePlace`.
   */
  private async placeOn(hit: SurfaceHit): Promise<void> {
    const stage = this.stage;
    if (!this.surfaces || !(stage instanceof ARStage)) return;

    this.reticle?.hide();
    this.putDown(stage, this.anchorPose.fromArray(hit.matrix), hit.distance);

    const anchored = await this.surfaces.anchorTo(hit);
    this.logger.info('scene placed', { distance: hit.distance.toFixed(2), anchored });
    this.context.bus.emit('ar:animal-placed', { animalId: this.content });
  }

  /**
   * Stands the scene in front of whoever is holding the phone, when there is no
   * surface to stand it on.
   *
   * **Where the phone points.** It went to the spot the session began facing,
   * on the floor, which is where nobody was looking by then: a child tapped a
   * glass table and was told «وضعته أمامك» about something behind them. Never
   * above their eyes, or a tap at the ceiling hangs it there.
   */
  private placeAhead(stage: ARStage): void {
    const camera = this.renderer?.viewCamera;
    if (!camera) return;
    const distance = this.context.config.ar.fallbackPlacementDistance;
    const ahead = camera.getWorldDirection(new Vector3());
    ahead.y = Math.min(0, ahead.y);
    ahead.setLength(distance).add(camera.getWorldPosition(new Vector3()));
    this.putDown(stage, this.anchorPose.makeTranslation(ahead), distance);
  }

  /** The scene, sized for the spot, standing on it and facing the child. */
  private putDown(stage: ARStage, pose: Matrix4, distance: number): void {
    this.placed = true;
    // Sized before it lands, so that it arrives right rather than appearing and
    // then resizing in front of the child.
    this.fitToThePlace(pose, distance);
    stage.followAnchor(pose);
    // After it, because both are turned towards the child from the new spot. A
    // scene moved to the other side of the table used to keep facing the old one.
    this.setTheDogRight();
    this.stageIntro();
    this.revealStudio();
  }

  /**
   * Chooses the scene's size for the spot, from how far it is and how much of
   * the place the phone can see.
   *
   * A guess only, and only while nobody has had an opinion: see `chosenScale`.
   */
  private fitToThePlace(pose: Matrix4, distance: number): void {
    const camera = this.renderer?.viewCamera;
    if (!camera) return;
    const { ar } = this.context.config;
    const limits = { min: ar.minPlacementDistance, max: ar.maxPlacementDistance };
    const chosen = this.chosenScale.get(this.sceneKind);
    const spot = new Vector3().setFromMatrixPosition(pose);

    let scale: number;
    if (this.content === 'animal') {
      const place = {
        camera,
        spot,
        distance,
        limits,
        dogHeight: this.definition?.heightMeters ?? DOG_HEIGHT_IF_UNKNOWN,
      };
      const guess = fitDogScene(place);
      scale = guess.scene;
      this.introPlace =
        chosen === undefined
          ? guess
          : fitDogScene({ ...place, chosen: { scene: chosen, show: this.introPlace.show } });
    } else if (this.content === 'party') {
      // Two metres of dance floor already. It keeps the dog's narrow band.
      scale = sceneScaleForDistance(distance, limits);
    } else {
      scale = sceneScaleForLetters(camera, spot, distance, limits);
    }
    this.fittedScale = scale;
    if (chosen !== undefined) return;

    this.logger.info('scene fitted to the place', {
      distance: distance.toFixed(2),
      scale: scale.toFixed(2),
    });
    // Announced like the other two, so that the panel's slider is where the
    // scene is: its next touch used to pull the scene back to a stale number.
    this.context.bus.emit('ar:scene-scale', { value: scale, guess: true });
  }

  /**
   * Shows the scene, which stays hidden until it has somewhere real to stand.
   *
   * A genie hovering in mid-air that teleports onto the table when tapped looks
   * like a bug. Arriving *on* the table looks like magic, and it is the same
   * code either way — only the waiting differs.
   */
  private revealStudio(): void {
    if (this.studio) this.studio.object3D.visible = true;
    if (this.animalScaler) {
      this.animalScaler.visible = true;
      // And the show that introduces it, now that there is somewhere to put
      // both. Guarded like the rest: placing twice must not replay it.
      if (!this.intro) this.playIntro();
    }
    // The greeting belongs to this moment, not to the scanning that preceded it.
    this.startStudioTalking();
    if (this.party) {
      this.party.object3D.visible = true;
      this.party.start();
    }
    if (this.english) {
      this.english.object3D.visible = true;
      this.startEnglishAsking();
    }
    // The lesson is not started here. The introduction runs first — the genie,
    // the letter, the guess — and hands over from its own `onFinished`, which
    // is the moment the dog is actually on the table to be talked to.
  }

  /**
   * Publishes "the device knows where it is" as a fact, exactly on change.
   *
   * A lost pose is the difference between an animal glued to the floor and one
   * sliding around the room, and the child needs to be told to move the phone
   * rather than left wondering why the dog is drifting.
   */
  private reportTracking(): void {
    const tracking = this.renderer?.readTracking();
    // `undefined` is "no information", not "lost" — see `readTracking`.
    if (tracking === undefined || tracking === this.tracking) return;
    this.tracking = tracking;
    this.context.bus.emit('ar:tracking-changed', { tracking });
  }

  /**
   * Pulls the camera back until the whole composition fits, and tells the intro
   * how wide the frame actually is.
   *
   * A fixed camera position cannot serve both a narrow phone and a wide desktop
   * window: the same world coordinates that sit near the edge of one land in the
   * middle of the other. Framing a *box* instead, and placing the guide relative
   * to the visible width, makes the layout read the same everywhere.
   */
  private updateFraming(force = false): void {
    if (!this.renderer) return;
    const camera = this.renderer.camera;
    if (!force && Math.abs(camera.aspect - this.framedAspect) < 0.001) return;
    this.framedAspect = camera.aspect;

    const { camera: cameraConfig } = this.context.config.rendering;
    // The studio is a taller scene than an animal: dust on the ground, genie
    // floating well above it.
    // The genie's modes are taller scenes than an animal: dust on the ground
    // and a guide floating well above it. The English quiz is the studio's
    // layout exactly, and framing it as though it were a dog put the guide off
    // the top of the frame.
    const guided = this.content === 'studio' || this.content === 'english' || this.content === 'arabic';
    const composition = guided ? cameraConfig.studioComposition : cameraConfig.composition;
    const halfFov = MathUtils.degToRad(camera.fov) / 2;
    const distance = Math.max(
      composition.height / 2 / Math.tan(halfFov),
      composition.width / 2 / (Math.tan(halfFov) * camera.aspect),
    );

    const [x, y, z] = composition.target;
    camera.position.set(x, y + composition.rise, z + distance);
    camera.lookAt(this.compositionTarget.set(x, y, z));

    this.frameHalfWidth = distance * Math.tan(halfFov) * camera.aspect;
    this.intro?.layout(this.frameHalfWidth);
    this.studio?.layout(this.frameHalfWidth);
    // The quiz lays out exactly as the studio does, and was missed here — so a
    // resize reframed one and left the other where it was.
    this.english?.layout(this.frameHalfWidth);
  }
}
