import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GUIDE_LOCAL_HEIGHT } from '@/fx/IntroShow';

/**
 * How high the genie floats above the surface the child tapped.
 *
 * **Two numbers, neither visible from the other.** His height was the sum of a
 * rise written in `Game` and an offset written in `IntroShow`, and nobody
 * chose the total — it came to 1.14 metres, which on a table rather than a
 * floor, at the size the scene fits itself to, put him above the head of the
 * child holding the phone. Reported as «فوفو يظهر عاليا جدا. اجعله على بعد متر
 * عن الأرض».
 *
 * Read from the source because the constants are module-private and the point
 * is precisely that the arithmetic between them stays as written. Follows the
 * other source-reading tests here, such as `noisesAreTricks`.
 */
const GAME = readFileSync('src/app/Game.ts', 'utf8');

describe('the genie’s height above a real table', () => {
  it('is one metre, and is the number somebody actually chose', () => {
    const asked = /const AR_GUIDE_HEIGHT = ([\d.]+);/.exec(GAME);
    expect(asked, 'the height must be a named constant, not a sum nobody sees').not.toBeNull();
    expect(Number(asked?.[1])).toBeCloseTo(1, 3);
  });

  it('derives the show’s rise from it, rather than being told twice', () => {
    // The rise and the genie's own offset add up to his height. Written
    // separately they drift apart silently — which is how 1.14 happened — so
    // the subtraction has to be in the source, not in somebody's head.
    expect(GAME).toMatch(/const AR_INTRO_RISE = AR_GUIDE_HEIGHT - GUIDE_LOCAL_HEIGHT;/);
    // And the offset it subtracts is the real one, imported rather than copied.
    expect(GAME).toMatch(/import \{ GUIDE_LOCAL_HEIGHT, IntroShow \}/);
    expect(GUIDE_LOCAL_HEIGHT).toBeGreaterThan(0);
    expect(GUIDE_LOCAL_HEIGHT).toBeLessThan(1);
  });

  it('tells the dust where the floor is, in the show’s own coordinates', () => {
    // Negative, because the show hangs above the anchor and the animal stands
    // on it. Left at the default the dust believes the floor is at its own
    // zero — half a metre of thin air — and presses the animal's silhouette
    // flat onto that plane instead of taking its shape.
    expect(GAME).toMatch(/intro\.setSurfaceHeight\(this\.mode === 'ar' \? -AR_INTRO_RISE : 0\)/);
  });
});
