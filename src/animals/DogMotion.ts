/**
 * Where the animal is, which way it is pointing, and how far off the ground —
 * for the commands its model has no animation for.
 *
 * **Why this exists.** The dog ships one 35.7-second performance containing
 * four usable actions: idle, sit, roll over, shake a paw. It has no walk cycle
 * and no run cycle (see `docs/ASSETS.md`), so nine of the thirteen spoken
 * commands were mapped to clips that do not exist, `supports()` said no, and
 * the dog answered «تعال» — the first thing any child says to a dog, and the
 * headline of the project's own README — with nothing at all. Not a bark, not
 * a word. Silence is indistinguishable from a game that cannot hear.
 *
 * So the motion is generated instead of played. This class owns nothing but
 * numbers: a position on the floor, a heading, and a height. `Game` applies
 * them to the model each frame, and the animator keeps playing the resting
 * clip underneath.
 *
 * **The legs move.** They did not once: the body hopped in short arcs instead,
 * which reads as a toy being bounced rather than an animal walking — reported
 * as «المشي غير جيد وبعيد عن الواقعية». The rig has all four legs
 * jointed (hip, knee, ankle behind; shoulder, elbow, wrist in front), so this
 * class reports a *gait phase* and `GaitGesture` swings them.
 *
 * What is left here is the body's own small rise and fall, at twice the stride
 * frequency, because a trot has two support transitions per cycle. It is a
 * centimetre, not three: the legs carry the walk now.
 *
 * Everything is keyed to *distance travelled*, never to time, so a dog standing
 * still never moves its feet.
 */

/** Radians per second the dog turns on the spot. A dog pivots fast. */
const TURN_RATE = 4.5;

/**
 * How closely it must face a target before it starts moving, in radians.
 *
 * Without this the dog slides sideways while turning, which is the single
 * thing that most makes generated motion look like a bug. It turns first.
 */
const MOVE_CONE = 0.7;

/**
 * Metres of travel in one complete gait cycle.
 *
 * One cycle is every leg returning to where it began — for a trot, two steps
 * of the body. About 46 cm for a dog 55 cm tall, which puts the step length a
 * little under its own shoulder height, where a trotting dog's is.
 */
const GAIT_CYCLE = 0.46;

/**
 * How far the body rises between footfalls, in metres.
 *
 * A trot has two support transitions per cycle, so this runs at twice the
 * stride frequency. One centimetre: the legs do the walking, and a body that
 * also heaves is the toy-being-bounced look this replaced.
 */
const BODY_BOB = 0.01;

/** How high a deliberate jump goes, in metres. */
const HOP_HEIGHT = 0.12;

/**
 * The three parts of one jump, in seconds.
 *
 * A jump was a bare sine arc: the dog rose out of a standing pose and landed
 * back in it, which reads as an object being lifted rather than an animal
 * pushing off — «وكذلك القفز». Real ones have a before and an after:
 * the animal gathers itself, flies, and absorbs the landing. The legs can now
 * be bent, so all three parts exist.
 */
const CROUCH_SECONDS = 0.16;
const FLIGHT_SECONDS = 0.34;
const LANDING_SECONDS = 0.18;
const HOP_SECONDS = CROUCH_SECONDS + FLIGHT_SECONDS + LANDING_SECONDS;

/**
 * How much of a spin's turn counts as a step, in radians per gait cycle.
 *
 * A dog turning on the spot walks its feet round. Frozen legs under a turning
 * body look exactly as wrong as frozen legs under a travelling one.
 */
const SPIN_PER_CYCLE = Math.PI;

/** How quickly the legs stop swinging once motion ends, per second. */
const GAIT_FADE = 4;

/** How fast the body falls back to the floor when motion ends, in m/s. */
const SETTLE_SPEED = 0.6;

/**
 * How near the stopping point counts as arrived, in metres.
 *
 * Not a nicety — without it a journey never ends. The step taken each frame is
 * along the heading, which is only *approximately* towards the target (see
 * `MOVE_CONE`), so the remaining distance approaches the stopping radius
 * asymptotically and never crosses it: the dog creeps by a millionth of a
 * millimetre for ever, and anything waiting for the arrival waits for ever.
 * One centimetre, on a dog 55 of them tall.
 */
const ARRIVAL_SLACK = 0.01;

