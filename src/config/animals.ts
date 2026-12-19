import { AnimalClip, AnimalSound } from '@/animals/Animal';
import type { JawSettings } from '@/animals/JawGesture';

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
      // 1.6-2.3 lowers into the sit, 2.3-6.0 holds it, 6.0-6.9 is the animated
      // stand-up — played when the dog is asked to do something else.
      [AnimalClip.Sit]: { clip: DOG_TIMELINE, from: 1.6, to: 6.0, exitTo: 6.9 },
      [AnimalClip.RollOver]: { clip: DOG_TIMELINE, from: 8.6, to: 17.0 },
      [AnimalClip.ShakePaw]: { clip: DOG_TIMELINE, from: 17.2, to: 21.4 },
      // `Stand` is intentionally absent: this model has no separate standing
      // action, and Idle already is the resting state. Duplicating it as two
      // buttons only confused things.
    },
    sounds: {
      [AnimalSound.Bark]: [
        'assets/animals/dog/audio/bark-1.mp3',
        'assets/animals/dog/audio/bark-2.mp3',
        'assets/animals/dog/audio/bark-3.mp3',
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
