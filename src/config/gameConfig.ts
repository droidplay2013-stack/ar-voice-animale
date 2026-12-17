import { LogLevel } from '@/core/Logger';

/**
 * Every tunable number in the game. Nothing may hardcode these values.
 * Target device for all budgets: Xiaomi Redmi Note 10 Pro (Adreno 618).
 */
export interface GameConfig {
  readonly logLevel: LogLevel;
  readonly ar: {
    /** WebXR features requested for the AR session (phase 2-3). */
    readonly requiredFeatures: readonly string[];
    readonly optionalFeatures: readonly string[];
    /** Metres. Placement further than this is rejected as unreliable. */
    readonly maxPlacementDistance: number;
    /**
     * Metres. Placement nearer than this is rejected: a hit this close is the
     * hand holding the phone, not a surface anyone meant to draw on.
     */
    readonly minPlacementDistance: number;

    /**
     * Metres in front of the viewer where the animal stands until hit testing
     * lands in phase 3. `local-floor` puts y = 0 on the real floor, so only the
     * distance has to be guessed.
     */
    readonly fallbackPlacementDistance: number;
    /**
     * Metres. How high the device is assumed to be held when the session
     * cannot give us a floor-relative space, so the animal still lands on the
     * ground instead of standing in mid-air at chest height.
     */
    readonly assumedEyeHeight: number;
  };
  readonly rendering: {
    /** Hard cap on devicePixelRatio — the single biggest FPS lever on mid-range phones. */
    readonly maxPixelRatio: number;
    readonly antialias: boolean;
    readonly shadows: boolean;
    readonly targetFps: number;
    readonly camera: {
      readonly fov: number;
      readonly near: number;
      readonly far: number;
      /**
       * The box the preview camera frames, in metres. The camera pulls back
       * until this fits, so the same layout reads correctly on a narrow phone
       * and a wide desktop window instead of clustering in the middle of one.
       * In AR the pose comes from the device and none of this applies.
       */
      readonly composition: {
        readonly width: number;
        readonly height: number;
        readonly target: readonly [number, number, number];
        /** How far above the target the camera sits. */
        readonly rise: number;
      };
      /**
       * The same idea for the genie's studio, which is a taller scene: the dust
       * rests on the ground and the genie floats well above it, so the box that
       * has to fit is nothing like the one that frames an animal.
       */
      readonly studioComposition: {
        readonly width: number;
        readonly height: number;
        readonly target: readonly [number, number, number];
        readonly rise: number;
      };
    };
  };
  readonly guide: {
    /**
     * Let the *device's own* speech synthesis read lines that have no recording.
     *
     * Off, and deliberately so: Arabic synthetic voices are missing on most
     * Android phones and sound like an adult reading a form on the rest. This
     * does **not** gate the recorded voice — every line in the offline phrase
     * bank was sung by a real voice at build time and always plays. It gates
     * only the fallback for lines a language model invented, which are better
     * read on screen in silence than said badly.
     */
    readonly speech: boolean;
  };
  readonly voice: {
    readonly locale: string;
    readonly interimResults: boolean;
    /** Restart recognition automatically when the browser ends the session early. */
    readonly autoRestart: boolean;
    /** Below this confidence the utterance is treated as "not understood". */
    readonly minConfidence: number;
    /**
     * Silent rounds allowed while a question is on the screen.
     *
     * Each costs a listening tone on Android, so the recogniser's own default
     * is small — three — for the dog, which waits on a child who may have
     * wandered off. A child looking at four letters has just been *asked*
     * something and is entitled to think, so the quiz raises it. Cutting it to
     * three for everything closed the ears mid-question and broke answering
     * aloud outright.
     *
     * **Ten was a burst.** Reported as «يطنطن بشكل متتالي» after every
     * drawing, and the arithmetic is plain: a child playing with the effects
     * instead of answering spent all ten rounds in a few seconds, which is ten
     * tones back to back. Five, with the recogniser now backing off after each
     * silent round, keeps the ears armed for about half a minute and spaces
     * the tones out across it — and when they do close, the chip invites a tap
     * rather than going quietly dead.
     */
    readonly questionSilenceBudget: number;
  };
  readonly ai: {
    readonly enabled: boolean;
    /** Backend proxy endpoint. The browser never holds an API key — see docs/AI.md. */
    readonly proxyUrl: string;
    readonly timeoutMs: number;
  };
  readonly audio: {
    readonly fftSize: number;
    readonly beatMinIntervalMs: number;
  };
}

