import { AnimalClip, AnimalSound } from '@/animals/Animal';
import type { JawSettings } from '@/animals/JawGesture';
import type { GaitSettings } from '@/animals/GaitGesture';

/**
 * How a logical clip maps onto the model's own animation data:
 *
 *  - `'Walk'` — the model ships a clip with that name.
 *  - `{ clip, from, to }` — the model ships one long timeline holding several
 *    actions, and this is the second range to slice out of it.
 */
export type ClipRef =
  | string
  | {
      readonly clip: string;
      readonly from: number;
      readonly to: number;
      /**
       * Where the *natural* exit from this pose ends, when the artist animated
       * one. Leaving the clip plays `to -> exitTo` forward instead of cutting,
       * so a sitting dog stands up the way it was animated to.
       *
       * Omit it and the animator rewinds the clip instead, which also works but
       * looks like film run backwards.
       */
      readonly exitTo?: number;
    };

/**
 * The single place asset paths are allowed to live.
 *
 * Adding an animal = adding an entry here + (optionally) one `Animal`
 * implementation. See docs/ADDING_AN_ANIMAL.md. Licensing for every file listed
 * here must be recorded in docs/ASSETS.md.
 */
export interface AnimalDefinition {
  readonly id: string;
  /** Arabic display name, shown to the child. */
  readonly displayName: string;
  /** Words a child may use to address this animal ("يا كلب"). Used by the parser in phase 8. */
  readonly arabicAliases: readonly string[];
  /** Path relative to `public/`, resolved by the AssetManager. */
  readonly modelPath: string;
  /**
   * Real-world height in metres. The model is scaled to this on load, so a
   * download in arbitrary units still looks right standing on a real floor.
   */
  readonly heightMeters: number;
  /** Rotation applied on load when the model does not face +Z. */
  readonly yawOffsetDegrees?: number;
  /** Metres per second used by locomotion commands. */
  readonly walkSpeed: number;
  readonly runSpeed: number;
  /** Logical clip -> the model's animation data. Missing entries mean "unsupported". */
  readonly clips: Partial<Record<AnimalClip, ClipRef>>;
  /**
   * Logical sound -> file path(s) relative to `public/`. Give several and one is
   * picked at random each time, so a repeated bark never sounds like a machine.
   */
  readonly sounds: Partial<Record<AnimalSound, string | readonly string[]>>;
  /** Rigged jaw, used to generate a mouth movement for barking. */
  readonly jaw?: JawSettings;
  /** Rigged legs, used to generate a walk the model has no clip for. */
  readonly gait?: GaitSettings;
  /** Shape of one bark: dogs rarely bark once — "woof woof" is the natural unit. */
  readonly barkPattern?: {
    readonly count: number;
    /** Seconds between barks. Jittered slightly so repeats never sound looped. */
    readonly gapSeconds: number;
  };
  /** The letter the guide draws before this animal appears — "ك" for "كلب". */
  readonly introLetter?: string;
  /** Credit line required by the asset licence, shown in the credits screen. */
  readonly attribution?: string;
  /** False while an animal is scaffolded but its assets are not in the repo yet. */
  readonly available: boolean;
}

/**
 * The dog ships one continuous 35.73 s performance rather than named clips, so
 * every entry below is a slice of it. The ranges were derived by tracking the
 * rig's centre of gravity — height, travel and pitch — over the timeline; see
 * docs/ASSETS.md for the measurements.
 *
 * The body never travels forward and returns, i.e. **there is no walk or run
 * cycle**, so `Walk`/`Run` are deliberately absent until phase 5 provides a gait.
 */
const DOG_TIMELINE = 'Animation';

