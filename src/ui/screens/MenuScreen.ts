import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { creditLines } from '@/config/credits';
import { describeArBlocker, describeVoiceBlocker } from '@/platform/Capabilities';
import { el, type Screen } from '../Screen';
import {
  ENGINE_LABELS,
  readHearingEngine,
  writeHearingEngine,
  type HearingEngine,
} from '@/voice/hearingPreference';

interface MenuEntry {
  readonly label: string;
  readonly emoji: string;
  readonly event:
    | 'ui:play-requested'
    | 'ui:studio-requested'
    | 'ui:preview-requested'
    | 'ui:missions-requested'
    | 'ui:music-requested'
    | 'ui:english-requested'
    | 'ui:arabic-requested';
  readonly modifier: string;
}

export const MENU_ENTRIES: readonly MenuEntry[] = [
  // The magic dust, which is what this mode actually is. The genie itself is
  // the app's mark at the top of the page and would only be repeating itself.
  { label: 'ارسم لي', emoji: '✨', event: 'ui:studio-requested', modifier: 'primary' },
  // A letter, not a picture of letters. 🔠 and 🔤 both draw a tiny grid of
  // Latin characters that is unreadable at this size and says "English" for a
  // mode about Arabic. The badge is already a tile, so the letter can sit in it
  // exactly as it does on the answer buttons inside the game.
  { label: 'احزر الحرف', emoji: 'أ', event: 'ui:arabic-requested', modifier: 'secondary' },
  { label: 'الإنجليزية', emoji: 'A', event: 'ui:english-requested', modifier: 'secondary' },
  { label: 'العب مع الكلب', emoji: '🐶', event: 'ui:play-requested', modifier: 'secondary' },
  { label: 'المهمّات', emoji: '⭐', event: 'ui:missions-requested', modifier: 'secondary' },
  { label: 'حفلة الموسيقى', emoji: '🎶', event: 'ui:music-requested', modifier: 'secondary' },
  // PLAY means AR wherever AR works. This is the way back to the flat 3D
  // world — the fallback for devices without it, and the only way to see the
  // animal on a desktop.
  { label: 'معاينة ثلاثية الأبعاد', emoji: '👀', event: 'ui:preview-requested', modifier: 'ghost' },
];

/** Main menu. Every button does exactly one thing: emit an intent. */
export class MenuScreen implements Screen {
  readonly id = 'menu';
  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const buttons = MENU_ENTRIES.map((entry) => {
      const button = el(
        'button',
        { className: `menu__button menu__button--${entry.modifier}`, attrs: { type: 'button' } },
        [
          el('span', { className: 'menu__emoji', text: entry.emoji }),
          el('span', { className: 'menu__label', text: entry.label }),
        ],
      );
      const onClick = (): void => context.bus.emit(entry.event, {});
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));
      return button;
    });

    return el('section', { className: 'screen menu' }, [
      // Grouped, so the name is one block the layout can breathe around rather
      // than three things stacked with the same gap between them as the buttons.
      el('header', { className: 'menu__head' }, [
        // Not 🧞, which renders as a blue bottle-genie that looks nothing like
        // فوفو — a round yellow face — so the page opened on a character the
        // child never meets. Not 🪄 either: it is a 2020 addition and drew an
        // empty box on the first machine it was tried on. This one has been in
        // every emoji font since 2015.
        el('span', { className: 'menu__mark', text: '🔮' }),
        // The English name first and the Arabic under it: the second line is the
        // same name, not a tagline, so it stays in the subtitle slot.
        el('h1', { className: 'menu__title', text: 'Educational AR Audio Interactive' }),
        el('p', { className: 'menu__subtitle', text: 'تعليم تفاعلي صوتي بالواقع المعزّز' }),
      ]),
      el('nav', { className: 'menu__buttons' }, buttons),
      this.buildHearing(),
      this.buildStatus(context),
      this.buildCredits(),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }

  /**
   * Which recogniser to use, as a switch rather than a guess.
   *
   * **Here, and read at startup rather than watched.** `chooseRecognition`
   * runs once per session, inside the tap that opens a mode — so a change made
   * on this page applies to the next mode opened, which is the next thing the
   * adult does anyway. Nothing has to listen for it, and a mode cannot have the
   * ground moved under it mid-session.
   *
   * Below the buttons and above the device report, because that is the order it
   * belongs in: the child's six buttons first, then the two things an adult
   * came to this page for.
   *
   * Named in engineering terms on purpose — «سمّه بشكل علمي». A switch labelled
   * «سريع» and «دقيق» would be a guess dressed as a fact; these name what runs
   * and where, and either can be looked up.
   */
  private buildHearing(): HTMLElement {
    const chosen = readHearingEngine();

    const options: readonly HearingEngine[] = ['server', 'device'];
    const buttons = options.map((engine) => {
      const button = el(
        'button',
        {
          className: 'asr__choice',
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': String(engine === chosen),
            'data-engine': engine,
          },
        },
        [
          el('span', { className: 'asr__name', text: ENGINE_LABELS[engine].name }),
          el('span', { className: 'asr__detail', text: ENGINE_LABELS[engine].detail }),
        ],
      );
      button.classList.toggle('asr__choice--on', engine === chosen);
      const onClick = (): void => {
        writeHearingEngine(engine);
        // Repainted from the stored value rather than from `engine`, so what the
        // adult sees is what was actually kept — a storage that refused the
        // write must not leave a tick next to a setting that did not take.
        const now = readHearingEngine();
        for (const other of buttons) {
          const its = other.getAttribute('data-engine');
          other.classList.toggle('asr__choice--on', its === now);
          other.setAttribute('aria-checked', String(its === now));
        }
      };
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));
      return button;
    });

    return el('div', { className: 'asr' }, [
      el('p', { className: 'asr__heading', text: 'التعرّف الآلي على الكلام (ASR)' }),
      el('div', { className: 'asr__choices', attrs: { role: 'radiogroup' } }, buttons),
    ]);
  }

  /**
   * The credits the asset licences require, in the work itself.
   *
   * Small, and last: a child is not the audience for it. But CC-BY asks for
   * attribution wherever the work appears, and the work appears here — a line
   * in the README is a credit in the repository, not in the game.
   */
  private buildCredits(): HTMLElement {
    return el('footer', { className: 'credits' }, [
      el('p', { className: 'credits__heading', text: 'المصادر' }),
      ...creditLines().map((line) => el('p', { className: 'credits__line', text: line })),
    ]);
  }

  /** Honest, child-safe device report — the same data the AR system will gate on. */
  private buildStatus(context: GameContext): HTMLElement {
    const caps = context.capabilities;
    const blocker = describeArBlocker(caps);
    const deaf = describeVoiceBlocker(caps);
    const rows = [
      { label: 'الواقع المعزّز', ok: blocker === undefined },
      { label: 'الميكروفون والصوت', ok: deaf === undefined },
      { label: 'الرسوم ثلاثية الأبعاد', ok: caps.webgl },
    ];

    return el(
      'div',
      { className: 'status' },
      [
        ...rows.map((row) =>
          el('div', { className: `status__row status__row--${row.ok ? 'ok' : 'bad'}` }, [
            el('span', { className: 'status__icon', text: row.ok ? '✓' : '✕' }),
            el('span', { text: row.label }),
          ]),
        ),
        // The reason, not only the cross. A tick that turns into a cross says
        // something is wrong; it does not say that the page needs to be opened
        // over https, which is the one thing that would fix it.
        ...(deaf ? [el('p', { className: 'status__why', text: deaf })] : []),
      ],
    );
  }
}