/**
 * How hard the dog can change its pace, in metres per second per second.
 *
 * Without it the journey ran at one flat speed: full pace on the first frame
 * and nothing on the last. A real animal has mass — it leans into a walk and
 * leans out of it — and the stop was the worse half, because arriving went
 * from 0.6 m/s to a dead stop inside a single frame. Reported as «في حركة تعال
 * اريد ان تكون ايضا سلسة».
 *
 * Chosen against the gait rather than by taste: at a walk of 0.6 m/s this
 * reaches full pace in about a third of a second, which is one bound.
 */
const PACE_CHANGE = 1.8;

/**
 * How far out it starts slowing down, in metres.
 *
 * Deceleration cannot be left to `PACE_CHANGE` alone: braking from a given
 * speed needs a known distance, so the pace is commanded down from here and
 * the acceleration limit merely keeps that command smooth. Two strides, which
 * is what a dog crossing a table has room for.
 */
const SLOWING_RADIUS = 0.2;

/** Radians per second of a spin on the spot. */
const SPIN_RATE = 4.0;

/**
 * How far from where it was put down the animal is allowed to roam, in metres.
 *
 * It was put on a table, or on one patch of floor the child chose. A dog that
 * obeys «تعال» by walking off the edge of the table is worse than one that does
 * not move: the illusion of a real object in the room survives being ignored,
 * and does not survive the dog floating over the carpet.
 */
const MAX_ROAM = 1.5;

export type MotionKind = 'still' | 'travelling' | 'hopping' | 'spinning';

export interface MotionReading {
  /** Metres from where the animal was put down, along the floor. */
  readonly x: number;
  readonly z: number;
  /** Metres above the floor: the body's bob between footfalls, or a jump. */
  readonly lift: number;
  /**
   * Where in the gait cycle the legs are, 0..1. Wraps.
   *
   * Reported rather than applied: this class owns no bones. `GaitGesture`
   * turns it into four swinging legs.
   */
  readonly stridePhase: number;
  /** How much of the leg swing to show, 0..1. Rises and falls with the pace. */
  readonly gaitIntensity: number;
  /** Legs compressed under the body, 0..1: gathering for a jump, or landing. */
  readonly crouch: number;
  /** Legs drawn up, 0..1: airborne. */
  readonly tuck: number;
  /** Heading in radians. Zero faces +Z, which is where a prepared model looks. */
  readonly yaw: number;
  /** True while it is doing something, for whoever wants to wait for the end. */
  readonly busy: boolean;
  /** True on the single frame a journey or a trick finishes. */
  readonly finished: boolean;
}

export interface Destination {
  readonly x: number;
  readonly z: number;
  /** Metres per second. */
  readonly speed: number;
  /** How far away to stop. A dog that arrives *at* you walks through you. */
  readonly stopDistance: number;
}

/**
 * The same destination, pulled back until the animal *stands* inside the area
 * it may roam.
 *
 * Measured where it stops and not at what it was sent towards. Pulling the
 * child's own position back and then stopping short of that counted the gap
 * twice, and a dog called from two metres away took one step and stood still.
 */
function withinReach(destination: Destination): Destination {
  const distance = Math.hypot(destination.x, destination.z);
  const furthest = MAX_ROAM + destination.stopDistance;
  if (distance <= furthest) return destination;
  const scale = furthest / distance;
  return { ...destination, x: destination.x * scale, z: destination.z * scale };
}

/** Shortest signed way round from `from` to `to`, in radians. */
function shortestTurn(from: number, to: number): number {
  let difference = (to - from) % (Math.PI * 2);
  if (difference > Math.PI) difference -= Math.PI * 2;
  if (difference < -Math.PI) difference += Math.PI * 2;
  return difference;
}

export class DogMotion {
  private x = 0;
  private z = 0;
  private yaw = 0;
  private lift = 0;
  /** Position in the gait cycle, 0..1. Advanced by distance, never by time. */
  private stridePhase = 0;
  private gaitIntensity = 0;
  private crouch = 0;
  private tuck = 0;
  private kind: MotionKind = 'still';
  private justFinished = false;

  private destination: Destination | undefined;
  /** Distance covered on the current journey, which is what drives the bounds. */
  private travelled = 0;
  /** Current pace, in m/s. Eased towards what the journey asks for. */
  private pace = 0;

  private hopsLeft = 0;
  private hopElapsed = 0;

  private spinLeft = 0;

  get busy(): boolean {
    return this.kind !== 'still';
  }

  get reading(): MotionReading {
    return {
      x: this.x,
      z: this.z,
      lift: this.lift,
      stridePhase: this.stridePhase,
      gaitIntensity: this.gaitIntensity,
      crouch: this.crouch,
      tuck: this.tuck,
      yaw: this.yaw,
      busy: this.busy,
      finished: this.justFinished,
    };
  }

