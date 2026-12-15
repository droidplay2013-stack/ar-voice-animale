import type { Disposable } from '@/core/Disposable';
import type { GameContext } from '@/app/GameContext';

/**
 * A full-screen view. Screens are dumb: they render, they emit `ui:*` intents,
 * and they read events. They never call into game systems directly.
 */
export interface Screen extends Disposable {
  readonly id: string;
  /** Builds and returns the screen's root element. Called once per activation. */
  mount(context: GameContext): HTMLElement;
}

/** Small helper to keep screen code declarative instead of a pile of createElement calls. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  options: { className?: string; text?: string; attrs?: Record<string, string> } = {},
  children: readonly HTMLElement[] = [],
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (options.className) node.className = options.className;
  if (options.text !== undefined) node.textContent = options.text;
  for (const [key, value] of Object.entries(options.attrs ?? {})) node.setAttribute(key, value);
  for (const child of children) node.appendChild(child);
  return node;
}
