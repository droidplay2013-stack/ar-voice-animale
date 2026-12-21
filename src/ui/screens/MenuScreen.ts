import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { creditLines } from '@/config/credits';
import { describeArBlocker, describeVoiceBlocker } from '@/platform/Capabilities';
import { createGuideFace } from '../guideFace';
import { createModeIcon } from '../menuIcons';
import { el, type Screen } from '../Screen';
import {
  ENGINE_LABELS,
  readHearingEngine,
  writeHearingEngine,
  type HearingEngine,
} from '@/voice/hearingPreference';

interface MenuEntry {
  readonly label: string;
  readonly event:
    | 'ui:play-requested'
    | 'ui:studio-requested'
    | 'ui:missions-requested'
    | 'ui:music-requested'
    | 'ui:english-requested'
    | 'ui:arabic-requested';
  readonly modifier: string;
  /**
   * Which mode this is, for the icon's own colour.
   *
   * Seven badges in one grey gave the page a list that had to be read word by
   * word — nothing about the shape of it told you where anything was. A tint
   * per mode makes it scannable, and a child who cannot read yet can still
   * learn that the dog is the green one.
   */
  readonly mode: string;
}

/**
 * What a child can start, and nothing else.
 *
 * **Each name says what the child does.** Asked for as «اريد اختيار اسماء
 * الفقرات بشكل ادق حسب طبيعة الفقرة». Two of them named something other than
 * the activity and one named nothing at all:
 *
 *   - «الإنجليزية» named a language. The mode is the letter quiz in English,
 *     so it is «احزر الحرف الإنجليزي», and the Arabic one gained «العربي» to
 *     match — side by side they now differ by the one word that differs.
 *   - «العب مع الكلب» could be any dog game. The whole mode is that the dog
 *     obeys a spoken word, so it is «كلّم الكلب».
 *   - «حفلة الموسيقى» described a setting. What happens is that فوفو dances to
 *     whatever is playing, so it is «ارقص مع فوفو» — and it names the one
 *     character the child already knows.
 *
 * «ارسم لي» is left alone: it is not a description, it is the sentence the
 * child says once the mode opens, which is as precise as a name gets.
 *
 * **None of them is gold any more.** The studio was `primary` — a filled amber
 * slab, taller and brighter than the rest — on the reasoning that it was the
 * game's front door. Asked «ولماذا ارسم لي معلمة بالاصفر؟», and there is no
 * good answer: a child has no reason to prefer it, and a page that shouts one
 * of six choices is a page that has decided for them. Six equal rows, and only
 * «المهمّات» still looks different, because it is the only one that is not
 * built.
 *
 * **«معاينة ثلاثية الأبعاد» used to be a seventh entry and is not one now.** It
 * was the way into the flat world for a device without AR — but `App` already
 * goes there by itself: a phone that cannot hold a session gets the preview and
 * a line saying why, from the same tap. So the button offered a child a choice
 * between «play» and «play, but worse», and was the only entry on the page that
 * named a rendering mode rather than a thing to do.
 */
export const MENU_ENTRIES: readonly MenuEntry[] = [
  // The magic dust, which is what this mode actually is. The genie itself is
  // the app's mark at the top of the page and would only be repeating itself.
  { label: 'ارسم لي', event: 'ui:studio-requested', mode: 'studio', modifier: 'secondary' },
  // A letter, not a picture of letters. 🔠 and 🔤 both draw a tiny grid of
  // Latin characters that is unreadable at this size and says "English" for a
  // mode about Arabic. The badge is already a tile, so the letter can sit in it
  // exactly as it does on the answer buttons inside the game.
  { label: 'احزر الحرف العربي', event: 'ui:arabic-requested', mode: 'arabic', modifier: 'secondary' },
  { label: 'احزر الحرف الإنجليزي', event: 'ui:english-requested', mode: 'english', modifier: 'secondary' },
  { label: 'كلّم الكلب', event: 'ui:play-requested', mode: 'dog', modifier: 'secondary' },
  { label: 'ارقص مع فوفو', event: 'ui:music-requested', mode: 'music', modifier: 'secondary' },
  // Kept on purpose, though it only raises a «قادمة قريباً» notice: asked for
  // as «دع خانة المهمات كتطوير مسبق للبرنامج». The events it will use are
  // already declared in `GameEvents` under «missions (phase 10)».
  { label: 'المهمّات', event: 'ui:missions-requested', mode: 'missions', modifier: 'soon' },
];