export const ANIMALS: readonly AnimalDefinition[] = Object.freeze([
  {
    id: 'dog',
    displayName: 'الكلب',
    arabicAliases: ['كلب', 'الكلب', 'كلبي'],
    modelPath: 'assets/animals/dog/dog.gltf',
    heightMeters: 0.55,
    walkSpeed: 0.6,
    runSpeed: 1.4,
    clips: {
      // Corrected against what the clips actually look like on screen — the
      // curve analysis had Sit and RollOver the wrong way round. Use the
      // timeline scrubber in the preview HUD before changing these numbers.
      [AnimalClip.Idle]: { clip: DOG_TIMELINE, from: 22.0, to: 35.5 },
      // **Read off the curves, not guessed.** The body's own height (the
      // `COG_jnt` translation, against a standing height of 24.31) says where
      // every phase of this motion really is:
      //
      //   1.48          the drop begins, still at full standing height
      //   2.23          bottom of the flop, 10.64 — the artist's anticipation
      //   2.94 – 5.64   **the settled sit, dead flat at 12.876**
      //   5.65 – 6.19   a small shift in the seat
      //   6.19 – 6.56   up, overshooting to 25.20
      //   7.20          landed, 24.34 — standing again
      //
      // The old numbers cut all three boundaries in the wrong place, and a
      // child saw every one of them: `from: 1.6` was already 0.37 into the
      // drop, so the dog snapped into a half-crouch; `to: 6.0` parked the
      // one-shot at 13.37, in the middle of the shift rather than in the sit,
      // which is the freeze reported as «الانميشن تعلق»; and `exitTo: 6.9`
      // stopped at 25.13 — 0.8 *above* standing, the dog held in mid-air —
      // before cutting to Idle at 24.31, which is «يقوم بقطع».
      //
      // Each new boundary now lands on a pose the animation actually holds:
      // 1.45 matches Idle's height to within 0.06, so sitting starts from a
      // real stand; 5.60 is inside the flat hold; 7.20 matches Idle to within
      // 0.03, so getting up and returning to Idle is one continuous move.
      // **The sit, and it was hiding in the roll-over all along.**
      //
      // «الجلوس هي في نهاية الدحرجة» — and that is true: the pose the roll
      // settles into and holds for six and a half seconds is haunches down,
      // chest and elbows on the floor, head up at 0.398 against 0.703
      // standing. A child reads that as sitting.
      //
      // But the roll is not the only way in. Measured against that held pose,
      // the dog passes through it 0.9 cm away at **8.80** — on its way down,
      // before any rolling — and 8.44 is full standing height. So sitting is
      // the artist's own 0.36-second descent, with no roll in it.
      //
      // **No `exitTo` on purpose.** Forward from 8.80 leads into the roll, so
      // the way out is the way in, reversed: `AnimalAnimator` rewinds the
      // window when a clip has no animated exit, which stands the dog back up
      // through the artist's own motion played backwards.
      [AnimalClip.Sit]: { clip: DOG_TIMELINE, from: 8.44, to: 8.8 },
      [AnimalClip.LieDown]: { clip: DOG_TIMELINE, from: 1.45, to: 5.6, exitTo: 7.2 },
      [AnimalClip.RollOver]: { clip: DOG_TIMELINE, from: 8.6, to: 17.0 },
      [AnimalClip.ShakePaw]: { clip: DOG_TIMELINE, from: 17.2, to: 21.4 },
      // `Stand` is intentionally absent: this model has no separate standing
      // action, and Idle already is the resting state. Duplicating it as two
      // buttons only confused things.
    },
    sounds: {
      [AnimalSound.Bark]: [
        'assets/animals/dog/audio/bark-1.sound',
        'assets/animals/dog/audio/bark-2.sound',
        'assets/animals/dog/audio/bark-3.sound',
      ],
    },
    // The model ships no bark animation, so the mouth movement is generated
    // from the rigged jaw and driven by the loudness of the bark itself.
    // Axis, angle and sensitivity are rig- and recording-specific.
    // `limitDegrees` comes from the model's own animation: across 885 keyframes
    // the artist never rotates this jaw past ~15°, and forcing it further tears
    // the mesh open around the hinge.
    jaw: {
      bone: 'jaw_jnt.41_39',
      axis: 'x',
      angleDegrees: 12,
      limitDegrees: 15,
      sensitivity: 4,
      release: 0.25,
      durationSeconds: 0.18,
    },
    // The walk, generated the same way: the model has no walk cycle, but it has
    // four fully jointed legs. A trot — diagonal pairs together, so two phase
    // values — because it is what a dog actually uses to cross a room, and what
    // a child recognises as a dog moving.
    //
    // `foldSign` is per pair and not per side: a dog's elbow folds backwards and
    // its stifle forwards. The swing axis is not configured at all; it is
    // measured off the bind pose, because this rig's two sides were mirrored and
    // the left knee does not share the right knee's local axis.
    gait: {
      legs: [
        { swing: 'L_shoulder_jnt.105_103', fold: 'L_elbow_jnt.106_104', phase: 0, foldSign: -1 },
        { swing: 'R_hip_jnt.14_12', fold: 'R_knee_jnt.15_13', phase: 0, foldSign: 1 },
        { swing: 'R_shoulder_jnt.115_113', fold: 'R_elbow_jnt.116_114', phase: 0.5, foldSign: -1 },
        { swing: 'L_hip_jnt.24_22', fold: 'L_knee_jnt.25_23', phase: 0.5, foldSign: 1 },
      ],
      swingDegrees: 23,
      foldDegrees: 26,
      crouchDegrees: 22,
      tuckDegrees: 34,
    },
    barkPattern: { count: 2, gapSeconds: 0.26 },
    introLetter: 'ك',
    attribution:
      'This work is based on "Animated Dog Sits Rolls Over Shake Paw" by LasquetiSpice, licensed under CC-BY-4.0.',
    available: true,
  },
]);

export const DEFAULT_ANIMAL_ID = 'dog';

export function getAnimalDefinition(id: string): AnimalDefinition | undefined {
  return ANIMALS.find((animal) => animal.id === id);
}

/** Resolves an Arabic alias ("كلب") to an animal id. Used by the command parser. */
export function findAnimalIdByAlias(word: string): string | undefined {
  const normalized = word.trim();
  return ANIMALS.find((animal) => animal.arabicAliases.includes(normalized))?.id;
}

/**
 * The letter the genie asks for before this animal appears, and the word that
 * answers it — «ك» and «كلب».
 *
 * Both are here, together, because three places have to agree on them: the
 * introduction that says the line, the baker that records it, and the test that
 * checks the bank covers it. When those drifted apart the failure was silent in
 * the worst direction — the baker records a sentence the game never says, the
 * game says one nobody recorded, and the genie goes quiet at the greeting.
 */
export function introLetterOf(animal: AnimalDefinition): string {
  return animal.introLetter ?? animal.displayName.slice(-1);
}

/** «الكلب» names the animal; «كلب» is what a child calls it. */
export function introWordOf(animal: AnimalDefinition): string {
  return animal.displayName.replace(/^ال/, '');
}