  /**
   * Sets off towards a point on the floor.
   *
   * The point is clamped into the area the animal is allowed to roam, so a
   * child standing across the room gets a dog that comes as far as it can
   * rather than one that walks out of the scene.
   */
  travelTo(destination: Destination): void {
    this.destination = withinReach(destination);
    this.travelled = 0;
    // From a standstill, so the dog leans into the walk. `retarget` keeps the
    // pace it has, which is the whole reason that method exists.
    this.pace = 0;
    this.kind = 'travelling';
    this.hopsLeft = 0;
    this.spinLeft = 0;
  }

  /**
   * Moves the goalposts of a journey already under way.
   *
   * For following a child who is walking: starting the journey again every
   * frame would reset the distance travelled, and with it the bound that is
   * keyed to that distance — a dog that slides along perfectly flat because it
   * is told sixty times a second that it has only just set off.
   */
  retarget(destination: Destination): void {
    if (this.kind !== 'travelling') {
      this.travelTo(destination);
      return;
    }
    this.destination = withinReach(destination);
  }

  /** Jumps on the spot, `times` times. */
  hop(times = 1): void {
    this.hopsLeft = Math.max(1, Math.floor(times));
    this.hopElapsed = 0;
    this.kind = 'hopping';
    this.destination = undefined;
    this.spinLeft = 0;
  }

  /** Turns on the spot, bouncing: as near to dancing as a dog with no dance gets. */
  spin(turns = 1): void {
    this.spinLeft = Math.max(0, turns) * Math.PI * 2;
    this.kind = 'spinning';
    this.destination = undefined;
    this.hopsLeft = 0;
  }

  /** Stops whatever is happening, without moving the animal. */
  halt(): void {
    this.destination = undefined;
    this.pace = 0;
    this.hopsLeft = 0;
    this.spinLeft = 0;
    this.kind = 'still';
  }

  /**
   * Puts it back where it started, facing `facing`.
   *
   * The default is the heading it was built with. A caller that knows where the
   * child is standing passes `atan2(childX, childZ)` instead — the same
   * expression a journey uses to aim itself — because the pose a dog should be
   * found in is a pose relative to the person looking at it, not to the room.
   */
  reset(facing = 0): void {
    this.halt();
    this.x = 0;
    this.z = 0;
    this.yaw = facing;
    this.lift = 0;
    this.stridePhase = 0;
    this.gaitIntensity = 0;
    this.crouch = 0;
    this.tuck = 0;
    this.justFinished = false;
  }

  update(delta: number): MotionReading {
    this.justFinished = false;
    if (delta <= 0) return this.reading;

    switch (this.kind) {
      case 'travelling':
        this.advanceJourney(delta);
        break;
      case 'hopping':
        this.advanceHops(delta);
        break;
      case 'spinning':
        this.advanceSpin(delta);
        break;
      case 'still':
        this.settle(delta);
        break;
    }
    return this.reading;
  }

  private advanceJourney(delta: number): void {
    const destination = this.destination;
    if (!destination) {
      this.finish();
      return;
    }

    const dx = destination.x - this.x;
    const dz = destination.z - this.z;
    const distance = Math.hypot(dx, dz);
    const remaining = distance - destination.stopDistance;
    if (remaining <= ARRIVAL_SLACK) {
      this.finish();
      return;
    }

    const wanted = Math.atan2(dx, dz);
    const turn = shortestTurn(this.yaw, wanted);
    const turnStep = TURN_RATE * delta;
    this.yaw += Math.abs(turn) <= turnStep ? turn : Math.sign(turn) * turnStep;

    // Turn first, then travel: the remaining angle is measured *after* the turn
    // so a dog already facing the right way sets off on the same frame.
    if (Math.abs(shortestTurn(this.yaw, wanted)) < MOVE_CONE) {
      // Full pace in the middle of the journey, less than full once the
      // stopping point is within `SLOWING_RADIUS` — and the change itself is
      // rate-limited, so neither end of the journey is a step change in speed.
      const wantedPace =
        destination.speed * Math.min(1, Math.max(0, remaining / SLOWING_RADIUS));
      const change = PACE_CHANGE * delta;
      this.pace += Math.min(Math.abs(wantedPace - this.pace), change) * Math.sign(wantedPace - this.pace);
      const step = Math.min(this.pace * delta, remaining);
      this.x += Math.sin(this.yaw) * step;
      this.z += Math.cos(this.yaw) * step;
      this.travelled += step;
    } else {
      // Turning on the spot is not travelling: bleed the pace off so a dog
      // that is handed a new target mid-stride does not carry its old speed
      // sideways through the turn.
      this.pace = Math.max(0, this.pace - PACE_CHANGE * delta);
    }

    // Keyed to distance, so the feet freeze with the dog rather than running
    // on the spot while it turns.
    this.stridePhase = (this.travelled / GAIT_CYCLE) % 1;
    // The legs swing as hard as the dog is actually moving, so the lean into a
    // walk and the braking at the end are in the feet as well as the speed.
    this.gaitIntensity = destination.speed > 0 ? Math.min(1, this.pace / destination.speed) : 0;
    this.crouch = 0;
    this.tuck = 0;
    // Twice the stride frequency: a trot lifts the body at each of the two
    // support transitions in a cycle, not once.
    this.lift = Math.abs(Math.sin(Math.PI * 2 * this.stridePhase)) * BODY_BOB * this.gaitIntensity;
  }