/**
 * The drifting specks, and which of them are letters.
 *
 * Fifteen letters among twenty-two motes. All of them as letters would be an
 * alphabet chart floating behind the page; none would be dust that means
 * nothing.
 *
 * The ratio held at a little under half through nine → fourteen → twenty-two,
 * and then went past it on purpose: «كثر في الخلفية حركة الحروف». What
 * changed is not just the count — the letters now turn as they rise (see
 * `.motes__one--letter`), so the page behind the buttons reads as writing
 * drifting through it rather than specks with a few characters among them.
 * Plain dust is still a third of them, which is what keeps it from being a
 * chart.
 *
 * `undefined` is a plain speck. They are listed rather than chosen at random so
 * that the letters land in columns that are spread across the page — the random
 * version put three of them in the right-hand third on the first reload.
 */
const MOTES: readonly (string | undefined)[] = [
  'أ',
  undefined,
  'د',
  'ب',
  undefined,
  'س',
  'ط',
  undefined,
  'م',
  undefined,
  'ر',
  'ل',
  undefined,
  'ن',
  undefined,
  'ج',
  'ق',
  undefined,
  'ع',
  undefined,
  'ح',
  'هـ',
];

/** Main menu. Every button does exactly one thing: emit an intent. */
export class MenuScreen implements Screen {
  readonly id = 'menu';
  private readonly resources = new DisposableStore();

