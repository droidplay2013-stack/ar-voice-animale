import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

/**
 * The tap, and the two things it has to do.
 *
 * Read from the source, as `standsBeforeWalking` is and for the same reason:
 * `Game` needs a renderer, an XR session and a downloaded model before any of
 * this can run, and the wiring is what breaks — not the arithmetic.
 */
const SOURCE = readFileSync('src/app/Game.ts', 'utf8');

describe('a tap puts the dog mode back the way it should be', () => {
  it('is the same gesture that moves the scene', () => {
    // One thing to try when something looks wrong. A child does not have two.
    const tap = SOURCE.slice(SOURCE.indexOf('private moveToSurface()'));
    const body = tap.slice(0, tap.indexOf('\n  }'));
    expect(body).toMatch(/this\.placementRequested = true;/);
    expect(body, 'the tap no longer sets the dog right').toMatch(/this\.setTheDogRight\(\)/);
  });

  it('faces the child rather than the direction the mode started in', () => {
    // «وضعه الطبيعي والتي هي بالنسبة للاعب». `reset()` with no argument
    // restores the anchor's own forward, which means nothing to somebody who
    // has walked round the table since.
    const fix = SOURCE.slice(SOURCE.indexOf('private setTheDogRight()'));
    const body = fix.slice(0, fix.indexOf('\n  }'));

    expect(body).toMatch(/const spot = this\.childSpot\(\)/);
    // The same expression a journey aims itself with.
    expect(body, 'reset is being called without a heading').toMatch(
      /this\.motion\.reset\(\s*spot \? Math\.atan2\(spot\.x, spot\.z\)/,
    );
  });

  it('drops every piece of unfinished business, not only the walking', () => {
    // A pose waiting on an exit, a fetch half-done and a walkies all outlive a
    // bare `halt()`, and each of them is a way for the next thing the child
    // says to do nothing at all.
    const fix = SOURCE.slice(SOURCE.indexOf('private setTheDogRight()'));
    const body = fix.slice(0, fix.indexOf('\n  }'));

    for (const dropped of ['following', 'fetchLeg', 'barkOnArrival', 'standingUpFor']) {
      expect(body, `${dropped} survives the tap`).toMatch(
        new RegExp(`this\\.${dropped} = (false|undefined)`),
      );
    }
  });

  it('stands up at once instead of playing its way out', () => {
    // The whole point of the tap is that it is immediate: a dog that spends the
    // roll-over's exit getting up has not been rescued from anything.
    const fix = SOURCE.slice(SOURCE.indexOf('private setTheDogRight()'));
    const body = fix.slice(0, fix.indexOf('\n  }'));
    expect(body).toMatch(/play\(AnimalClip\.Idle, \{ skipExit: true \}\)/);
  });

  it('leaves the other modes alone', () => {
    // The quiz and the studio are placed by the same tap and have no dog.
    const fix = SOURCE.slice(SOURCE.indexOf('private setTheDogRight()'));
    const body = fix.slice(0, fix.indexOf('\n  }'));
    expect(body).toMatch(/if \(this\.content !== 'animal'[^)]*\) return;/);
  });
});

describe('the show is staged where the child tapped', () => {
  it('hangs every mode on the anchor, the dog included', () => {
    const stage = SOURCE.slice(SOURCE.indexOf('private stageShow('));
    const body = stage.slice(0, stage.indexOf('\n    group.position.set(0, 0, 0);'));

    // Parented, not positioned: a child of the scene does not follow a second tap.
    expect(body).toMatch(/this\.stage\.position\.add\(group\)/);
    // And only ever lifted: neither branch moves the show sideways off the tap.
    const offsets = [...body.matchAll(/group\.position\.set\(([^)]*)\)/g)].map((m) => m[1]);
    expect(offsets).toHaveLength(2);
    for (const offset of offsets) expect(offset).toMatch(/^0, .+, 0$/);
    expect(body, 'the dog is still being offset along world z').not.toMatch(/anchor\.z/);
  });

  it('turns the show using one frame of reference', () => {
    // `group.position` is local to its parent and the camera's is not, so
    // subtracting them is only the right angle while the parent sits at the
    // origin. The anchor never does: it is wherever the child tapped.
    const face = SOURCE.slice(SOURCE.indexOf('private faceShowToViewer('));
    const body = face.slice(0, face.indexOf('\n  }'));
    expect(body).toMatch(/parent\.worldToLocal\(this\.viewerPosition\)/);
  });
});
