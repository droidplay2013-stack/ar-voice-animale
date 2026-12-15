import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { el, type Screen } from '../Screen';

/**
 * The party HUD: pick a track, start it, stop it.
 *
 * Deliberately three buttons and nothing else. There is no volume slider, no
 * seek bar and no playlist, because everything a five-year-old needs from a
 * music player is "this one" and "stop" — and every extra control is one more
 * thing between them and the dancing.
 *
 * Starting a track has to happen **inside the tap**, so the handlers call
 * straight through rather than routing the intent through the bus and back.
 * An `AudioContext` created outside a gesture starts suspended and stays that
 * way, and the party would be a silent floor with a genie standing still on it.
 */

interface Track {
  readonly file: string;
  readonly label: string;
  readonly emoji: string;
}

/**
 * Short loops, not whole songs.
 *
 * 45 seconds each, mono, AAC at 64 kbps: about 360 kB apiece against the 4-5 MB
 * the full tracks weighed. A child dancing does not notice a loop and does
 * notice a wait, and music was otherwise the largest thing this game shipped —
 * heavier than the dog model and the entire recorded voice together.
 *
 * They are loudness-matched to each other as well. The analyser's auto-gain
 * keeps the *visuals* steady across tracks, but it cannot touch what comes out
 * of the speaker, and a child pressing the second button should not be startled.
 */
const TRACKS: readonly Track[] = [
  { file: '/music/music1.m4a', label: 'أغنية ١', emoji: '🎵' },
  { file: '/music/music2.m4a', label: 'أغنية ٢', emoji: '🎶' },
  { file: '/music/music3.m4a', label: 'أغنية ٣', emoji: '🎼' },
];

export class PartyScreen implements Screen {
  readonly id = 'party';

  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const fps = el('span', { className: 'hud__fps', text: '— fps' });
    this.resources.add(
      context.bus.on('perf:sample', ({ fps: value, frameMs }) => {
        fps.textContent = `${Math.round(value)} fps · ${frameMs.toFixed(1)} ms js`;
      }),
    );

    const back = el('button', {
      className: 'hud__back',
      text: 'رجوع',
      attrs: { type: 'button' },
    });
    const onBack = (): void => context.bus.emit('ui:exit-requested', {});
    back.addEventListener('click', onBack);
    this.resources.addFn(() => back.removeEventListener('click', onBack));

    const hint = el('p', {
      className: 'ar-hint',
      text: 'وجّه الكاميرا إلى الأرض ثم انقر 👆',
    });
    this.resources.add(
      context.bus.on('ar:surface-found', () => hint.classList.add('ar-hint--visible')),
    );
    this.resources.add(
      context.bus.on('ar:surface-lost', () => hint.classList.remove('ar-hint--visible')),
    );
    this.resources.add(
      context.bus.on('ar:animal-placed', () => hint.classList.remove('ar-hint--visible')),
    );

    const now = el('p', { className: 'guide-line guide-line--visible' });
    // The genie speaks for itself — it asks for music, then asks to dance. The
    // HUD only writes here when the *child* acts, so that what is on screen
    // always matches whichever of the two spoke last.
    this.resources.add(
      context.bus.on('guide:line', ({ text }) => {
        now.textContent = text;
        now.classList.add('guide-line--visible');
      }),
    );
    const tracks = el('nav', {
      className: 'choices',
      attrs: { 'aria-label': 'اختر أغنية' },
    });

    const stop = el('button', {
      className: 'choice choice--stop',
      attrs: { type: 'button' },
    }, [
      el('span', { className: 'choice__glyph', text: '⏸' }),
      el('span', { className: 'choice__name', text: 'إيقاف' }),
    ]);
    const onStop = (): void => {
      // Only the intent. The genie notices the silence on its next frame and
      // says the invitation itself, in its own words and its own voice.
      context.bus.emit('ui:music-stop', {});
    };
    stop.addEventListener('click', onStop);
    this.resources.addFn(() => stop.removeEventListener('click', onStop));

    for (const track of TRACKS) {
      const button = el('button', {
        className: 'choice',
        attrs: { type: 'button' },
      }, [
        el('span', { className: 'choice__glyph', text: track.emoji }),
        el('span', { className: 'choice__name', text: track.label }),
      ]);
      const onPlay = (): void => context.bus.emit('ui:music-play', { url: track.file });
      button.addEventListener('click', onPlay);
      this.resources.addFn(() => button.removeEventListener('click', onPlay));
      tracks.append(button);
    }
    tracks.append(stop);

    return el('section', { className: 'screen screen--overlay hud' }, [
      el('header', { className: 'hud__bar' }, [back, fps]),
      now,
      hint,
      el('footer', { className: 'hud__footer' }, [tracks]),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }
}
