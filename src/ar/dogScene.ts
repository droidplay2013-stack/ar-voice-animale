import type { Camera, Vector3 } from 'three';
import { GUIDE_LOCAL_HEIGHT, LETTER_LOCAL_HEIGHT } from '@/fx/IntroShow';
import { OPENING_LETTER_HEIGHT } from '@/fx/letterSize';
import {
  MOST_LETTER_FIT,
  roomAbove,
  roomAcross,
  sceneScaleForDistance,
  type PlacementLimits,
} from './placement';

/**
 * Fitting the dog's scene into what the phone can see of the place.
 *
 * **Everything in it was a fixed size at a fixed height, and neither was ever
 * looked at from where the child stands.** The genie floated a metre above the
 * spot that was tapped. Over a floor that is what was asked for. Over a desk it
 * is a metre above the *desk*, and a phone pointed at a desk an arm's length
 * away shows about a third of a metre above it. So «ما هذا الحرف؟» was asked by
 * nobody, about a letter that was not on the screen, and the dog that followed
 * was cut off at the eyes: «لا زال تموضع المشهد غير مريح وكبير وعالي».
 *
 * So the picture decides, once, at the tap. On a desk the dog is a toy that
 * fits on it, and on a floor he is the size of a dog.
 */

/**
 * The most the genie's face floats above the tapped spot, in metres.
 *
 * Asked for in these words: «فوفو يظهر عاليا جدا. اجعله على بعد متر عن الأرض».
 * It is a ceiling now rather than the height itself: a metre is only ever in
 * the picture over a floor some way off, and a genie nobody can see is at no
 * height at all.
 */
export const MOST_GUIDE_HEIGHT = 1;

/** Where his face goes in the picture: half-way up the half above the spot. */
const GUIDE_IN_PICTURE = 0.5;

/**
 * Where the top of the dog's head goes in the picture.
 *
 * Under two thirds of the way up, because the buttons live in the last third
 * and a dog wearing them is not one anybody can look at.
 */
const DOG_IN_PICTURE = 0.65;

/**
 * The smallest the dog is ever made, as a share of his designed size.
 *
 * Twenty centimetres. A window much wider than it is tall sees almost nothing
 * above a desk, and a dog who fitted into that would be a mouse.
 */
const LEAST_DOG = 0.36;

/**
 * How big the genie and his letter are here, beside the size they are in the
 * letter quiz.
 *
 * Smaller, because there they are the whole scene and here they introduce
 * somebody: at the quiz's size he stood wider than the dog he was presenting.
 */
const SHOW_SHARE = 0.8;

/**
 * What the two of them need across, in metres at the show's designed size.
 *
 * His hands to the far side of the widest letter is 58 centimetres; the rest is
 * the air that keeps either of them off the edge of the glass.
 */
const SHOW_WIDTH = 0.64;

/** How low the genie may hang before the letter beside him touches the surface. */
const LEAST_GUIDE_HEIGHT =
  GUIDE_LOCAL_HEIGHT - LETTER_LOCAL_HEIGHT + OPENING_LETTER_HEIGHT / 2 + 0.01;

export interface DogScenePlace {
  readonly camera: Camera;
  /** The tapped spot, in the room's metres. */
  readonly spot: Vector3;
  /** How far the spot is from the phone, in metres. */
  readonly distance: number;
  readonly limits: PlacementLimits;
  /** How tall the dog is at his designed size, in metres. */
  readonly dogHeight: number;
  /**
   * Sizes somebody already settled by hand. Nothing here overrules them: only
   * the height is worked out again, because the place is new and the size is not.
   */
  readonly chosen?: { readonly scene: number; readonly show: number };
}

export interface DogSceneFit {
  /** How big everything standing on the spot is. The dog's own size. */
  readonly scene: number;
  /**
   * How big the opening show is on top of that.
   *
   * Its own, because the genie and the letter are not the dog. Shrunk along
   * with him they would be too small to read.
   */
  readonly show: number;
  /** How far above the spot the show hangs, in the scene's own units. */
  readonly rise: number;
}

/** Sizes and hangs the dog's scene for the spot it is about to stand on. */
export function fitDogScene(place: DogScenePlace): DogSceneFit {
  const { camera, spot, distance, limits, dogHeight, chosen } = place;

  const scene =
    chosen?.scene ??
    Math.max(
      LEAST_DOG,
      Math.min(
        sceneScaleForDistance(distance, limits),
        roomAbove(camera, spot, DOG_IN_PICTURE) / dogHeight,
      ),
    );

  const room = Math.min(MOST_GUIDE_HEIGHT, roomAbove(camera, spot, GUIDE_IN_PICTURE));
  const show =
    chosen?.show ??
    Math.min(
      SHOW_SHARE * sceneScaleForDistance(distance, limits, MOST_LETTER_FIT),
      roomAcross(camera, spot, room) / SHOW_WIDTH,
    ) / scene;

  const height = Math.max(LEAST_GUIDE_HEIGHT * scene * show, room);
  // From metres above the spot back to where the show's own floor has to be.
  return { scene, show, rise: height / scene - GUIDE_LOCAL_HEIGHT * show };
}

/**
 * How much of the way to the child is left when the dog has come, and the
 * nearest he ever stops, in the scene's own units.
 *
 * **He used to stop 45 centimetres off, whatever the place.** On a desk that is
 * under the phone: a child who called him watched him walk out of the bottom of
 * the picture, and on the laptop he filled it. Leaving a share of the way
 * instead means that he always comes and is always still there to be seen:
 * nearer and larger, and whole. Seven tenths and not six: at six his paws were
 * behind the button the child presses to talk to him.
 *
 * Counted from his own spot and not from where he stands now, so a second «تعال»
 * finds him already there rather than one step nearer every time.
 */
const LEFT_TO_GO = 0.7;
const NEAREST = 0.7;

export function comingGap(spotToChild: number): number {
  return Math.max(NEAREST, spotToChild * LEFT_TO_GO);
}
