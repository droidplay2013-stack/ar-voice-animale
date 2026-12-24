import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * **Who decides where the scene goes: the child, and nobody else.**
 *
 * The camera opened, a ring appeared on the table — and twelve seconds later
 * the scene placed itself wherever the phone happened to be pointing. The ring
 * was not an invitation; it was a countdown nobody could see.
 *
 * The clock was first narrowed to «count only a room that offers nothing», on
 * the reasoning that a child pointing a phone at a blank wall is not deciding
 * anything and should not be left holding a camera for ever. That was still
 * wrong, and was said so plainly: «المشهد في الواقع المعزز يتفعل لوحده عندما لا
 * اضغط . اريده فقط ان يتفعل عندما اضغط على مكان ما .»
 *
 * So the clock is gone outright. What replaces the net it provided is not
 * another timer but a promise about taps: **a tap always places something.** On
 * the surface under the finger when there is one, and straight ahead at the
 * designed distance when there is not. A child in a dark room taps once and has
 * a scene; a child looking at a ring and thinking has all the time there is.
 *
 * Read from the source because `updatePlacement` is private and runs only
 * inside a live XR frame, which jsdom has none of. Follows the other
 * source-reading tests here, such as `theGenieStandsAMetreUp`.
 */
const GAME = readFileSync('src/app/Game.ts', 'utf8');

/** `updatePlacement`, from its signature to the end of the method. */
function placementBody(): string {
  const start = GAME.indexOf('private updatePlacement');
  expect(start, 'updatePlacement must still exist').toBeGreaterThan(-1);
  const end = GAME.indexOf('\n  }\n', start);
  return GAME.slice(start, end);
}

describe('the ring is an invitation, not a countdown', () => {
  it('has no clock left anywhere in it', () => {
    // The strongest form this test can take: not «the clock is correct» but
    // «there is no clock». A timer reintroduced under any name would have to
    // count something, and the only thing there is to count is frames.
    expect(GAME, 'the patience constant is back').not.toContain('PLACEMENT_PATIENCE');
    expect(GAME, 'something is counting unplaced frames again').not.toContain('unplacedFor');
    // And it cannot even see the clock: a method with no frame time cannot
    // accumulate any. This is what makes the absence hold up to editing.
    expect(placementBody()).toMatch(/private updatePlacement\(\): void \{/);
  });

  it('places the scene only from a tap, or from a camera that cannot be tapped', () => {
    // Two doors, and these are the only two. The first is the child's finger.
    // The second is a browser whose hit test does not work at all, where
    // waiting for a tap would wait for ever and the ring never appears to be
    // tapped — a camera, not a decision.
    const body = placementBody();
    const reveals = [...body.matchAll(/this\.placeAhead\(stage\);/g)].map((hit) => hit.index ?? -1);
    expect(reveals, 'the scene should appear from exactly two places').toHaveLength(2);

    const cannot = body.indexOf('this.surfaces.cannotHitTest');
    const tapped = body.indexOf('if (this.placementRequested)');
    expect(cannot, 'the no-hit-test fallback must stay').toBeGreaterThan(-1);
    expect(tapped, 'the tap must still be answered').toBeGreaterThan(-1);

    // The first reveal belongs to the dead hit test, the second to the tap.
    expect(reveals[0]).toBeGreaterThan(cannot);
    expect(reveals[0]).toBeLessThan(tapped);
    expect(reveals[1]).toBeGreaterThan(tapped);
  });

  it('answers a tap that found nothing rather than dropping it', () => {
    // This is the whole of the net that replaced the clock. A tap at a wall
    // used to be forgotten, which was survivable only while a timer placed the
    // scene anyway. Without one, a dropped tap is a child tapping a dark room
    // and nothing ever happening.
    const body = placementBody();
    const tap = body.slice(body.indexOf('if (this.placementRequested)'));

    expect(tap, 'the fallback only applies before anything is placed').toContain('if (!this.placed)');
    const fallback = tap.slice(tap.indexOf('if (!this.placed)'));
    expect(fallback).toContain('this.placeAhead(stage);');
    // Which puts the scene down for real: sized, moved and shown.
    const down = GAME.slice(GAME.indexOf('private putDown('));
    expect(down.slice(0, down.indexOf('\n  }\n'))).toContain('this.revealStudio();');
    // The HUD waits on this event; without it the setting-up instruction stays
    // on screen over a lesson that has already started.
    expect(fallback).toContain("this.context.bus.emit('ar:animal-placed'");
    // And it says so, because a scene that appears somewhere unasked-for needs
    // to tell the child both why and how to move it.
    expect(fallback).toMatch(/app:notice[\s\S]*?انقر/);
  });

  it('shows the ring only while there is still a choice to make', () => {
    // The ring promises where the scene *will* go, so it has no business on
    // screen once the scene is there.
    const body = placementBody();
    const shown = body.indexOf('this.reticle?.showAt(');
    expect(shown, 'the reticle must still be shown from here').toBeGreaterThan(-1);

    const guard = body.slice(0, shown);
    expect(guard).toContain('if (!usable || this.placed)');
  });
});
