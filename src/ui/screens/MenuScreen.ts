import type { GameContext } from '@/app/GameContext';
import { DisposableStore } from '@/core/Disposable';
import { creditLines } from '@/config/credits';
import { describeArBlocker, describeVoiceBlocker } from '@/platform/Capabilities';
import { createBoardBench, type BoardBench } from '../boardBench';
import { createBoardDiagram } from '../boardDiagram';
import { createSignalChain } from '../signalChain';
import { createGuideFace } from '../guideFace';
import { MENU_MOTES } from '../menuMotes';
import { createModeIcon } from '../menuIcons';
import { el, type Screen } from '../Screen';
import {
  ENGINE_LABELS,
  readHearingEngine,
  writeHearingEngine,
  type HearingEngine,
} from '@/voice/hearingPreference';
import {
  readRoomSenseSource,
  writeRoomSenseSource,
  SOURCE_LABELS,
  type RoomSenseSource,
} from '@/audio/roomSensePreference';
import { SerialTransport } from '@/audio/SerialTransport';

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


/** Main menu. Every button does exactly one thing: emit an intent. */
export class MenuScreen implements Screen {
  readonly id = 'menu';
  private readonly resources = new DisposableStore();
  /**
   * The bench, held so the source picker can stop a running trial.
   *
   * One device: changing the source while the old one is open would leave the
   * microphone held by ears nobody is looking at any more.
   */
  private bench: BoardBench | undefined;
  /** The simulator's own picture, revealed when the simulator is the source. */
  private chain: ReturnType<typeof createSignalChain> | undefined;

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
      el(
        'div',
        { className: 'motes', attrs: { 'aria-hidden': 'true' } },
        MENU_MOTES.map((mote) =>
          el('span', {
            className: mote.glyph
              ? `motes__one motes__one--glyph motes__one--${mote.kind}`
              : 'motes__one',
            ...(mote.glyph ? { text: mote.glyph } : {}),
            // Inline, because a column and a pace are **data**: this was
            // thirty-four near-identical CSS rules differing in four numbers.
            // See `menuMotes.ts` for where they come from.
            attrs: {
              style:
                `left:${mote.left}%;` +
                `animation-duration:${mote.seconds}s;` +
                `animation-delay:${mote.delay}s;` +
                `--drift:${mote.drift}px;` +
                (mote.glyph ? `font-size:${mote.size}rem` : `width:${mote.size}px;height:${mote.size}px`),
            },
          }),
        ),
      ),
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
   * **No box to open.** It was a native `<details>`, opening itself only when
   * something was wrong — which meant that on a working phone the adult saw
   * the word and nothing else, and had to guess that a tap would tell them
   * whether the microphone was allowed. «حالة الجهاز ابقها مفتوحة بدون
   * مربع منسدل». Three short rows are not what made this page long — the
   * recogniser switch's two paragraphs were, and those have their own section
   * — so the rows are simply on the page, read at a glance, with no state to
   * be in and nothing to discover.
   *
   * The warning mark stays beside the heading when something is wrong, because
   * at a glance down a page of grey rows a red mark is still faster than
   * reading three of them.
   */
  private buildSettings(context: GameContext): HTMLElement {
    const caps = context.capabilities;
    const deaf = describeVoiceBlocker(caps);
    const trouble = deaf !== undefined || describeArBlocker(caps) !== undefined || !caps.webgl;

    const heading = el('h2', { className: 'settings__summary' }, [
      el('span', { className: 'settings__title', text: 'حالة الجهاز' }),
      ...(trouble ? [el('span', { className: 'settings__alert', text: '⚠' })] : []),
    ]);

    return el(
      'section',
      { className: `settings${trouble ? ' settings--alert' : ''}` },
      [
        heading,
        el('div', { className: 'settings__body' }, [
          this.buildSource(context),
          // **Proof, on the first screen.** The AR panel shows the board
          // speaking, but only to somebody who has already started a camera
          // session and found a surface. The bench runs the same monitor here,
          // on whichever source is chosen, so that the one thing worth seeing
          // — lines from a board, or no board at all — is one press away.
          this.buildBench(context),
          this.buildStatus(caps),
        ]),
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
   * Where the effects are heard from, as three inputs and not a guess.
   *
   * Asked for as «اريد للصوت 3 مداخل»: the phone's own microphone, a real
   * Arduino Uno over USB, and the simulator. Each is a real thing that can be
   * opened and watched from this page, and the detail line under the switch
   * names what the chosen one actually is.
   *
   * **The game plays on the phone's microphone.** That is settled in
   * `chooseRoomSense`, which takes a logger and returns a `MicLevel` with
   * nothing to read — so nothing an adult does with this switch can reach a
   * mode, and `chooseRoomSense.test.ts` holds that in place against every one
   * of the three values. What the switch moves is the demonstration: the bench
   * below it, the circuit drawing, and the simulator's own picture.
   *
   * **Pairing happens on the click.** Web Serial refuses its port chooser
   * unless a real gesture raised it, so the board button asks for one here and
   * now; every session after that finds the board without asking.
   */
  private buildSource(context: GameContext): HTMLElement {
    const chosen = readRoomSenseSource();

    const detail = el('p', {
      className: 'asr__detail',
      text: SOURCE_LABELS[chosen].detail,
    });

    const options: readonly RoomSenseSource[] = ['phone', 'board', 'simulated'];

    const track = el('div', {
      className: 'asr__choices asr__choices--three',
      attrs: {
        role: 'radiogroup',
        'aria-label': 'مصدر صوت المؤثّرات',
        'data-live': chosen,
      },
    });

    // The board's own extras: a way to pair one, and how to wire it. Shown only
    // while the board is the chosen input — wiring instructions under a
    // microphone are instructions for a thing nobody is looking at.
    const pair = el('button', {
      className: 'asr__pair',
      text: chosen === 'board' ? 'لوحة موصولة ✓' : 'وصل أردوينو عبر USB',
      attrs: { type: 'button' },
    });
    const wiring = el('p', {
      className: 'asr__wiring',
      text: 'التوصيل: + إلى 5V، و G إلى GND، و A0 إلى A0. طرف D0 يبقى حرّاً. ثمّ ارفع السكتش من hardware/room-sense وافتح الصفحة على متصفّح يدعم Web Serial.',
    });
    const boardOnly = el('div', { className: 'asr__extras' }, [pair, wiring]);

    // The simulator's picture lives here rather than inside the bench: it is
    // what this input *is*, so it belongs beside the choice of it.
    const chain = createSignalChain();
    this.chain = chain;

    const paint = (now: RoomSenseSource): void => {
      track.setAttribute('data-live', now);
      detail.textContent = SOURCE_LABELS[now].detail;
      boardOnly.hidden = now !== 'board';
      chain.element.hidden = now !== 'simulated';
    };

    const buttons = options.map((source) => {
      const button = el(
        'button',
        {
          className: 'asr__choice',
          attrs: {
            type: 'button',
            role: 'radio',
            'aria-checked': String(source === chosen),
            'data-source': source,
          },
        },
        [
          el('span', { className: 'asr__where', text: SOURCE_LABELS[source].where }),
          el('span', { className: 'asr__name', text: SOURCE_LABELS[source].name }),
        ],
      );
      button.classList.toggle('asr__choice--on', source === chosen);

      const onClick = (): void => {
        // One device. A trial left open on the old input would hold the
        // microphone with nobody watching it, and the next mode would find the
        // recogniser deaf with this switch to blame.
        this.bench?.stop();

        writeRoomSenseSource(source);
        // Repainted from the stored value rather than from `source`: a storage
        // that refused the write must not leave a tick beside a setting that
        // did not take.
        const now = readRoomSenseSource();
        for (const other of buttons) {
          const its = other.getAttribute('data-source');
          other.classList.toggle('asr__choice--on', its === now);
          other.setAttribute('aria-checked', String(its === now));
        }
        paint(now);
      };
      button.addEventListener('click', onClick);
      this.resources.addFn(() => button.removeEventListener('click', onClick));
      return button;
    });

    for (const button of buttons) track.appendChild(button);

    const onPair = (): void => {
      // A refusal is an answer and not a fault: nothing is claimed, and the
      // line underneath says what is running instead.
      void new SerialTransport(context.logger).pair().then((pairedNow) => {
        if (!pairedNow) {
          detail.textContent = 'لم تُختَر لوحة. وصّلها واضغط مرّة أخرى، أو اختر المحاكي.';
          return;
        }
        writeRoomSenseSource('board');
        const kept = readRoomSenseSource() === 'board';
        pair.textContent = kept ? 'لوحة موصولة ✓' : 'وصل أردوينو عبر USB';
        detail.textContent = kept
          ? 'لوحة موصولة: منصّة التجربة تحتها تعمل عليها.'
          : 'وُصلت اللوحة، لكنّ المتصفّح رفض حفظ الاختيار لهذه الجلسة.';
      });
    };
    pair.addEventListener('click', onPair);
    this.resources.addFn(() => pair.removeEventListener('click', onPair));

    boardOnly.hidden = chosen !== 'board';
    chain.element.hidden = chosen !== 'simulated';

    return el('div', { className: 'asr asr--board' }, [
      el('p', { className: 'asr__heading', text: 'مصدر صوت المؤثّرات' }),
      track,
      detail,
      boardOnly,
      chain.element,
    ]);
  }

  /**
   * The bench: two questions, asked separately, and nothing else started.
   *
   * It holds the microphone while it runs, so it is stopped when the screen
   * goes — otherwise an adult who opened it and then entered a mode would find
   * the speech recogniser quietly deaf, with the start page to blame and
   * nothing saying so.
   */
  private buildBench(context: GameContext): HTMLElement {
    const bench = createBoardBench(context.logger);
    this.bench = bench;
    this.resources.addFn(() => bench.stop());

    // Both drawings are fed by the bench rather than opening a source of their
    // own: three things asking for the microphone would fight over it, and a
    // drawing with its own numbers could show a circuit working that is not.
    const diagram = createBoardDiagram();
    bench.watch(diagram.show);

    // The simulator's picture, built up beside the switch, is fed from here for
    // the same reason. It is the one place the two sections meet.
    const chain = this.chain;
    if (chain) bench.watch(chain.show);

    return el('div', { className: 'bench__pair' }, [bench.element, diagram.element]);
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
