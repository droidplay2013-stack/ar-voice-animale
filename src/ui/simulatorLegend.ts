import { el } from './Screen';

/**
 * The keys, shown to whoever is holding a keyboard instead of a phone.
 *
 * The simulator has always printed them to the console, which is fine for the
 * person who wrote it and useless for everyone else: a visitor who opens the
 * deployed link gets a room they can see and cannot move through, with no sign
 * that moving is even possible. They do not open devtools, and they should not
 * have to.
 *
 * It is deliberately a legend and not a tutorial. A desktop visitor is not the
 * audience the game is for — they are someone trying it out — so this says what
 * the keys are, once, and then gets out of the way. It fades after a while and
 * can be dismissed, because the thing underneath it is the thing they came for.
 */
const KEYS: readonly (readonly [string, string])[] = [
  ['اسحب بالفأرة', 'انظر حولك'],
  ['W A S D', 'تحرّك'],
  ['Q · E', 'انخفض · ارتفع'],
  ['نقرة', 'ضع المشهد'],
];

/** How long the legend stays before it fades on its own. */
const LINGER_MS = 14000;

export function mountSimulatorLegend(parent: HTMLElement): () => void {
  const rows = KEYS.map(([keys, what]) =>
    el('li', { className: 'legend__row' }, [
      el('kbd', { className: 'legend__keys', text: keys }),
      el('span', { className: 'legend__what', text: what }),
    ]),
  );

  const close = el('button', {
    className: 'legend__close',
    text: '×',
    attrs: { type: 'button', 'aria-label': 'إخفاء دليل المفاتيح' },
  });

  const legend = el('aside', { className: 'legend legend--visible' }, [
    el('p', { className: 'legend__title', text: 'أنت على حاسوب — الغرفة محاكاة' }),
    el('ul', { className: 'legend__rows' }, rows),
    close,
  ]);

  let gone = false;
  const hide = (): void => {
    if (gone) return;
    gone = true;
    legend.classList.remove('legend--visible');
    // Out of the layout once the fade is done, so it cannot swallow a tap
    // meant for the scene behind it.
    window.setTimeout(() => legend.remove(), 400);
  };

  close.addEventListener('click', hide);
  const timer = window.setTimeout(hide, LINGER_MS);

  parent.appendChild(legend);

  return () => {
    window.clearTimeout(timer);
    close.removeEventListener('click', hide);
    legend.remove();
  };
}
