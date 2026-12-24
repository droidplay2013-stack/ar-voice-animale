import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

/**
 * The deployed site is, for now, the only way anyone else can try this at all,
 * and everyone who can open the link is on a desktop. A simulator that exists
 * only on the dev server turns that link into a brochure: the visitor picks a
 * mode and gets «no AR here» while the identical code on the laptop plays.
 *
 * So two facts about the boot, both easy to undo by accident:
 */
describe('the simulated room reaches the deployed site', () => {
  const main = readFileSync('src/main.ts', 'utf-8');
  const install = main.slice(main.indexOf('simulatorWanted'), main.indexOf('const root'));

  it('does not gate the simulator on the dev server', () => {
    expect(install).toContain("await import('@/dev/XRSimulator')");
    expect(install, 'the production build drops a DEV branch entirely').not.toContain(
      'import.meta.env.DEV',
    );
  });

  it('asks the browser first, so a real device never downloads it', () => {
    // Order matters, not just presence: importing before the probe ships the
    // chunk to every phone, and installing over a working device hides every
    // bug the phone exists to find.
    expect(install.indexOf('supportsImmersiveAR')).toBeLessThan(
      install.indexOf("import('@/dev/XRSimulator')"),
    );
    expect(install).toContain('!(await supportsImmersiveAR())');
  });

  it('takes the sizing panel with it', () => {
    // «لماذا قائمة الاحجام غير موجودة؟ اليس الموقع مثل الكود الذي هنا؟»
    const mount = main.slice(main.indexOf('await app.start()'));
    expect(mount).toContain('mountTuningPanel(app.events');
    expect(main, 'nothing in the boot may differ on the deployed site').not.toContain(
      'if (import.meta.env.DEV)',
    );
  });
});