  mount(context: GameContext): HTMLElement {
    const buttons = MENU_ENTRIES.map((entry) => {
      // Drawn, not an emoji. Why the whole set was redrawn is in `menuIcons.ts`.
      const badge = el('span', { className: `menu__emoji menu__emoji--${entry.mode}` });
      badge.appendChild(createModeIcon(entry.mode));

      const button = el(
        'button',
        { className: `menu__button menu__button--${entry.modifier}`, attrs: { type: 'button' } },
        [
          badge,
          el('span', { className: 'menu__label', text: entry.label }),
        ],
      );
      const onClick = (): void => context.bus.emit(entry.event, {});
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));

      // **The light follows the pointer.** The row carries where the cursor is
      // inside it, and the stylesheet puts a soft highlight there. Asked for as
      // «اريد عند التمرير بالماوس ان تتفاعل الصفحة».
      //
      // `pointermove` rather than `mousemove`, so a pen reaches it too, and
      // guarded on `pointerType` so a finger does not: on a touch screen the
      // only pointer event before a tap *is* the tap, so a phone would get a
      // highlight that appears at the moment it is no longer wanted. The
      // stylesheet gates the whole effect on `hover: hover` as well — this is
      // the half of that gate the browser cannot do for us.
      const onMove = (event: PointerEvent): void => {
        if (event.pointerType === 'touch') return;
        const box = button.getBoundingClientRect();
        button.style.setProperty('--px', `${event.clientX - box.left}px`);
        button.style.setProperty('--py', `${event.clientY - box.top}px`);
      };
      button.addEventListener('pointermove', onMove);
      this.resources.addFn(() => button.removeEventListener('pointermove', onMove));

      return button;
    });

    // The badge is a wrapper around the drawing rather than the drawing itself,
    // so the glow stays the stylesheet's business.
    const mark = el('span', { className: 'menu__mark' });
    // Letters lifting away from him. Three widening rings were here and read as
    // a wifi symbol, which is a fair reading of three concentric arcs; what
    // replaced them is the thing he actually does. See `.menu__rings` for why
    // these are not a repeat of the sparkles already inside the drawing.
    mark.appendChild(
      el('span', { className: 'menu__rings', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { text: 'أ' }),
        el('span', { text: 'ب' }),
        el('span', { text: 'ج' }),
      ]),
    );
    mark.appendChild(createGuideFace());

    return el('section', { className: 'screen menu' }, [
      // Grouped, so the name is one block the layout can breathe around rather
      // than three things stacked with the same gap between them as the buttons.
      el('header', { className: 'menu__head' }, [
        // فوفو himself, saying a letter. Why the crystal that was here gave
        // way to the character, and where the crystal went, is in
        // `guideFace.ts`.
        mark,
        // The English name first and the Arabic under it: the second line is the
        // same name, not a tagline, so it stays in the subtitle slot.
        //
        // **The English was four adjectives in a row** — «Educational AR Audio
        // Interactive» — which is a list of the project's keywords rather than
        // a name anyone would say aloud. Same words, same claim, read as
        // English: it is learning, by voice, in augmented reality.
        el('h1', { className: 'menu__title', text: 'Interactive Voice Learning in AR' }),
        el('p', { className: 'menu__subtitle', text: 'تعليم تفاعلي صوتي بالواقع المعزّز' }),
        // Decorative, and said to be: it separates the name from the sentence
        // and carries no information a reader of the page would miss.
        el('hr', { className: 'menu__rule', attrs: { 'aria-hidden': 'true' } }),
        // **What the thing actually is, in one sentence.** Asked for as «تحت
        // العنوان اكتب نبذة مختصرة عن اللعبة». Until now the page opened with a
        // category — «تعليم تفاعلي صوتي» — which tells a parent what shelf it
        // belongs on and nothing about what their child will do.
        //
        // It names فوفو, because he is the one thing on the page a child
        // recognises, and then the two things the modes actually are: answering
        // out loud, and asking for something to be drawn. «في غرفتك» is the
        // whole point of the augmented reality and is the part a parent reading
        // a store page would not guess.
        //
        // His name is set in his own colour, which is the one thread between the
        // face at the top of the page and the sentence that explains it.
        el('p', { className: 'menu__tagline' }, [
          el('strong', { className: 'menu__tagline-name', text: 'فُوفُو' }),
          el('span', {
            text: ' مساعدٌ صغير يُعلّمك الحروف بصوتك، ويرسم لك ما تطلبه في غرفتك',
          }),
        ]),
      ]),
      // **Above the modes, not under them.** Asked for as «اريد اختيار سيرفر
      // التعرف على الكلام ظاهر في البداية وليس في نهاية الصفحة». It was on the
      // page already, but below six rows — so it was read after the decision it
      // applies to had been made, if it was read at all. It belongs where it is
      // chosen: before a mode is opened, because `chooseRecognition` runs
      // inside the tap that opens one.
      this.buildHearing(),
      el('nav', { className: 'menu__buttons' }, buttons),
      this.buildSettings(context),
      this.buildCredits(),
      // **Dust, drifting.** Asked for as «اريد شي متحرك في الصفحة». Not an
      // ornament picked for being pretty: dust gathering into a letter is the
      // thing the whole project does, so the one moving element on the page is
      // the same dust, before it has been asked to be anything. Behind
      // everything and untouchable, so it cannot eat a tap meant for a button.
      //
      // Last in the order on purpose. It is positioned absolutely, so where it
      // sits in the document does not change where it draws — but the entrance
      // animation staggers by `nth-child`, and putting this first would have
      // shifted every row's delay by one and left the credits unanimated.
      // **The wash under the dust.** Three very large, very soft blobs of
      // colour on long co-prime cycles, so the field behind the page is never
      // quite still. Asked for as «الخلفية غير انيقة» — fourteen specks on
      // a flat dark field is a page with one moving thing on it.
      el('div', { className: 'aurora', attrs: { 'aria-hidden': 'true' } }, [
        el('span', { className: 'aurora__one aurora__one--1' }),
        el('span', { className: 'aurora__one aurora__one--2' }),
        el('span', { className: 'aurora__one aurora__one--3' }),
      ]),
      el('div', { className: 'motes', attrs: { 'aria-hidden': 'true' } }, [
        ...Array.from({ length: MOTES.length }, (_, i) =>
          el('span', {
            className: MOTES[i]
              ? `motes__one motes__one--${i + 1} motes__one--letter`
              : `motes__one motes__one--${i + 1}`,
            ...(MOTES[i] ? { text: MOTES[i] } : {}),
          }),
        ),
      ]),
    ]);
  }

  dispose(): void {
    this.resources.dispose();
  }

  /**
   * Everything on this page that is not for the child, behind one word.
   *
   * The start page carried a recogniser switch with a paragraph under each of
   * its two options, and three device rows, above the credits — four blocks of
   * small grey text a four-year-old cannot read, between them taller than the
   * six buttons they sat under. On a phone the page scrolled before the child
   * had touched anything, which is the whole of «واجهة… من غير تعقيد».
   *
   * Nothing is removed. A native `<details>` keeps it one tap away, and brings
   * the keyboard and screen-reader behaviour with it rather than having it
   * rebuilt out of a button and `aria-expanded`.
   *
   * **It opens itself when something is actually wrong.** A section that must
   * be opened to find out the microphone is blocked is a section nobody opens:
   * the one moment this page has anything urgent to say is the moment the adult
   * does not know to look. The summary carries a mark too, so a closed section
   * still reads as «there is something here» rather than as furniture.
   */
  private buildSettings(context: GameContext): HTMLElement {
    const caps = context.capabilities;
    const deaf = describeVoiceBlocker(caps);
    const trouble = deaf !== undefined || describeArBlocker(caps) !== undefined || !caps.webgl;

    const summary = el('summary', { className: 'settings__summary' }, [
      el('span', { className: 'settings__title', text: 'حالة الجهاز' }),
      ...(trouble ? [el('span', { className: 'settings__alert', text: '⚠' })] : []),
    ]);

    return el(
      'details',
      {
        className: `settings${trouble ? ' settings--alert' : ''}`,
        ...(trouble ? { attrs: { open: '' } } : {}),
      },
      [
        summary,
        el('div', { className: 'settings__body' }, [this.buildStatus(caps)]),
      ],
    );
  }

  /**
   * Which recogniser to use, as a switch rather than a guess.
   *
   * **Read at startup rather than watched.** `chooseRecognition` runs inside
   * the tap that opens a mode, so a change made here applies to the next mode
   * opened, which is the next thing the adult does anyway. Nothing has to
   * listen for it, and a mode cannot have the ground moved under it mid-play.
   *
   * Named in engineering terms on purpose — «سمّه بشكل علمي». A switch labelled
   * «سريع» and «دقيق» would be a guess dressed as a fact; these name what runs
   * and where, and either can be looked up.
   */
  private buildHearing(): HTMLElement {
    const chosen = readHearingEngine();

    // One line, under the switch, saying what the chosen side actually does.
    // Both details at once was two paragraphs of engineering prose on a page a
    // child opens, and the adult still had to work out which half was live.
    const detail = el('p', { className: 'asr__detail', text: ENGINE_LABELS[chosen].detail });

    const options: readonly HearingEngine[] = ['server', 'device'];

    // The track carries the live side, so the sliding highlight is one element
    // moving rather than two backgrounds swapping. A swap reads as two separate
    // buttons blinking; a slide reads as one switch being thrown, which is what
    // it is.
    const track = el('div', {
      className: 'asr__choices',
      attrs: {
        role: 'radiogroup',
        'aria-label': 'محرّك التعرّف على الكلام',
        'data-live': chosen,
      },
    });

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
          el('span', { className: 'asr__where', text: ENGINE_LABELS[engine].where }),
          el('span', { className: 'asr__name', text: ENGINE_LABELS[engine].name }),
        ],
      );
      button.classList.toggle('asr__choice--on', engine === chosen);
      const onClick = (): void => {
        writeHearingEngine(engine);
        // Repainted from the stored value rather than from `engine`, so what the
        // adult sees is what was actually kept — a storage that refused the
        // write must not leave a tick next to a setting that did not take.
        const now = readHearingEngine();
        track.setAttribute('data-live', now);
        for (const other of buttons) {
          const its = other.getAttribute('data-engine');
          other.classList.toggle('asr__choice--on', its === now);
          other.setAttribute('aria-checked', String(its === now));
        }
        detail.textContent = ENGINE_LABELS[now].detail;
      };
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));
      return button;
    });

    for (const button of buttons) track.appendChild(button);

    return el('div', { className: 'asr' }, [
            // **Kinder, without giving up the precision.** Asked for as «التعرف
      // الآلي على الكلام يحتاج ان يكون الطف» — and asked earlier for «سمّه
      // بشكل علمي», which pulls the other way. The two settle like this: the
      // heading is a plain question anyone would ask, and the engine names stay
      // exactly where they were, under each half. The adult reads «how does
      // فوفو hear me» first and `ElevenLabs Scribe` second, instead of being
      // met by an acronym.
      el('p', { className: 'asr__heading', text: 'كيف يسمعك فوفو؟' }),
      track,
      detail,
    ]);
  }

  /**
   * The credits the asset licences require, in the work itself.
   *
   * Small, and last: a child is not the audience for it. But CC-BY asks for
   * attribution wherever the work appears, and the work appears here — a line
   * in the README is a credit in the repository, not in the game. It stays
   * outside the section above for the same reason: a credit behind a disclosure
   * is a credit the licence has to take on trust.
   */
  private buildCredits(): HTMLElement {
    return el('footer', { className: 'credits' }, [
      el('p', { className: 'credits__heading', text: 'المصادر' }),
      ...creditLines().map((line) => el('p', { className: 'credits__line', text: line })),
    ]);
  }

  /** Honest, child-safe device report — the same data the AR system will gate on. */
  private buildStatus(caps: GameContext['capabilities']): HTMLElement {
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
