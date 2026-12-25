import { readFileSync } from 'node:fs';
import { join } from 'node:path';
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

  it('puts them one press from the screen the child opens on', () => {
    // The start page carries the link and the page it opens carries the words.
    // Either one missing is the breach this whole file is about.
    const screen = new MenuScreen();
    const root = screen.mount({
      bus: { on: () => ({ dispose: () => undefined }), emit: () => undefined },
      capabilities: { webgl: true, xr: true, hitTest: true, domOverlay: true, secureContext: true },
    } as never);
    expect(root.querySelector('.credits a')?.getAttribute('href')).toBe('/credits.html');
    screen.dispose();

    const page = readFileSync(join(process.cwd(), 'public/credits.html'), 'utf8');
    for (const line of creditLines()) expect(page).toContain(line);
  });
});
