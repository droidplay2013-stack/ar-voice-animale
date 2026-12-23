import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

/**
 * The stylesheet as a whole, rather than any one rule in it.
 *
 * **This exists because of a redesign that was never visible.** The ASR switch
 * was rebuilt as a segmented track with a sliding highlight, every test passed,
 * and the change shipped — but the block it replaced was still in the file
 * further down, and a later rule of equal specificity wins. So the page kept
 * drawing the old stacked cards and nothing anywhere said so: the DOM was
 * right, the classes were right, and the only wrong thing was 1,153 characters
 * of dead CSS that no test could see.
 *
 * A duplicate selector is not always a mistake — media queries and deliberate
 * cascade layering both repeat selectors legitimately — so this only looks at
 * top-level rules, which is where an abandoned block ends up.
 */
function topLevelSelectors(css: string): string[] {
  const found: string[] = [];
  let depth = 0;
  let head = '';

  for (const char of css) {
    if (char === '{') {
      depth += 1;
      // Only a selector at depth 0 opens a top-level rule; anything deeper is
      // inside a media query or a `@keyframes`, where repeats are expected.
      if (depth === 1) {
        const selector = head.replace(/\/\*[\s\S]*?\*\//g, '').trim();
        if (selector && !selector.startsWith('@')) found.push(selector.replace(/\s+/g, ' '));
      }
      head = '';
    } else if (char === '}') {
      depth -= 1;
      head = '';
    } else if (depth === 0) {
      head += char;
    }
  }

  return found;
}

describe('the stylesheet', () => {
  const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');

  it('declares each top-level selector once', () => {
    const seen = new Map<string, number>();
    for (const selector of topLevelSelectors(css)) {
      seen.set(selector, (seen.get(selector) ?? 0) + 1);
    }

    const repeated = [...seen].filter(([, count]) => count > 1).map(([selector]) => selector);

    expect(repeated).toEqual([]);
  });

  it('never squeezes a screen\u2019s blocks or centres them off the top', () => {
    // **Both halves of one bug.** A screen is a centred flex column, and on a
    // page taller than the phone that meant two separate failures at once: the
    // rows were shrunk below their own text, which then spilled over the
    // background of the block beneath, and the overflow above the viewport
    // could not be scrolled to. Either one alone is enough to lose the first
    // row, so both are guarded here.
    const screen = css.slice(css.indexOf('.screen {'));
    const rule = screen.slice(0, screen.indexOf('}'));

    expect(rule).toContain('justify-content: safe center');
    expect(css).toMatch(/\.screen > \* \{\s*flex-shrink: 0;/);
  });

  it('draws the start page\u2019s panels opaque over the lit field', () => {
    // **Why this matters enough to guard.** The page is lit from the top, and
    // every panel on it used to be a few per cent of white: a row therefore
    // showed whatever part of the field lay behind it, so the top row read
    // lighter than the bottom one and the badge beside each icon inherited the
    // difference \u2014 reported as the icons looking like they sat on the dark and
    // the light background at the same time. A panel that is read against a
    // gradient has to be opaque, or where it sits decides what colour it is.
    const panels = ['.menu__button', '.settings', '.asr__choices'];

    for (const panel of panels) {
      const rule = css.slice(css.indexOf(`${panel} {`));
      const background = /background:\s*([^;]+);/.exec(rule.slice(0, rule.indexOf('}')));

      expect(background, `${panel} declares no background`).not.toBeNull();

      // Resolved through `:root`, because a row paints with `var(--surface)` \u2014
      // reading the declaration alone would let the token itself go
      // translucent without a word, which is the same bug one level up.
      const declared = background?.[1] ?? '';
      const token = /var\((--[\w-]+)\)/.exec(declared);
      const value = token
        ? (new RegExp(`${token[1]}:\\s*([^;]+);`).exec(css)?.[1] ?? '')
        : declared;

      expect(value, `${panel} resolves to nothing`).not.toBe('');
      expect(value, `${panel} is translucent`).not.toMatch(/rgba|transparent/);
    }

    // And the field itself has no sideways variation, so one row cannot be
    // lighter at its middle than at its ends.
    // `body` opens two rules \u2014 it shares the first with `html`, where it is also
    // on its own line, so take the one that actually paints.
    const painted = [...css.matchAll(/^body \{[\s\S]*?\}/gm)].map((hit) => hit[0]);
    const field = painted.find((rule) => rule.includes('background'));

    expect(field, 'no body rule paints a background').toBeDefined();
    expect(field).toContain('linear-gradient(180deg');
  });

  it('reads selectors only at the top level', () => {
    // The parser is the whole test, so it is worth proving it can tell the two
    // apart — otherwise a stylesheet with one media query would fail forever
    // and the real check would be deleted as noise.
    const sample = `
      .a { color: red; }
      @media (prefers-reduced-motion: reduce) {
        .a { color: blue; }
      }
      @keyframes spin { from { opacity: 0; } to { opacity: 1; } }
    `;

    expect(topLevelSelectors(sample)).toEqual(['.a']);
  });

  /**
   * The hint that tells a child where to aim covered the thing it was telling
   * them to aim at. The reticle — the ring marking the spot the hit test found
   * — is drawn in 3D at that point, which on a phone held over a table lands at
   * or below the middle of the view. A hint in the middle sits on top of it.
   */
  it('keeps the placement hint clear of the reticle', () => {
    const css = readFileSync(join(process.cwd(), 'src', 'ui', 'styles', 'main.css'), 'utf8');
    const coach = css.slice(css.indexOf('.coach {'), css.indexOf('.coach--visible'));
    const margin = /margin:\s*([0-9.]+)(vh|px)/.exec(coach);
    expect(margin, '.coach must state its own top margin').toBeTruthy();
    const [, amount, unit] = margin as RegExpExecArray;
    // In view heights, anything from about a fifth down is over the reticle.
    if (unit === 'vh') expect(Number(amount)).toBeLessThan(18);
  });

  /**
   * The two things that made the start page read as unfinished, both of which
   * are numbers rather than opinions.
   */
  describe('the start page', () => {
    it('says what the game is, under the name', () => {
      const markup = readFileSync(
        join(process.cwd(), 'src', 'ui', 'screens', 'MenuScreen.ts'),
        'utf8',
      );
      // A sentence about the game, not another name for it.
      expect(markup).toContain('menu__tagline');
      expect(markup).toMatch(/menu__tagline[\s\S]{0,120}فُوفُو/);
      expect(css, '.menu__tagline is written but never styled').toContain('.menu__tagline');
    });

    it('sets the Arabic name as Arabic, not as tracked Latin display type', () => {
      // **Tracking is damage in a cursive script.** Negative letter-spacing on
      // the name pulled each letter into its neighbour's join, and a 1.25
      // leading is a Latin cap-height measure — this line carries ascenders,
      // descenders and dots, and the sentence below it is fully vowelled, where
      // one line's marks crowd the next line's letters.
      const rule = (selector: string): string => {
        const at = css.indexOf(`${selector} {`);
        expect(at, `${selector} is not in the stylesheet`).toBeGreaterThan(-1);
        return css.slice(at, css.indexOf('}', at));
      };

      expect(rule('.menu__subtitle')).not.toMatch(/letter-spacing:\s*-/);

    // **The name is longer than a phone's line.** «Interactive Voice-Based AR
    // Learning System» is 43 characters, tracked at 0.28em, inside 316px of
    // usable width on a 360px screen. It must wrap; the only question is
    // whether it wraps into two even lines or into one full line and a lonely
    // word. Without balancing, the browser chooses the second.
    expect(rule('.menu__title')).toMatch(/text-wrap:\s*balance/);
      const nameLeading = /line-height:\s*([\d.]+)/.exec(rule('.menu__subtitle'));
      expect(Number(nameLeading?.[1] ?? 0)).toBeGreaterThanOrEqual(1.4);
      const sentenceLeading = /line-height:\s*([\d.]+)/.exec(rule('.menu__tagline'));
      expect(Number(sentenceLeading?.[1] ?? 0)).toBeGreaterThanOrEqual(1.8);
    });

    it('separates the name from the sentence, and says the rule is decoration', () => {
      const markup = readFileSync(
        join(process.cwd(), 'src', 'ui', 'screens', 'MenuScreen.ts'),
        'utf8',
      );
      expect(markup).toMatch(/menu__rule[\s\S]{0,80}aria-hidden/);
      expect(css, '.menu__rule is written but never styled').toContain('.menu__rule {');
      // A hairline that fades at both ends, not a table rule.
      expect(rule_of(css, '.menu__rule')).toMatch(/linear-gradient\(\s*90deg,\s*transparent/);
    });

    it('draws the dog\u2019s other moves as pressable, not as switched off', () => {
      // They were a dashed outline at 0.68 opacity on no background, which is
      // how every interface draws a disabled control — so beside a filled amber
      // chip the row read «this one you may press, that one you may not», and
      // nobody tried «ركض» or «نوم» at all. The hierarchy is carried by colour
      // alone now: the primary chips are the one warm thing in the row.
      const extra = rule_of(css, '.hud__clip--extra');
      expect(extra, '.hud__clip--extra is not in the stylesheet').not.toBe('');
      expect(extra, 'a dashed border reads as disabled').not.toMatch(/border-style:\s*dashed/);
      expect(extra, 'transparent reads as unavailable').not.toMatch(/background:\s*transparent/);
      const faded = /opacity:\s*([\d.]+)/.exec(extra);
      expect(Number(faded?.[1] ?? 1)).toBeGreaterThanOrEqual(1);
    });

    it('moves the dust fast enough and bright enough to be seen', () => {
      // **Why a threshold at all.** The dust was 4 px at 0.32 opacity crossing
      // the screen in 26–38 s: about a pixel of travel every 40 ms, which the
      // eye does not read as motion. Reported as «الحركة في الصفحة بالكاد
      // ملحوطة». These are the floors, not the values — the point is that
      // nobody quietly tunes it back below them.
      const speck = css.slice(css.indexOf('.motes__one {'));
      const rule = speck.slice(0, speck.indexOf('}'));
      const size = /width:\s*(\d+)px/.exec(rule);
      expect(Number(size?.[1] ?? 0)).toBeGreaterThanOrEqual(5);

      const drift = css.slice(css.indexOf('@keyframes mote-drift'));
      const peak = [...drift.slice(0, drift.indexOf('100%')).matchAll(/opacity:\s*([\d.]+)/g)]
        .map((match) => Number(match[1]))
        .filter((value) => value > 0);
      expect(Math.max(...peak)).toBeGreaterThanOrEqual(0.6);

      // The columns and paces themselves live in `ui/menuMotes.ts` now, and
      // are checked there: a column is data, not a style rule.
    });

    it('wanders the dust up instead of firing it in a straight line', () => {
      // Two keyframes meant every speck travelled a perfectly straight line at a
      // constant rate, and twenty straight lines at once read as rain.
      const drift = css.slice(css.indexOf('@keyframes mote-drift'));
      const frame = drift.slice(0, drift.indexOf('\n}'));
      const sideways = [...frame.matchAll(/translate3d\(([^,]+),/g)].map(([, x]) => x);
      expect(sideways.length, 'the rise has no middle').toBeGreaterThanOrEqual(4);
      // At least one waypoint pushes the other way from the one before it.
      expect(frame).toMatch(/\*\s*-/);
    });

    it('keeps a wash moving behind the page, on properties a frame can afford', () => {
      // **«الخلفية غير انيقة … كثر الانميشن في الخلفية».** Specks over a flat
      // dark field is a page with one moving thing on it.
      const blobs = [...css.matchAll(/\.aurora__one--(\d+) \{([\s\S]*?)\n\}/g)];
      expect(blobs.length, 'two blobs is a corner lit and a corner shaded').toBeGreaterThanOrEqual(3);

      const periods = blobs.map(([, , body]) => Number(/animation-duration:\s*(\d+)s/.exec(body ?? '')?.[1] ?? 0));
      for (const period of periods) expect(period).toBeGreaterThan(15);
      // Co-prime, or the three fall into step and the field becomes a pulse.
      expect(new Set(periods).size).toBe(periods.length);

      // Compositor-only. `filter: blur()` on something this size is the one
      // thing here that would cost a frame, and a gradient needs none.
      const wander = css.slice(css.indexOf('@keyframes aurora-wander'));
      const body = wander.slice(0, wander.indexOf('\n}'));
      expect(body).not.toMatch(/filter|width|height|left|top/);
      expect(body).toMatch(/transform/);
      expect(body).toMatch(/opacity/);
    });

    it('lifts letters out of \u0641\u0648\u0641\u0648 rather than broadcasting a signal', () => {
      // **«الانميشن على الرمز مثل بث الوايفاي غير ملائم».** Three concentric
      // rings widening out of his head were here, and a ring is the one shape a
      // phone has spent fifteen years teaching people means signal strength.
      expect(css, 'the rings are back').not.toContain('@keyframes menu-ring ');
      expect(rule_of(css, '.menu__rings span'), 'no border, or they are rings again').not.toMatch(
        /border:/,
      );

      const lift = css.slice(css.indexOf('@keyframes menu-letter-lift'));
      const body = lift.slice(0, lift.indexOf('\n}'));
      // They leave him: upwards, far enough to clear the drawing.
      // The y component: the one before the final `, 0)`. Matching on the first
      // comma instead reads the fallback out of `var(--lift-x, 20px)`.
      const ups = [...body.matchAll(/,\s*(-?[\d.]+)px,\s*0\)/g)].map(([, y]) => Number(y));
      expect(Math.min(...ups), 'the letters do not get clear of him').toBeLessThan(-40);
      // And they are letters, not shapes: the span carries text, in the app's
      // own face.
      expect(rule_of(css, '.menu__rings span')).toMatch(/font-family:\s*var\(--font\)/);
      expect(rule_of(css, '.menu__mark')).toMatch(/position:\s*relative/);
    });

    it('drops the field down the page rather than lifting it up', () => {
      // «اجعل الرموز تعوم من فوق للاسفل». Direction lives in two places that
      // must agree — the edge a speck is anchored to, and the sign of the
      // travel — and getting one of them alone turns the whole field into
      // specks that start offscreen and never arrive. Nothing caught the
      // change when it was made, which is why this is here.
      expect(rule_of(css, '.motes__one')).toMatch(/\btop:\s*-/);
      expect(rule_of(css, '.motes__one'), 'anchored to both edges').not.toMatch(/\bbottom:/);

      for (const name of ['mote-drift', 'letter-drift']) {
        const frames = css.slice(css.indexOf(`@keyframes ${name}`));
        const body = frames.slice(0, frames.indexOf('\n}\n'));
        const travel = [...body.matchAll(/,\s*(-?[\d.]+)vh,/g)].map(([, v]) => Number(v));
        expect(travel.length, `${name} does not travel`).toBeGreaterThanOrEqual(3);
        // Every waypoint is downward, and the last one is clear of the screen.
        expect(Math.min(...travel), `${name} still rises`).toBeGreaterThan(0);
        expect(Math.max(...travel)).toBeGreaterThan(100);
      }
    });

    it('keeps the page a saturated navy rather than a grey that leans blue', () => {
      // Reported twice, and the second time as the thing not to repeat: «لكن
      // لا تجعله شاحبا». In a dark palette paleness is a want of chroma, not
      // of light — #0d1b2a is a perfectly dark colour that a phone renders as
      // grey because it is only about half saturated. So the floor is on
      // saturation at the hue, not on brightness.
      const hex = (name: string): string => {
        const found = new RegExp(`--${name}:\\s*(#[0-9a-f]{6})`, 'i').exec(css);
        expect(found, `--${name} is not a flat hex colour any more`).not.toBeNull();
        return found![1]!;
      };

      for (const name of ['bg', 'bg-soft', 'surface']) {
        const value = hex(name);
        const r = parseInt(value.slice(1, 3), 16) / 255;
        const g = parseInt(value.slice(3, 5), 16) / 255;
        const b = parseInt(value.slice(5, 7), 16) / 255;
        const max = Math.max(r, g, b);
        const min = Math.min(r, g, b);
        const light = (max + min) / 2;
        const saturation = max === min ? 0 : (max - min) / (1 - Math.abs(2 * light - 1));

        expect(b, `--${name} is no longer blue-dominant`).toBeGreaterThan(r);
        expect(b).toBeGreaterThan(g);
        expect(saturation, `--${name} (${value}) is washed out`).toBeGreaterThan(0.6);
        // Dark enough that white text sits on it without a panel.
        expect(light, `--${name} (${value}) is too light for the text on it`).toBeLessThan(0.25);
      }
    });

    it('turns the drifting letters, and only the letters', () => {
      // A letter rising dead straight and dead level is a character pasted on
      // the background: «كثر في الخلفية حركة الحروف».
      expect(rule_of(css, '.motes__one--glyph')).toMatch(/animation-name:\s*letter-drift/);

      // **And in that order.** All three selectors have the same specificity,
      // so source order is the whole cascade here: the base sets the animation,
      // the glyph rule replaces its name, and reduced motion turns it off. Put
      // the base last and every letter silently drifts without turning — which
      // happened, and which the text of the rules cannot show.
      const base = css.indexOf('\n.motes__one {');
      const glyph = css.indexOf('\n.motes__one--glyph {');
      const stopped = css.indexOf('\n  .motes__one,');
      expect(base, 'the base rule is gone').toBeGreaterThan(0);
      expect(glyph, 'the glyph rule comes before the base it overrides').toBeGreaterThan(base);
      expect(stopped, 'reduced motion comes before the rules it silences').toBeGreaterThan(glyph);

      const letter = css.slice(css.indexOf('@keyframes letter-drift'));
      const body = letter.slice(0, letter.indexOf('\n}'));
      const turns = [...body.matchAll(/rotate\((-?[\d.]+)deg\)/g)].map(([, deg]) => Number(deg));
      expect(turns.length, 'the letters rise dead level').toBeGreaterThanOrEqual(3);
      // It leans both ways rather than spinning one way.
      expect(Math.min(...turns)).toBeLessThan(0);
      expect(Math.max(...turns)).toBeGreaterThan(0);
      // Small: past about fifteen degrees a letter stops being read, and an
      // Arabic letter upside down is not a letter at all.
      expect(Math.max(...turns.map(Math.abs))).toBeLessThanOrEqual(15);

      // The plain specks keep the untilted rise; dust does not turn.
      const drift = css.slice(css.indexOf('@keyframes mote-drift'));
      expect(drift.slice(0, drift.indexOf('\n}'))).not.toMatch(/rotate\(/);
    });

    it('turns all of it off when the system asks', () => {
      // There are eleven reduced-motion blocks in the sheet; this is the one
      // the start page's layers live in.
      const at = css.indexOf('.motes__one,');
      expect(at, 'the dust is not listed anywhere').toBeGreaterThan(0);
      const opens = css.lastIndexOf('@media (prefers-reduced-motion: reduce)', at);
      expect(opens, 'the dust is listed outside a reduced-motion block').toBeGreaterThan(0);
      const block = css.slice(opens, at + 3000);
      for (const selector of ['.motes__one', '.aurora__one', '.menu__rings span']) {
        // (the letters' own keyframes ride on `.motes__one`, so stopping that
        // stops them too)
        expect(block, `${selector} still moves`).toContain(selector);
      }
      // The two that carry no meaning standing still go away entirely: a ring
      // frozen mid-travel is a stray circle round his head.
      expect(block).toMatch(/\.aurora,\s*\n\s*\.menu__rings \{\s*\n\s*display: none/);
    });
  });

  it('narrows the thumb for the three-way switch only after the base rule', () => {
    // Equal specificity, so source order is the whole mechanism: written above
    // `.asr__choices::before`, the narrower inset loses and the effects switch
    // highlights two of its three thirds at once. Nothing in the markup would
    // show this.
    // The opening brace matters: the bare selector also appears in a
    // reduced-motion list and in a comment, both of which sit elsewhere in the
    // file, so matching on it measured nothing.
    const base = css.indexOf('.asr__choices::before {');
    const three = css.indexOf('.asr__choices--three::before {');
    expect(base).toBeGreaterThan(-1);
    expect(three).toBeGreaterThan(base);
    // And it really is a third of the track, travelling in thirds.
    expect(rule_of(css, '.asr__choices--three::before')).toContain('66.6667%');
    expect(css).toContain("--three[data-live='simulated']::before");
  });
});

/** One rule's declarations, for the typographic checks above. */
function rule_of(css: string, selector: string): string {
  const at = css.indexOf(`${selector} {`);
  return at < 0 ? '' : css.slice(at, css.indexOf('}', at));
}


describe('the panels that fold away', () => {
  it('really hides the lamps the phone\u2019s microphone does not get', () => {
    // A `display` of its own defeats an element's `hidden` attribute without a
    // word of complaint. The lamps are a grid, so the attribute alone does
    // nothing — the bench would look correct in a test and wrong on the page.
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');

    expect(css).toMatch(/\.bench__lamps\[hidden\][^{]*\{\s*display:\s*none/);
  });

  it('keeps the sizing panel clear of the dials it hangs beside', () => {
    // «قائمة الاحجام تغطي التحكم بالمايك الاضاءة». The panel hangs from the
    // top inline-end corner and so do the microphone and lamp buttons, and the
    // panel is on the tool layer — so it sat straight on top of the two
    // controls an adult opens the panel to work alongside.
    //
    // What is held here is not a number but the *relationship*: the bar's own
    // height and top offset are one declaration each, and the panel is placed
    // from both. Either can be changed freely; neither can be changed into the
    // other's space.
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');

    const bar = rule_of(css, '.hud__bar');
    const button = rule_of(css, '.dials__open');
    const panel = rule_of(css, '.tuning');

    expect(bar).toMatch(/padding:\s*var\(--hud-bar-top\)/);
    expect(button).toMatch(/min-height:\s*var\(--hud-bar-height\)/);
    // Both terms, because clearing only the safe area or only the button's
    // height still leaves the panel inside the bar.
    expect(panel).toMatch(/top:\s*calc\([^)]*var\(--hud-bar-top\)/);
    expect(panel).toMatch(/top:[^;]*var\(--hud-bar-height\)/);
  });

  it('hangs the sizing panel from the corner the dials are not in', () => {
    // The bar is `space-between`: the way out at the start, the microphone and
    // the lamp at the end. A panel at the end comes down the same edge as
    // whichever dial is opened, one over the other.
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');
    const panel = rule_of(css, '.tuning');
    const tray = rule_of(css, '.dials__tray');

    expect(panel).toMatch(/inset-inline-start:/);
    expect(panel).not.toMatch(/inset-inline-end:/);
    // The tray hangs under its own button, which is at the bar's end.
    expect(tray).toMatch(/inset-inline-end:/);
  });

  it('keeps the browser from zooming the page while a mode is open', () => {
    // Chrome on Android ignores `user-scalable=no` by design, so the only way
    // to keep a pinch over the game from zooming the whole page is to say the
    // element takes no browser gesture. Without it the gesture did nothing to
    // the scene and left the page zoomed, which is what «تنهار الصفحة ويجب عمل
    // refresh» was after «رجوع».
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');
    const block = /([^}]*)\{\s*touch-action:\s*none;?\s*\}/g;
    const selectors = [...css.matchAll(block)].map((m) => m[1] ?? '');
    const guard = selectors.find((one) => one.includes('.ui-layer'));
    expect(guard).toBeDefined();

    // In a session the overlay root is a fullscreen element; on a laptop
    // nothing is fullscreen, so the in-world screen has to be recognised too.
    expect(guard).toMatch(/:fullscreen/);
    expect(guard).toMatch(/:has\(\.screen--overlay\)/);

    // And *only* then: the start page is long and has to scroll.
    expect(guard).not.toMatch(/\.ui-layer\s*(,|\{|$)/);
  });

  it('really folds the dials away', () => {
    // Same trap, same cost: the tray is a grid, and an adult's two sliders
    // sitting open across a child's screen is the one thing it must not do.
    const css = readFileSync(join(process.cwd(), 'src/ui/styles/main.css'), 'utf8');

    expect(css).toMatch(/\.dials__tray\[hidden\]\s*\{\s*display:\s*none/);
  });
});
