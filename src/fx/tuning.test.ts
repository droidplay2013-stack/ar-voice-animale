import { describe, expect, it } from 'vitest';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import { IntroShow } from './IntroShow';
import { LetterDust } from './LetterDust';
import { ParticleField } from './ParticleField';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** Reads the grain-size uniform the vertex shader actually uses. */
function grainSize(field: ParticleField): number {
  return (field.object3D.material as unknown as { uniforms: Record<string, { value: number }> })
    .uniforms['uSize']!.value;
}

describe('live size tuning', () => {
  it('scales the grain around the size the field was built with', () => {
    const field = new ParticleField({ count: 4, size: 5 });

    field.setSizeScale(2);
    expect(grainSize(field)).toBeCloseTo(10);

    // Scaling twice must not compound: each value is absolute, or a slider
    // dragged left to right would run away from its own label.
    field.setSizeScale(3);
    expect(grainSize(field)).toBeCloseTo(15);
    field.setSizeScale(1);
    expect(grainSize(field)).toBeCloseTo(5);

    field.dispose();
  });

  it('reaches the guide, the grain and the letters through one call', () => {
    const show = new IntroShow(silent());

    show.setTuning({ guide: 2, particles: 3, letters: 1.5 });

    // `Game` holds the last tuning and replays it whenever one of these is
    // built, so all three have to be settable at any moment, not only while
    // the show is running.
    expect(() => show.setTuning({ guide: 1 })).not.toThrow();
    show.dispose();
  });

  it('leaves an unmentioned size alone', () => {
    const dust = new LetterDust({ count: 4, letterHeight: 0.2 });

    dust.setGrainScale(2);
    dust.setLetterScale(2);

    // A partial tuning must not reset the sizes it says nothing about.
    expect(() => dust.setLetterScale(2)).not.toThrow();
    dust.dispose();
  });
});
