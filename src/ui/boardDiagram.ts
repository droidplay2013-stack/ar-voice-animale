import type { BoardMonitor } from '@/audio/RoomSense';
import { parseReading } from '@/audio/boardReadings';
import { el } from './Screen';

export interface BoardDiagramView {
  readonly element: HTMLElement;
  /** Feeds the drawing the board's latest lines, so it shows the real numbers. */
  show(monitor: BoardMonitor | undefined): void;
  /** Back to a still drawing: nothing is sending. */
  clear(): void;
}

/**
 * The circuit, drawn, with the board's own numbers running through it.
 *
 * **Why a drawing and not a photograph.** There is no board on the table. A
 * photograph of somebody else's Uno would be a picture of a thing that is not
 * in this project; a drawing of *this* circuit, carrying *these* readings, is
 * the circuit the code implements — the same three wires, the same three pins,
 * the same `R <level> <zcr> <peak>` the sketch prints.
 *
 * **Why it is live.** A static schematic proves only that somebody can draw.
 * The numbers under the board are the ones the simulated Uno is producing at
 * that moment, and the signal along the A0 wire moves only while readings are
 * arriving — so the drawing cannot show a working circuit unless there is one.
 * «كعرض لآلية عمله وانه يعمل فعلا» is two claims, and this answers both with
 * one picture.
 *
 * The drawing is left-to-right: a circuit diagram mirrored is a different
 * circuit. The captions around it are not.
 */
export function createBoardDiagram(): BoardDiagramView {
  const svg = `
<svg viewBox="0 0 360 210" role="img" aria-label="رسم الدائرة: حسّاس صوت KY-038 موصول بلوحة أردوينو أونو">
  <!-- the KY-038 sound sensor module -->
  <rect class="dia__pcb dia__pcb--sensor" x="12" y="46" width="96" height="104" rx="5"/>
  <circle class="dia__mic" cx="40" cy="74" r="15"/>
  <circle class="dia__mic-face" cx="40" cy="74" r="8"/>
  <rect class="dia__pot" x="66" y="62" width="24" height="24" rx="3"/>
  <circle class="dia__led" cx="30" cy="112" r="4"/>
  <circle class="dia__led" cx="46" cy="112" r="4"/>
  <text class="dia__chip" x="60" y="140">KY-038</text>

  <!-- its four pins, right edge -->
  <rect class="dia__pin" x="104" y="60" width="12" height="9"/>
  <rect class="dia__pin" x="104" y="79" width="12" height="9"/>
  <rect class="dia__pin" x="104" y="98" width="12" height="9"/>
  <rect class="dia__pin dia__pin--idle" x="104" y="117" width="12" height="9"/>
  <text class="dia__pin-name" x="100" y="68">A0</text>
  <text class="dia__pin-name" x="100" y="87">G</text>
  <text class="dia__pin-name" x="100" y="106">+</text>
  <text class="dia__pin-name dia__pin-name--idle" x="100" y="125">D0</text>

  <!-- the Arduino Uno -->
  <rect class="dia__pcb dia__pcb--uno" x="196" y="30" width="150" height="150" rx="6"/>
  <rect class="dia__usb" x="336" y="48" width="20" height="26" rx="2"/>
  <rect class="dia__header" x="206" y="34" width="120" height="10" rx="2"/>
  <rect class="dia__header" x="206" y="166" width="120" height="10" rx="2"/>
  <rect class="dia__ic" x="236" y="96" width="62" height="22" rx="2"/>
  <text class="dia__chip dia__chip--uno" x="267" y="112">ATmega328P</text>
  <text class="dia__chip dia__chip--uno" x="271" y="62">ARDUINO UNO</text>

  <!-- the three pins it uses -->
  <rect class="dia__pin" x="190" y="74" width="12" height="9"/>
  <rect class="dia__pin" x="190" y="112" width="12" height="9"/>
  <rect class="dia__pin" x="190" y="131" width="12" height="9"/>
  <text class="dia__pin-name dia__pin-name--right" x="208" y="82">5V</text>
  <text class="dia__pin-name dia__pin-name--right" x="208" y="120">GND</text>
  <text class="dia__pin-name dia__pin-name--right" x="208" y="139">A0</text>

  <!-- the wires. The signal one is drawn last so it sits on top. -->
  <path class="dia__wire dia__wire--power" d="M116 102 H150 V78 H190"/>
  <path class="dia__wire dia__wire--ground" d="M116 83 H162 V116 H190"/>
  <path class="dia__wire dia__wire--signal" d="M116 64 H134 V135 H190"/>
  <path class="dia__spark" d="M116 64 H134 V135 H190"/>
</svg>`;

  const figure = el('div', { className: 'dia__canvas' });
  figure.innerHTML = svg;

  const readout = el('pre', { className: 'dia__readout', attrs: { dir: 'ltr' } });
  const label = el('span', { className: 'dia__label' });

  const numbers = [
    { key: 'level', name: 'العلوّ' },
    { key: 'zcr', name: 'التردّد' },
    { key: 'peak', name: 'الذروة' },
  ] as const;
  const cells = numbers.map(({ name }) =>
    el('span', { className: 'dia__cell' }, [
      el('span', { className: 'dia__cell-name', text: name }),
      el('span', { className: 'dia__cell-value', text: '—' }),
    ]),
  );
  const values = cells.map((cell) => cell.querySelector('.dia__cell-value') as HTMLElement);

  const body = el('div', { className: 'dia__body' }, [
    figure,
    el('div', { className: 'dia__numbers' }, cells),
    readout,
    label,
    el('p', {
      className: 'dia__note',
      text: 'الأسلاك ثلاثة: + إلى 5V، و G إلى GND، و A0 إلى A0. طرف D0 يبقى غير موصول — هو مجرّد عتبة تضبطها بمفكّ، واللوحة أقدر على الحكم من مقاوِم.',
    }),
  ]);
  body.setAttribute('hidden', 'hidden');

  const open = el('button', {
    className: 'dia__open',
    text: 'كيف تعمل اللوحة؟',
    attrs: { type: 'button', 'aria-expanded': 'false' },
  });

  open.addEventListener('click', () => {
    const shown = !body.hasAttribute('hidden');
    if (shown) body.setAttribute('hidden', 'hidden');
    else body.removeAttribute('hidden');
    open.setAttribute('aria-expanded', String(!shown));
    open.textContent = shown ? 'كيف تعمل اللوحة؟' : 'إخفاء الرسم';
  });

  const element = el('div', { className: 'dia' }, [open, body]);

  const clear = (): void => {
    element.classList.remove('dia--live');
    readout.textContent = '';
    label.textContent = '';
    for (const value of values) value.textContent = '—';
  };

  const show = (monitor: BoardMonitor | undefined): void => {
    if (!monitor) {
      clear();
      return;
    }
    const last = monitor.lines.at(-1);
    // **Parsed with the game's own parser, not a second one.** A drawing that
    // read the line its own way could show numbers the game never saw, which is
    // the one thing a demonstration must not be able to do.
    const reading = last ? parseReading(last) : undefined;

    element.classList.add('dia--live');
    label.textContent = `${monitor.label} — ${monitor.count} سطرًا`;
    readout.textContent = last ?? '';
    if (reading) {
      values[0]!.textContent = String(reading.level);
      values[1]!.textContent = String(reading.zcr);
      values[2]!.textContent = String(reading.peak);
    }
  };

  return { element, show, clear };
}
