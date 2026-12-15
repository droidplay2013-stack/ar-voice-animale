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
 * **The legs do not move, so the body hops.** A static pose sliding across a
 * table reads as a toy being pushed. The same pose rising and falling in short
 * arcs reads as a small animal bounding over — children recognise a hop
 * instantly, and it is honest about what the model can do rather than
 * pretending to a gait it does not have. The arcs are keyed to *distance
 * travelled*, never to time, so a dog standing still never bobs.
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

/** Metres between one bound and the next. */
const STRIDE = 0.32;

/** How high the body rises mid-bound, in metres, for a 55 cm dog. */
const BOUND_HEIGHT = 0.035;

/** How high a deliberate jump goes, in metres. */
const HOP_HEIGHT = 0.12;

/** How long one jump takes, in seconds. */
const HOP_SECONDS = 0.45;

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
  /** Metres above the floor: the arc of a bound or a jump. */
  readonly lift: number;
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

/** The same destination, pulled back into the area the animal may roam. */
function withinReach(destination: Destination): Destination {
  const distance = Math.hypot(destination.x, destination.z);
  if (distance <= MAX_ROAM) return destination;
  const scale = MAX_ROAM / distance;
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
  private kind: MotionKind = 'still';
  private justFinished = false;

  private destination: Destination | undefined;
  /** Distance covered on the current journey, which is what drives the bounds. */
  private travelled = 0;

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
    this.hopsLeft = 0;
    this.spinLeft = 0;
    this.kind = 'still';
  }

  /** Puts it back where it started, facing the way it started. */
  reset(): void {
    this.halt();
    this.x = 0;
    this.z = 0;
    this.yaw = 0;
    this.lift = 0;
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
      const step = Math.min(destination.speed * delta, remaining);
      this.x += Math.sin(this.yaw) * step;
      this.z += Math.cos(this.yaw) * step;
      this.travelled += step;
    }

    // Keyed to distance, so the bound freezes with the dog rather than
    // bobbing on the spot while it turns.
    this.lift = Math.abs(Math.sin((Math.PI * this.travelled) / STRIDE)) * BOUND_HEIGHT;
  }

  private advanceHops(delta: number): void {
    this.hopElapsed += delta;
    while (this.hopElapsed >= HOP_SECONDS && this.hopsLeft > 0) {
      this.hopElapsed -= HOP_SECONDS;
      this.hopsLeft -= 1;
    }
    if (this.hopsLeft <= 0) {
      this.lift = 0;
      this.finish();
      return;
    }
    this.lift = Math.sin((Math.PI * this.hopElapsed) / HOP_SECONDS) * HOP_HEIGHT;
  }

  private advanceSpin(delta: number): void {
    const step = Math.min(SPIN_RATE * delta, this.spinLeft);
    this.yaw += step;
    this.spinLeft -= step;
    // Bouncing while it turns, keyed to the turn itself for the same reason the
    // bound is keyed to distance.
    this.lift = Math.abs(Math.sin(this.yaw * 3)) * BOUND_HEIGHT;
    if (this.spinLeft <= 0) {
      this.lift = 0;
      this.finish();
    }
  }

  /** Back to the floor, quickly, whenever motion has ended mid-arc. */
  private settle(delta: number): void {
    if (this.lift <= 0) return;
    this.lift = Math.max(0, this.lift - SETTLE_SPEED * delta);
  }

  private finish(): void {
    this.destination = undefined;
    this.kind = 'still';
    this.justFinished = true;
  }
}
