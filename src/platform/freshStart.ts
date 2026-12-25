/**
 * Loading the page again when nothing less will bring the pictures back.
 *
 * A browser that has lost a page's graphics may refuse that page a new context
 * until it is loaded again. «إعادة المحاولة» then led back to the start page and
 * the next mode ended on the same sad cat, until somebody reloaded by hand. So
 * the game does it, **once**: a page that fails again straight afterwards has
 * something else wrong with it, and must say so rather than load for ever.
 */

const KEY = 'ar-voice-animals:fresh-start';
/** A second failure this soon after a fresh start is not one a fresh start mends. */
const TOO_SOON_MS = 60_000;

export interface FreshStartOptions {
  readonly reload: () => void;
  readonly storage?: Pick<Storage, 'getItem' | 'setItem'>;
  readonly now?: () => number;
}

/** Reloads and answers true, or answers false when it has just been tried. */
export function startFresh({ reload, storage, now = Date.now }: FreshStartOptions): boolean {
  try {
    const store = storage ?? sessionStorage;
    const last = Number(store.getItem(KEY));
    if (last > 0 && now() - last < TOO_SOON_MS) return false;
    store.setItem(KEY, String(now()));
  } catch {
    // Nowhere to remember it means nothing to stop it repeating.
    return false;
  }
  reload();
  return true;
}
