/**
 * Fingers snapping, for «فرقعة».
 *
 * **Drawn, because the emoji cannot be relied on.** The nearest one, a hand with
 * finger and thumb crossed, arrived in 2021: Windows 10 has no picture for it
 * and shows an empty box, and so do phones before Android 12. Its colours are
 * those of the clapping hands it stands beside, and it is sized in `em`, so it
 * sits in a line of text the way they do.
 */
const DRAWING = `<svg viewBox="0 0 32 32" width="1.15em" height="1.15em" aria-hidden="true" focusable="false">
<g fill="none" stroke-linecap="round" stroke-linejoin="round">
<path d="M10.5 1.5v3.6M3.2 4.2l2.6 2.7M17.8 4.2l-2.6 2.7" stroke="#fff3b0" stroke-width="2.2"/>
<path d="M13 21h11v9H13z" stroke="#a8690a" stroke-width="3.4"/><path d="M13 21h11v9H13z" fill="#ffc83d" stroke="#ffc83d" stroke-width="1.6"/>
<path d="M25 21.5l1.5-5.5-6.5-.5" stroke="#a8690a" stroke-width="6.3999999999999995"/><path d="M25 21.5l1.5-5.5-6.5-.5" stroke="#ffc83d" stroke-width="4.6"/>
<path d="M23.5 20l-1.5-8.5-10-.8" stroke="#a8690a" stroke-width="6.3999999999999995"/><path d="M23.5 20l-1.5-8.5-10-.8" stroke="#ffc83d" stroke-width="4.6"/>
<path d="M14.5 24l-5-5.5.2-6" stroke="#a8690a" stroke-width="6.3999999999999995"/><path d="M14.5 24l-5-5.5.2-6" stroke="#ffc83d" stroke-width="4.6"/>
<path d="M14.5 24h6v4h-6z" fill="#ffc83d"/>
</g></svg>`;

export function createSnapIcon(): HTMLElement {
  const holder = document.createElement('span');
  holder.className = 'snap-icon';
  holder.innerHTML = DRAWING;
  return holder;
}
