import type { BoardMonitor } from '@/audio/RoomSense';
import { parseReading } from '@/audio/boardReadings';
import { el } from './Screen';

export interface SignalChainView {
  readonly element: HTMLElement;
  /** Feeds the chain the latest lines, so every stage lights from a real one. */
  show(monitor: BoardMonitor | undefined): void;
  /** Back to a still diagram: nothing is moving through it. */
  clear(): void;
}

/**
 * The path a noise takes, drawn, with the board's own line in the middle of it.
 *
 * The circuit drawing answers *what is wired to what*. This answers the other
 * half — *where does the sound go* — and the two are not the same picture. A
 * child's clap enters at the left and comes out as something the game can act
 * on at the right, and every box between them is a real step with a name
 * somebody can look up.
 *
 * **Left to right, and `dir="ltr"` on purpose.** A signal chain mirrored reads
 * as the sound travelling backwards. The captions inside each box are Arabic
 * and read normally; only the order of the boxes is fixed.
 *
 * **It lights only from real readings.** `show` is handed the same monitor the
 * bench is reading, and the `R` line in the fourth box is the line as sent. A
 * chain that animated on a timer would be an animation; this one stops the
 * moment the board does.
 */
export function createSignalChain(): SignalChainView {
  const stages = [
    { key: 'ear', icon: '🎤', name: 'صوت الطفل', under: 'تصفيق · فرقعة · صفير · نفخ' },
    { key: 'adc', icon: 'ADC', name: 'تحويل رقمي', under: '١٠ بت · ١٠ كيلوهرتز' },
    { key: 'loop', icon: 'loop()', name: 'حساب الأردوينو', under: 'علوّ · تردّد · ذروة' },
    { key: 'line', icon: '—', name: 'سطر اللوحة', under: 'R level zcr peak' },
    { key: 'game', icon: '🪄', name: 'فوفو', under: 'المؤثّر يصل اللعبة' },
  ] as const;

  const boxes = stages.map(({ icon, name, under }, i) =>
    el(
      'div',
      {
        className: 'chain__stage',
        // The travelling light is a stagger, not five separate animations: one
        // delay per box, so what the eye follows is a single thing moving.
        attrs: { style: `--step: ${i}` },
      },
      [
        el('span', { className: 'chain__icon', text: icon }),
        el('span', { className: 'chain__name', text: name }),
        el('span', { className: 'chain__under', text: under }),
      ],
    ),
  );

  // The fourth box carries the line itself once one arrives, in place of the
  // `R level zcr peak` shape it starts as.
  const lineUnder = boxes[3]!.querySelector('.chain__under') as HTMLElement;

  const row = el('div', { className: 'chain__row', attrs: { dir: 'ltr' } });
  boxes.forEach((box, i) => {
    if (i > 0) row.appendChild(el('span', { className: 'chain__arrow', text: '▸' }));
    row.appendChild(box);
  });

  const element = el('div', { className: 'chain' }, [
    el('p', {
      className: 'chain__heading',
      text: 'مسار الصوت في المحاكي',
    }),
    row,
    el('p', {
      className: 'chain__note',
      text: 'الميكروفون يحوّل فقط: يأخذ الصوت ويحوّله أرقاماً بعشر خانات، تماماً كما يفعل محوّل الأردوينو. الحكم بعد ذلك على اللوحة — نفس حساب السكتش المرفوع على الأونو، سطراً بسطر.',
    }),
  ]);

  const clear = (): void => {
    element.classList.remove('chain--live');
    lineUnder.textContent = 'R level zcr peak';
  };

  const show = (monitor: BoardMonitor | undefined): void => {
    if (!monitor) {
      clear();
      return;
    }
    const last = monitor.lines.at(-1);
    // Parsed with the game's own parser rather than a second one: a diagram
    // that read the line its own way could light a stage on a number the game
    // never saw.
    const reading = last ? parseReading(last) : undefined;

    element.classList.add('chain--live');
    lineUnder.textContent = reading
      ? `R ${reading.level} ${reading.zcr} ${reading.peak}`
      : (last ?? 'R level zcr peak');
  };

  return { element, show, clear };
}
