import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const game = (): string => readFileSync(join(process.cwd(), 'src/app/Game.ts'), 'utf8');

const between = (source: string, from: string, to = '\n  }'): string => {
  const start = source.indexOf(from);
  expect(start).toBeGreaterThan(-1);
  const body = source.slice(start);
  return body.slice(0, body.indexOf(to));
};

/**
 * The two dials, where they actually take effect.
 *
 * Read from the source rather than driven, because a `Game` needs a renderer, a
 * session and a camera to drive, and the properties at stake are about *where*
 * one line sits rather than what it computes. Both are the kind of mistake that
 * leaves every test passing and the feature not working:
 *
 * - a gate applied to some of the sounds and not others is a setting that half
 *   works, which is worse to debug than one that does nothing;
 * - a dim applied only when the adult moves the slider comes back to full
 *   brightness the moment the next round builds a new stage, with the slider
 *   still showing the value it is no longer applying.
 */
describe('the room dials, where they reach the game', () => {
  it('passes everything the room produces through the adult\u2019s gate', () => {
    // One place, and the only place: the level that swells the letter, the
    // blow that hides it and the three noises the dog answers all leave from
    // this one method.
    const body = between(game(), 'private publishRoomSound');

    expect(body).toContain('gate(room.read()');
    // And nothing downstream may read around it.
    const reads = body.match(/room\.read\(\)/g) ?? [];
    expect(reads).toHaveLength(1);
  });

  it('applies the sensitivity it was handed, without storing it twice', () => {
    const source = game();
    const body = between(source, "this.context.bus.on('audio:sensitivity'", '\n    );');

    expect(body).toContain('this.sensitivity =');
    // The dial that was turned already wrote it. A second owner of the same key
    // is a second thing that can disagree with the panel showing it.
    expect(body).not.toContain('writeSensitivity');
  });

  it('tells a freshly built AR stage how dark the room was left', () => {
    // The stage is new and the setting is not. Without this the adult dims the
    // room, finishes the round, starts another, and finds it bright again.
    const source = game();
    const built = source.indexOf('new ARStage(ar.fallbackPlacementDistance');
    expect(built).toBeGreaterThan(-1);

    const after = source.slice(built, built + 600);
    expect(after).toContain('setCameraDim(this.cameraDim)');
  });

  it('holds the dim rather than only forwarding it', () => {
    // A field, not a local: forwarding alone cannot answer the question the
    // next stage asks, which is what the value was before it existed.
    const source = game();

    expect(source).toContain('private cameraDim = readCameraDim()');
  });
});