  private advanceHops(delta: number): void {
    this.hopElapsed += delta;
    while (this.hopElapsed >= HOP_SECONDS && this.hopsLeft > 0) {
      this.hopElapsed -= HOP_SECONDS;
      this.hopsLeft -= 1;
    }
    if (this.hopsLeft <= 0) {
      this.lift = 0;
      this.crouch = 0;
      this.tuck = 0;
      this.finish();
      return;
    }

    // The legs stay where the walk left them; a jump is not a stride.
    this.gaitIntensity = 0;
    const t = this.hopElapsed;

    if (t < CROUCH_SECONDS) {
      // Gathering. The paws stay planted and the body sinks over them, which
      // is what `crouch` means to `GaitGesture` — bent legs, not a sunk root.
      this.crouch = t / CROUCH_SECONDS;
      this.tuck = 0;
      this.lift = 0;
      return;
    }

    const afterCrouch = t - CROUCH_SECONDS;
    if (afterCrouch < FLIGHT_SECONDS) {
      const flight = afterCrouch / FLIGHT_SECONDS;
      this.lift = Math.sin(Math.PI * flight) * HOP_HEIGHT;
      // The push-off straightens the legs out of the crouch over the first
      // part of the rise; then they draw up under the body at the apex and
      // reach for the ground again before it arrives.
      this.crouch = Math.max(0, 1 - flight * 4);
      this.tuck = Math.sin(Math.PI * flight) ** 2;
      return;
    }

    // Down. The landing is absorbed and then let out, so the dog does not
    // arrive rigid — the half of a jump that was missing entirely.
    const landing = (afterCrouch - FLIGHT_SECONDS) / LANDING_SECONDS;
    this.lift = 0;
    this.tuck = 0;
    this.crouch = landing < 0.35 ? landing / 0.35 : Math.max(0, 1 - (landing - 0.35) / 0.65);
  }

  private advanceSpin(delta: number): void {
    const step = Math.min(SPIN_RATE * delta, this.spinLeft);
    this.yaw += step;
    this.spinLeft -= step;
    // Stepping while it turns, keyed to the turn itself for the same reason the
    // walk is keyed to distance.
    this.stridePhase = (this.stridePhase + step / SPIN_PER_CYCLE) % 1;
    this.gaitIntensity = 1;
    this.crouch = 0;
    this.tuck = 0;
    this.lift = Math.abs(Math.sin(Math.PI * 2 * this.stridePhase)) * BODY_BOB;
    if (this.spinLeft <= 0) {
      this.lift = 0;
      this.finish();
    }
  }

  /** Back to the floor, quickly, whenever motion has ended mid-arc. */
  private settle(delta: number): void {
    // The legs stop swinging over a few frames rather than in one. Stopping a
    // gait dead is the one thing that gives a generated walk away.
    if (this.gaitIntensity > 0) {
      this.gaitIntensity = Math.max(0, this.gaitIntensity - GAIT_FADE * delta);
    }
    if (this.crouch > 0) this.crouch = Math.max(0, this.crouch - GAIT_FADE * delta);
    if (this.tuck > 0) this.tuck = Math.max(0, this.tuck - GAIT_FADE * delta);
    if (this.lift <= 0) return;
    this.lift = Math.max(0, this.lift - SETTLE_SPEED * delta);
  }

  private finish(): void {
    this.destination = undefined;
    // Arrived, so there is no pace left to carry. Not cosmetic: a leftover
    // pace is the speed the *next* journey would start from, which would undo
    // the lean-in on every trip after the first.
    this.pace = 0;
    this.kind = 'still';
    this.justFinished = true;
  }
}
