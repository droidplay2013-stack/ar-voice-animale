import { describe, expect, it } from 'vitest';
import { MenuScreen } from '@/ui/screens/MenuScreen';
import { ANIMALS } from './animals';
import { creditLines } from './credits';

describe('the credits the licences require', () => {
  it('shows the attribution of every animal that ships', () => {
    // The failure this catches is a licence breach, not a typo: an animal
    // arrives with a CC-BY model, its `attribution` is filled in because the
    // type asks for it, and nothing renders it. That is exactly the state the
    // project shipped in until this file existed.
    const shipped = ANIMALS.filter((animal) => animal.available && animal.attribution);
    expect(shipped.length).toBeGreaterThan(0);

    for (const animal of shipped) {
      expect(
        creditLines(),
        `${animal.id} ships a model whose licence demands credit, and gives none`,
      ).toContain(animal.attribution);
    }
  });

  it('names the author and the licence of the model actually in use', () => {
    const lines = creditLines().join('\n');
    expect(lines).toContain('LasquetiSpice');
    expect(lines).toContain('CC-BY-4.0');
    // Share-alike, which is a stronger obligation than the model's and the one
    // most likely to be forgotten.
    expect(lines).toContain('CC BY-SA 3.0');
  });

  it('puts them on the screen the child opens on', () => {
    // Attribution in a constant nobody reads is the bug this whole file is
    // about, so the guard goes all the way to the DOM.
    const screen = new MenuScreen();
    const root = screen.mount({
      bus: { on: () => ({ dispose: () => undefined }), emit: () => undefined },
      capabilities: { webgl: true, xr: true, hitTest: true, domOverlay: true, secureContext: true },
    } as never);

    const text = root.textContent ?? '';
    for (const line of creditLines()) expect(text).toContain(line);
    screen.dispose();
  });
});
