import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * **Who decides where the scene goes.**
 *
 * The camera opens, a ring appears on the table — and twelve seconds later the
 * scene placed itself wherever the phone happened to be pointing. The ring was
 * not an invitation; it was a countdown nobody could see.
 *
 * The twelve seconds were written for a different room: one that offers no
 * surface at all — a plain wall, a dark room, a glass table — where a child
 * would otherwise be left holding a camera forever. That net is worth keeping.
 * What was wrong is that it also counted the seconds a child spent *looking at
 * a ring and deciding*, which is the one decision in this mode that is
 * genuinely theirs.
 *
 * So the clock now runs only while there is nothing on offer: every frame that
 * finds a surface and shows the ring puts it back to zero.
 *
 * «عند فتح الكاميرا وظهور الدائرة لا تنشئ المشهد تلقائيا. يجب أن يضغط المستخدم
 * على الموضع المراد إنشاء المشهد عليه.»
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
  it('puts the clock back to zero on every frame that offers a surface', () => {
    const body = placementBody();
    const shown = body.indexOf('this.reticle?.showAt(');
    const reset = body.indexOf('this.unplacedFor = 0;');

    expect(shown, 'the reticle must still be shown from here').toBeGreaterThan(-1);
    expect(reset, 'a frame that found a surface must forgive the wait').toBeGreaterThan(-1);
    expect(reset, 'the clock is cleared after the ring is shown, not before').toBeGreaterThan(shown);
  });

  it('still gives up on a room that offers nothing at all', () => {
    // The net stays. A child pointing a phone at a blank wall is not deciding
    // anything, and twelve seconds of an empty camera is where the mode ends
    // for them — so the fallback must survive the fix to the clock.
    const body = placementBody();

    expect(body).toMatch(/this\.unplacedFor \+= delta;/);
    expect(body).toMatch(/if \(this\.unplacedFor > PLACEMENT_PATIENCE_SECONDS\)/);
    expect(body).toContain('this.revealStudio();');
  });

  it('says in the constant’s own words what the twelve seconds count', () => {
    // The comment is the only place the distinction is written down, and the
    // whole bug was that nobody could see which of the two it meant.
    const doc = /\/\*\*[^]*?\*\/\s*const PLACEMENT_PATIENCE_SECONDS = (\d+);/.exec(GAME);

    expect(doc, 'the patience must stay a documented constant').not.toBeNull();
    expect(Number(doc?.[1])).toBe(12);
    expect(doc?.[0]).toMatch(/nothing on offer/);
  });
});