export const gameConfig: GameConfig = Object.freeze({
  logLevel: import.meta.env.DEV ? LogLevel.Debug : LogLevel.Warn,
  ar: {
    requiredFeatures: ['hit-test'],
    // `local-floor` has to be asked for: a session grants only `viewer` and
    // `local` on its own, so without it `requestReferenceSpace('local-floor')`
    // — which three.js calls while binding the session — rejects, and AR dies
    // *after* the child has already allowed the camera.
    //
    // Optional, not required, so a device that cannot offer a floor still gets
    // AR; `WorldRenderer.attachSession` asks the session what it actually got
    // and the stage drops to `assumedEyeHeight` when the answer is "no floor".
    // `anchors` is what makes a placed scene stay where it was put: the device
    // re-localises an anchor against real features every frame. Optional, so a
    // browser without it still gets a game — one that drifts, as everything did
    // before anchoring existed.
    optionalFeatures: ['local-floor', 'anchors', 'dom-overlay', 'light-estimation'],
    maxPlacementDistance: 5,
    minPlacementDistance: 0.25,

    fallbackPlacementDistance: 1.6,
    assumedEyeHeight: 1.4,
  },
  rendering: {
    maxPixelRatio: 2,
    antialias: true,
    shadows: false,
    targetFps: 60,
    camera: {
      fov: 55,
      near: 0.05,
      far: 30,
      /**
       * The guide's modes in the flat preview: the studio and the English quiz.
       *
       * Retuned for a **desk-scale** scene. These numbers were set when the
       * studio was room-sized, and stayed behind when it shrank to something
       * that stands on a table — a frame 1.4 m tall around a scene 28 cm tall
       * put the genie in the bottom corner as a speck. Nobody saw it because
       * the simulator supplies AR and the flat path is only reached when AR
       * genuinely fails.
       *
       * The scene spans about 52 cm across and 28 cm up, so this frames a
       * little more than that and centres on its middle rather than its floor.
       */
      studioComposition: {
        width: 0.72,
        height: 0.46,
        target: [0, 0.14, 0] as const,
        rise: 0.06,
      },
      composition: {
        // Centred on the animal, not above it: framing the box around y = 0.4
        // left a third of the frame empty over its head and put its paws on the
        // bottom edge. The extra height is breathing room — the animal should
        // stand in the shot, not fill it.
        // Width only has to hold the guide and the letter it draws beside
        // itself (~0.7 m together). Demanding more than that costs nothing on a
        // wide window — the height decides the framing there — but on a
        // portrait phone it forces the camera to retreat until the animal is a
        // speck in the middle of a very tall frame.
        width: 0.95,
        height: 1.05,
        target: [0, 0.32, 0] as const,
        rise: 0.14,
      },
    },
  },
  guide: {
    speech: false,
  },
  voice: {
    // **Worth trying other values on a real child.** This is the one knob on
    // the layer the project does not own: the audio goes to Google's servers
    // and comes back as text, and which Arabic model answers is decided by
    // this string alone. Their Egyptian model is trained on far more speech
    // than any other, and a four-year-old's consonants are closer to every
    // dialect than to none — so `ar-EG` is a real candidate even outside
    // Egypt, as is the child's own `ar-LB` or `ar-SY`. There is no way to tell
    // from here which wins; there is only trying them.
    // `||`, not `??`: an env var that is present but empty is the likeliest
    // way this is got wrong, and an empty `lang` is not a harmless default —
    // the engine falls back to the browser's own language, which on a laptop
    // is usually English, and every Arabic letter name comes back as nonsense
    // no matcher can rescue.
    locale: import.meta.env['VITE_VOICE_LOCALE'] || 'ar-SA',
    interimResults: true,
    autoRestart: true,
    minConfidence: 0.4,
    questionSilenceBudget: 5,
  },
  ai: {
    // On by default, and harmless when there is no proxy behind it: the guide
    // falls back to the scripted brain after two failed calls and stays there
    // for the session. Set VITE_AI_ENABLED=false to skip even those two.
    enabled: import.meta.env['VITE_AI_ENABLED'] !== 'false',
    proxyUrl: import.meta.env['VITE_AI_PROXY_URL'] ?? '/api/guide',
    // Longer than this and a child has already decided the genie is broken.
    timeoutMs: 4000,
  },
  audio: {
    fftSize: 1024,
    beatMinIntervalMs: 250,
  },
});
