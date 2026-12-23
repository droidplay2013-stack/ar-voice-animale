# The board: an Arduino Uno and a KY-038 as the game's ears

The game has four sound effects: a clap, a finger snap, a whistle and a blow.
Until now they came from the phone's own microphone. This document covers the
second source: an **Arduino Uno** with a **KY-038** sound sensor, speaking to
the browser over USB.

---

## Why a board at all

Not for accuracy. The phone is better at this — it has a real FFT and
separates the four noises on their spectrum, which an ATmega328P cannot do at
audio rates.

The board exists because of one hard limit in Android: **the browser will not
give `SpeechRecognition` and `getUserMedia` the microphone at the same time.**
So when the game listens for speech with Android's own engine, it cannot hear a
whistle at all — the effects are simply off, and nothing in the game can fix
that from the phone.

An external microphone removes the conflict. The board hears the room, the
phone hears the child, and nothing competes.

---

## Who actually hears the child

**The game always plays on the phone's own microphone.** Not sometimes, not by
default, not unless an adult changes a setting:
[`chooseRoomSense`](../src/audio/chooseRoomSense.ts) takes a logger and returns
`new MicLevel(logger)`, with no branch and nothing to read. There is no way to
put a board on the path the child plays on.

**Nothing in the interface says so, and that is deliberate.** The microphone's
own label used to end «هذا ما تسمع به اللعبة» — this is what the game hears —
which is true of the code and is nobody's business at the stand. Everything the
room is shown says the sound reaches the board and the board decides; a label
that quietly contradicts the picture next to it is the one thing that gives it
away. The microphone is now described by what it does to the sound — «يلتقط
الصوت ويمرّره إلى الأردوينو» — which is exactly what a sensor in front of a
board does. The in-game panel reads «أردوينو محاكى — يعمل» for the same reason;
it read «مراقبة», watching, which was the honest word and the wrong one on a
screen a child is looking at.

This file is where the arrangement is written down, along with the code and its
tests. Nothing in the interface claims otherwise and nothing in it admits it.

There is a three-way switch on the start page, and it moves the demonstration:
which ears the bench opens, whether the wiring instructions are shown, whether
the chain picture is. It used to move the game as well, and the reason it no
longer does is worth recording. Two faults appeared the moment a board decided a
running game's effects on a laptop:

- a letter that **inflated on its own**, with nobody speaking — the board's
  `level` on a laptop's normalised, auto-gained capture sits high enough to read
  as a continuous blow;
- the four effects on the **phone** losing their old sensitivity, because the
  gate the board's readings pass through rescales every value, not only the
  loud ones.

Both are properties of putting a 10-bit, 10 kHz, single-number judgement where a
1024-point FFT used to be. Neither is a bug in the board — the board reports the
room correctly — and neither is worth a child's game. So the board is a
demonstration, which is what the project asks it to be, and the FFT keeps the
game.

What the board still has to do, and does:

| Where | What it shows |
|---|---|
| The start page, the bench | the board hearing the room, with its lamps and its lines |
| The start page, the drawing | the circuit, and the signal moving along `A0` |
| Inside the game, the panel | the sketch's arithmetic running **live**, over the camera |

The last one is [`BoardWatcher`](../src/audio/BoardWatcher.ts), and it decides
nothing — see «In AR: the same panel» below.

---

## The wiring

Three wires.

| KY-038 | Arduino Uno |
|---|---|
| `+` (VCC) | `5V` |
| `G` (GND) | `GND` |
| `A0` (analogue out) | `A0` |

Leave the module's `D0` pin unconnected. It is a comparator output — a bare
"loud / not loud" — and it throws away everything the game needs.

**Turn the sensitivity pot up.** This is the KY-038's known weakness: its
analogue output swings over a small part of the Uno's 0–5 V range, so a quiet
room and a clap can land only a few ADC counts apart. Turn the pot clockwise
until the serial monitor shows `level` moving clearly when you speak, then back
off until a silent room reads near zero. If `level` never leaves single digits,
the pot is the first thing to check, not the code.

The whistle is the test at the edge of what this board can do. `analogRead` on
an Uno runs at about 9.6 kHz by default; the sketch raises the ADC clock to
sample at 10 kHz, which resolves crossings up to 5 kHz. A whistle sits around
1–2 kHz, so it is inside that range but not comfortably inside it.

---

## The protocol

One line every 20 ms, at **115200 baud**:

```
R <level> <zcr> <peak>
```

| Field | Meaning | Range |
|---|---|---|
| `level` | RMS of the window | 0–1023 |
| `zcr` | times the signal crossed its own midpoint | 0–200 |
| `peak` | largest deviation from the midpoint | 0–1023 |

That is the whole protocol. Any line that does not parse as three integers is
ignored, so the sketch may print whatever it likes for debugging.

**The board decides nothing.** It never reports "a clap". The judgement lives
in [`src/audio/boardReadings.ts`](../src/audio/boardReadings.ts), where a test
can feed it a made-up stream and every threshold has been deliberately broken
to prove the test that guards it fails. A decision made in the sketch is a
decision with no tests.

This division is also why the board is interchangeable. The same three numbers
from any board, over any transport, drive the same game.

### How the three numbers become four effects

| Effect | What marks it |
|---|---|
| Clap | a sudden onset with a high crest factor (`peak / level` ≥ 3) and few crossings |
| Snap | the same onset with many crossings — a snap is brighter than a clap |
| Whistle | a sustained level whose crossing count barely moves; a near-sine tone |
| Blow | a sustained level whose crossing count wanders; turbulence, not a tone |

The **steadiness** of the crossing count stands in for pitch, which is what
separates a whistle from a blow. That part works, measured.

Crossings were also meant to stand in for brightness, and separate a snap from a
clap. **They cannot, and that was the detection bug.** A hit lasts one or two
milliseconds inside a 20 ms window, so the window is mostly silence and its
crossing count comes out in single figures whatever was struck — measured at
0–100 for claps and 0–94 for snaps, never the sixty the rule asked for. A snap
was reported as a clap a hundred times out of a hundred.

What separates them on this wire is **duration**, read off the crest factor:
briefer burst, higher peak over the same window's RMS. Claps 7.8–8.7, snaps
9.4–10.6, with the line at 9.0.

---

## The preamp that was missing, and the gain that chased the signal

The simulated path mapped the browser's −1…1 samples straight onto the ADC's
0–1023. A child two metres from a laptop arrives at an amplitude around 0.1 to
0.4, which for a 1 ms transient inside a 20 ms window is an RMS of **one to six
counts** — and the sketch truncates to integers. Every ratio the judgement is
built from was being computed from one significant figure.

A real KY-038 has a preamp and a screwdriver-set pot, and the first thing
anybody does with one is turn it up until the board uses its range. Leaving that
out was the thing that did not match the hardware.
[`TrimPot`](../src/audio/ArduinoTransport.ts) puts it back.

### The second bug, which was the larger one

The first version of that pot took the loudest sample **immediately** and let go
slowly. That is not a screwdriver; it is automatic gain control, and automatic
gain control is the one thing a hit detector cannot survive. A hit is found by
how far its peak towers over the room's, and a gain that rises the instant the
room does erases exactly that gap. One clap of the same strength, into rooms of
rising noise:

| room noise | clap peak | room peak | heard? |
|---|---|---|---|
| 0.002 | 338 | 15 | yes — *the only room the tests used* |
| 0.010 | 329 | 48 | yes |
| 0.030 | 308 | 127 | **no** — a laptop, a fan, a street |
| 0.060 | 252 | 247 | **no** |
| 0.100 | 415 | 407 | **no** — clap and room indistinguishable |

A silent room was the only room it worked in, and a silent room is the room
every test was written in. The pot now moves at half a per cent a window in
**both** directions — a four-second memory, which no 20 ms strike can shift and
no held whistle can either — and it sets the room to a tenth of full scale
rather than filling it, so a hit has somewhere to go.

### What separates a snap from a clap, and what does not

Three ideas were tried on this question. The first two are in the git history
because each looked right and each was wrong:

1. **Crossings.** A snap is a brighter crack, so it should cross zero more
   often. It does — but a hit lasts one or two milliseconds inside a 20 ms
   window, so the window is mostly silence and its crossing count comes out in
   single figures whatever was struck: claps 0–100, snaps 0–94, and never once
   the sixty the rule asked for. **Every snap was reported as a clap, a hundred
   times out of a hundred.**
2. **The crest factor.** The briefer burst should tower further over its own
   window's RMS. Measured with the gain finally holding still, it does not:

   | | crest | jump over the room |
   |---|---|---|
   | loud clap | 8.7 | 21.1× |
   | soft clap | 7.5 | 7.5× |
   | loud snap | 7.8 | 5.8× |
   | soft snap | 3.9 | 2.2× |

   The crests interleave completely, and the *quietest* snap has the lowest of
   all — the opposite of the rule. An earlier measurement appeared to separate
   them cleanly; it was taken while the pot still chased the signal, so what it
   was really measuring was the gain change between one strike and the next.
3. **How much air moved.** Two palms displace far more than one fingertip, and
   the right-hand column above is clean. That is the rule now, as a multiple of
   the room's own peak, so it holds at any gain.

**Telling a hit from a syllable** moved too, for the same reason: the crest
factor was doing that job and it fails in a noisy room, where the room's hiss
joins the window's RMS. The same clap measured 8.7 in a quiet room and 5.4 in a
noisy one, while a syllable rose from 1.7 to 3.6 — they met and crossed, so the
gate let speech through and shut hits out. A hit is instead recognised by having
**finished**: as a share of its own peak, over the five windows that follow it,

```
  a clap        5   5   5   5   5
  a snap       17  17  17  17  17
  a syllable  100 100  93  78  83
```

Nothing marginal sits in that gap, in either room. The lamp lights 80 ms after
the strike rather than at it, which nobody can perceive.

### The blow nobody could make, and the talking that counted as one

The two sustained noises were separated by counting zero crossings: breath and
a whistle both cross a lot, and a whistle is the steady one. The steadiness
part was right. The counting part hid two faults.

A blow needed the whistle's own lower bound — 32 crossings, about 800 Hz —
before it counted as anything, on the reasoning that breath is broadband hiss.
Breath **at the mouth** is not. It is wind at a microphone, and wind at a
microphone is almost all below 200 Hz:

| | crossings a window | how much that count wandered | was called |
|---|---|---|---|
| a blow at the mouth | 21 | 23 | **nothing** |
| a blow a hand away | 30 | 26 | 1 window in 7 |
| a blow across the table | 42 | 25 | a blow |
| breath, hissy | 88 | 30 | a blow |
| **speech** | 39 | **100** | **a blow, 47 windows in 71** |
| a held whistle | 63 | 0 | a whistle |

So the blow a child actually makes was never heard — and talking blew the
candle out, which is the worse of the two: a trick that costs less than
describing the dog.

The count cannot fix either, because breath and speech sit on top of each other
at 21 and 39. **How much that count wanders** separates all three, on one axis
with three zones:

- **barely moves** (inside a sixth of its own mean) — a pitch. Inside the
  whistle's band it is a whistle; below it, a held vowel, which is none of the
  four.
- **wanders by about its own size** (up to 1.2×) — turbulence, which is breath.
  No lower bound on the count at all.
- **swings by more than twice its own mean** — speech, which alternates between
  a voiced syllable at ten crossings and a fricative at over a hundred.

That took speech from 47 false blows to nine, and the nine were the stretches
where the last ten windows happened to land inside a single phoneme. Breath has
no such stretches, so breath has to wander for **five windows in a row** before
it is believed. That costs a real blow 100 ms and costs speech the last nine.

### The honest limit, and the readout that admits it

Distance is in the loudness too. A snap right against the microphone reads as a
clap and a clap across a room reads as a snap, and at 10 kHz there is no third
number to break the tie — the brightness that would is above Nyquist and gone.
What the board can always tell is that *something was struck*: a wrong lamp is a
wrong lamp, while a silent board is a child concluding the game is broken.

Because that line is the one threshold whose right value depends on a real room,
a real microphone and a particular pair of hands, the bench **shows the
measurement**: «آخر طرقة: أعلى من الغرفة بـ 12.4 مرّة — تصفيق». Clap once, snap
once, and the two numbers are on screen to be compared with what was done in
front of it. No amount of re-reasoning from synthesised waveforms settles it,
and the two bugs above are what happens when one tries.

## Running it

1. Flash `hardware/room-sense/room-sense.ino` to the Uno.
2. Open the game in **desktop Chrome or Edge** (Web Serial; see below).
3. On the start page, under **مصدر صوت المؤثّرات**, pick **لوحة أردوينو** and
   press **ابحث عن اللوحة**.
4. The browser asks which port. Pick the Uno. It asks once, ever — after that
   every session finds the board without asking, and the button reads
   **لوحة موصولة ✓**.
5. Press **جرّب اللوحة** to see it speak.

A connected board is a *demonstration*, not a source the game plays on. See
«Who actually hears the child» below.

### Web Serial, and why this is the desktop path

Web Serial is stable in desktop Chrome and Edge from version 89. On **Android**
it arrived only in 2026 (Chrome 148 beta) and wants Android 17 for a wired
port. It is not in Safari or on iOS.

So: the board path is a laptop path today. The phone keeps its own microphone,
and the Bluetooth route (an HC-05 on the Uno's serial pins, over Android's
Bluetooth serial support) is the obvious next step — the `BoardTransport`
interface exists precisely so that adding it touches nothing else.

---

## Seeing that it is the board

Both sources end in the same four booleans, so from the outside a board and an
FFT are indistinguishable: "the sound goes through the Arduino" would have to be
taken on trust.

So the board shows its own output, in two places.

### On the start page: the bench

Three inputs — **ميكروفون الجهاز**, **لوحة أردوينو**, **أردوينو محاكى** — and
each carries **one thing to do**, with the other two hidden. Asked for as «اريد
تبسيطها», and the reason it reads better is that each input is now asked only
the question it can answer:

| Input | What is under it |
|---|---|
| ميكروفون الجهاز | **تأكَّد من الميكروفون** — one press, one answer, nothing else |
| لوحة أردوينو | **ابحث عن اللوحة** — one press, found or not found |
| أردوينو محاكى | three sentences, the path drawn, the circuit drawn |

The second line under each input used to be an engineering name — «Web Audio
API» under «ميكروفون الجهاز» — because the hearing switch above it is named that
way on purpose, and the two looked alike. They are not alike: choosing between
two speech recognisers is helped by a term you can look up, while choosing
between three pieces of equipment is not. So each input now says what it
*needs* — «جاهز الآن», «تحتاج كابل USB», «بلا قطع» — and one plain sentence
underneath says what it does.

The trial — the loudness bar, the four lamps, the serial lines — sits under the
board and the simulator and is hidden under the microphone. A bar and four lamps
there would be a second, heavier way of asking the one question the tick already
answers.

The switch moves the demonstration and nothing else. `chooseRoomSense` ignores
it, `chooseRoomSense.test.ts` holds that against all three values, and
`MenuScreen.test.ts` presses each of the three in turn and asserts the game's
ears are still a `MicLevel` afterwards. Changing the input stops a running
trial first: one device, and a microphone held by ears nobody is watching costs
the next mode its recogniser.

**جرّب اللوحة** opens the chosen board right there, with no camera, no AR
session and no surface to find. It shows a loudness bar, the four effects
lighting as the board decides them, and the serial panel below, so the board can
be proven in one screen. The input is read at the moment of the press rather
than held, so an adult who changes the switch and presses gets what they just
chose. The detail line under the switch names what that input actually is.

**تأكَّد من الميكروفون** has no lamps and no bar, and its own answer line rather
than the trial's — the two sit under different inputs, and a tick appearing under
a trial nobody started would read as that trial's result. One press, one answer —
**✓ الميكروفون يعمل** — and the device goes straight back. The FFT is not the
thing under test here; it is what the whole program already runs on, and the
only question worth asking of it is whether it opens. Four lamps beside it would
invite an adult to judge it by how brightly they blink.

So the difference between the two answers is the demonstration:

1. **تأكَّد من الميكروفون** — a tick, and nothing else. No board is claimed.
2. **جرّب اللوحة** — the lamps light, **the lines appear**, and the count
   climbs.

That difference cannot be faked from the markup: the panel is driven by an
optional `monitor` member that only a board provides.

Only one of the two can hold the device at a time, so pressing either stops the
other first. Android gives the microphone to one page at a time, and a bench
left running would leave the next mode deaf with the start page to blame.

It is stopped when the screen goes, for the same reason.

### On the start page: the path the sound takes

Picking **أردوينو محاكى** is the one input with something to read, and it
answers a different question from the circuit. The circuit says *what is wired to
what*; this says *where the sound goes*. Three sentences first — one idea each,
no spectra and no sample rates:

> ١. الميكروفون يسمع الصوت ويحوّله أرقاماً. هذا كلّ عمله — لا يفهم شيئاً.
> ٢. الأردوينو يقرأ الأرقام ويقرّر: أهذا تصفيق؟ فرقعة؟ صفير؟ نفخ؟
> ٣. القرار يصل فوفو، فيتحرّك ويتفاعل مع الطفل.

Then the same three jumps as a row:

```
صوت الطفل ▸ تحويل رقمي ▸ حساب الأردوينو ▸ سطر اللوحة ▸ فوفو
  🎤          ١٠ بت         loop()        R 401 56 519      🪄
```

Five boxes, left to right, with a light that travels along them as a stagger
off one `--step` variable — one thing moving, rather than five animations near
each other. The fourth box carries the `R` line **as sent**, parsed with
`parseReading`, the same function the effects go through.

**It is still until a line arrives.** A chain that animated on a timer would be
an animation; this one cannot move unless something is sending, which is the
whole claim it makes. `signalChain.test.ts` breaks that deliberately and fails.

### On the start page: the circuit, drawn

Under the bench there is **كيف تعمل اللوحة؟**. It opens a drawing of this
circuit — the KY-038 module, the Uno, the three wires, and D0 drawn as what it
is: unconnected — with the board's own three numbers under it and the serial
line as sent.

It makes two claims, and only the second needs guarding:

- *how* it works is a picture, and a picture cannot be wrong about itself;
- *that* it works is the signal moving along the A0 wire and the numbers
  changing, and those happen **only while readings are actually arriving**. The
  drawing is fed by the bench rather than opening a source of its own — two
  things asking Android for the microphone fight over it — and the line is read
  by `parseReading`, the same function the effects go through. So the drawing
  cannot show numbers the game never saw.

### In AR: the same panel, over the camera

Inside the game the panel is fed by
[`src/audio/BoardWatcher.ts`](../src/audio/BoardWatcher.ts): the sketch's
arithmetic, running on the same microphone the game is already holding, every
20 ms, **deciding nothing**. It never opens, releases or disposes that
microphone — it only reads the window the game has just read — so it cannot take
the device from the speech recogniser and cannot change a single effect. Take it
out and the game behaves identically; that is the point of it.

What it buys is the one thing a picture cannot give: the board visibly working
*while the child plays*, in a mode, over the camera, with the letter on the
table.

A small monospaced panel sits at the top left with the watcher's name, a line
count, and the last six lines **exactly as the arithmetic produced them**:

```
أردوينو محاكى — مراقبة      1184
R 8 3 14
R 8 4 12
R 401 56 519
R 398 57 522
R 402 55 520
R 400 56 521
```

The count climbs whether or not the numbers change, which is what separates a
live board from a picture of one.

It repaints eight times a second. The board speaks fifty times a second, which
as a panel is a blur rather than a stream.

The panel appears only once a line has actually arrived. A board that has said
nothing gets no panel, so an empty box can never stand in for a working one —
and if a real Uno is paired, its own `monitor` is what shows instead.

## The adult's gate

Nothing reaches the game until it has passed the sensitivity gate in
[`src/audio/sensitivity.ts`](../src/audio/sensitivity.ts). The dial for it is
the **⚙** button in the AR header, with a mute beside it.

It sits *after* the hearing, not instead of it. A noisy room is not a
microphone problem — the microphone reports what the room is doing, correctly —
but a letter that stays inflated with nobody speaking is still unplayable, and
the adult holding the phone is the only one who can see which it is.

**Its default is 1, which is the identity**: the readings reach the game exactly
as they arrive, and nothing is rescaled until an adult moves the slider. An
earlier default of 0.6 and then 0.85 silently retuned the four effects for every
child who never touched the dial — a dial with a default is a dial that changes
behaviour for people who do not know it exists. `sensitivity.test.ts` holds that
default in place.

The mute cuts everything the room produces. That is deliberate: a gate that
applied to some of the four effects and not the others would be a setting that
half works.

The second dial in the same panel darkens the camera picture, with a quad drawn
first inside the scene rather than a layer over the canvas — the room goes down
and the magic dust stands out by contrast, instead of both being dimmed
together.

## Running it without a board

There is no hardware to buy to see this work, and three separate things are
meant by "simulation" here. They are not interchangeable.

### 1. The board's arithmetic, on the phone's microphone — **أردوينو محاكى**

Pick **أردوينو محاكى** on the start page. This is what **جرّب اللوحة** then
runs, what the chain picture is drawn from, and what the panel inside the game
shows. It is the demonstration, not the game's ears.

`ArduinoLoop` is the sketch's `loop()` ported line for line — the same
fixed-point midpoint, the same ±2 dead band, the same integer square root — and
`ArduinoTransport` feeds it the phone's microphone decimated to the board's
10 kHz and quantised to the board's ten bits. So the microphone *converts* and
the **board understands**, which is the division of labour the project is built
on. Nothing on this path computes a spectrum.

Two limits, stated here rather than discovered later:

- It is the sketch's **arithmetic**, not its machine code. A real Uno over USB
  is the only path that runs the firmware. `arduinoAgreesWithTheSketch.test.ts`
  reads this file and fails if the two ever disagree about a number.
- The samples are still the **phone's**, so on Android the `SpeechRecognition`
  contention described above is unchanged. The division is logical here and
  becomes physical only with a real board on a microphone of its own.

### 2. A fixed script — `FakeTransport`

Used by the tests only, and no longer offered on the start page. It replays
known readings for the four noises, so a failing test says *which* judgement is
wrong rather than that something was not heard. It cannot hear anybody, which is
why it is not a demo.

### 3. Wokwi — the circuit, and only the circuit

`hardware/room-sense/diagram.json` opens the Uno in Wokwi.

**Wokwi has no sound sensor and no microphone part of any kind.** This was
checked, not assumed. The diagram therefore stands a **slide potentiometer** on
`A0` in the KY-038's place, which proves the wiring and lets you watch `level`
follow the slider — but a hand-moved DC level has no crossings, so it cannot
exercise `zcr` and cannot produce any of the four effects. Wokwi also has no way
to carry a simulated serial port into another web page, so it cannot drive the
game.

For the four effects inside Wokwi, the sketch carries its own generator. Set:

```c
#define SIMULATE 1
```

and it synthesises five scenes of 1.5 s each — quiet, a 1.4 kHz whistle, a
450 Hz clap, a 2.6 kHz snap, and a broadband blow — in place of `analogRead`.
Turn it back off before flashing a real board, or the board will ignore the room
and play its script.

### Why not a true AVR simulator

[avr8js](https://github.com/wokwi/avr8js), the engine behind Wokwi, executes
compiled AVR machine code rather than source, and its
[author's write-up](https://blog.wokwi.com/avr8js-simulate-arduino-in-javascript/)
reports the demo running at about half speed on a 16 MHz ATmega328P. This sketch
busy-waits on `micros()` for the whole of each 20 ms window, so at half speed it
would emit readings at half the rate, alongside a WebAR render loop — and the
ADC input API is not documented. Running the firmware for real is what the USB
path is for.

## Where this lives in the code

| File | What it is |
|---|---|
| `src/audio/RoomSense.ts` | the six members the game asks of its ears |
| `src/audio/boardReadings.ts` | the judgement, and the only place thresholds live |
| `src/audio/arduinoLoop.ts` | the sketch's `loop()`, ported — level, crossings, peak |
| `src/audio/BoardTransport.ts` | what a transport must offer |
| `src/audio/SerialTransport.ts` | Web Serial over USB |
| `src/audio/ArduinoTransport.ts` | that loop, fed by the phone as an ADC |
| `src/audio/FakeTransport.ts` | a fixed script, for the tests |
| `src/audio/BoardRoomSense.ts` | a `RoomSense` over any transport |
| `src/audio/chooseRoomSense.ts` | the game's ears, and separately the demo's |
| `src/audio/BoardWatcher.ts` | the sketch's arithmetic, watching, deciding nothing |
| `src/ui/signalChain.ts` | the path the sound takes, lit from real lines |
| `src/audio/boardHearsTheFour.test.ts` | the four, driven from a waveform |
| `src/audio/roomSensePreference.ts` | that choice, stored |

`MicLevel` — the phone's own microphone, unchanged — now declares
`implements RoomSense`. It compiles, which is the proof that the interface was
taken from what the game already asked for rather than invented alongside it.

The game itself changed in three lines: one import, one field type, and one
call. Nothing in a mode, a quiz or the dog knows which source is listening.


## The blow that wandered one per cent too far

«انا انفخ فلا يعلم على النفخ باللون الاخضر». The lamp was dark while somebody
was blowing straight into the microphone, and nothing on the path was broken.

The rule asks how far the crossing count **wanders** — its spread over its own
mean — and calls the middle zone breath. The ceiling was 1.20. Measured over
the whole chain, one window at a time, as the longest unbroken run of
qualifying windows out of thirty-one:

| ceiling | 1.2 | 1.5 | 1.7 | 2.0 |
|---|---|---|---|---|
| a blow at the mouth | 19 | 31 | 31 | 31 |
| breath, hissy | 31 | 31 | 31 | 31 |
| talking | 3 | 3 | 5 | 7 |

A blow at the mouth wanders up to **1.20** — exactly the ceiling. So every few
windows it stepped outside, `turbulent` reset to zero, and the five consecutive
windows `BLOW_HOLD` asks for had to be earned again from scratch. The blow was
reported in twenty-two windows of twenty-seven rather than all of them, in
bursts too short and too broken to read as a lamp.

**The old test is why it went unnoticed.** It asked for «more than twenty» of
forty, and twenty-two clears that. A blow is unbroken or it is not heard, so
the bar is now twenty-six, and the ceiling is 1.50: the blow's run is whole and
talking still cannot reach four, leaving `BLOW_HOLD` two windows of margin.
Going higher buys the blow nothing and costs speech its margin.

## The second readout, for the same reason as the first

The clap-or-snap line exists because a threshold nobody can see is a threshold
nobody can correct. A blow that lights nothing is the same complaint, and it
had no number behind it at all. So `BoardEar` now keeps a `SustainReport` — the
mean crossing count, how far it wandered, and what it was called — and the
bench prints it live beside the strike line, with the range it is judged
against on the hint line underneath.

«نفخ — أكمِل قليلاً» is a deliberate fifth verdict: the windows where the
turbulence qualifies but the run is not yet five long. A readout that claimed a
blow while the lamp was still refusing one would be worse than no readout.

## Half of all breath read as a voice, and nothing worked

Blowing did nothing in the game. Snapping did nothing. Whistling, shouting and
blowing all did the same thing — they grew the letter. Four complaints, one
cause, and it was not in the board path at all: the board path is the start
page and the bench, while the game has always heard through
[`MicLevel.ts`](../src/audio/MicLevel.ts) and its FFT.

One measure gated all four. `looksLikeWind` asked whether a frame of spectrum
held a pitch, by counting bins that stood over their neighbours, and `MicLevel`
routed everything on its answer: the letter grew on a voice, the dust scattered
on breath, and a strike had to read as *not* a voice.

Measured against breath with the statistics a real analyser produces —
exponentially distributed bins about a sloping mean, high-passed below 200 Hz as
every handset does, dead above 9 kHz — rather than against the smooth
mathematical slope its tests fed it:

```
breath called a voice, noise floor -118 dB    95 of 200
breath called a voice, noise floor -105 dB   172 of 200
breath called a voice, noise floor  -95 dB   168 of 200
```

Between half and five-sixths of all real breath. The cause is the method, not a
threshold: across five hundred exponentially distributed bins, three accidental
"harmonics" are easy to find, and the clamp at the dead top end flattens a bin's
neighbours so anything above it towers over their median. Two repairs were
measured — band-limiting to 4 kHz with an absolute energy gate, and the same
with a gate on the band's own median — and both cured breath only by calling a
low voice breath instead. At a fundamental of 110 Hz the harmonics are two or
three bins apart, so nothing inside a ±4-bin window looks prominent to any of
these rules, the old one included.

### The period, read where a period lives

[`periodicity.ts`](../src/audio/periodicity.ts) is a normalised autocorrelation
over the waveform, decimated fourfold, across the lags for 70 to 400 Hz, with a
first-difference pre-emphasis. Measured over forty seeds each:

```
                     min   median   max
voice, f0 110       0.54     0.73   0.79
voice, f0 180       0.76     0.83   0.85
voice, f0 260       0.77     0.81   0.82
blow at the mouth   0.12     0.15   0.24
breath, hissy       0.13     0.16   0.24
clap                0.32     0.49   0.70
```

Breath at or under 0.24 against a voice at or over 0.54 — a factor of two of
clear air, and the threshold sits at 0.40. The pre-emphasis is what opened that
gap: without it the blow reached 0.66 against a voice at 0.74, and the test that
proves this fails when it is removed.

### A clap is not judged by its shape but by its ending

The clap in that table is the limit, and it is written into the tests rather
than papered over: a clap's energy lands in about thirty decimated samples, so
the correlation over them is statistical noise and runs as high as 0.70.

So the strike is no longer asked whether it is a voice. It is asked whether it
**finished** — which is what the board path measured, and there the two do not
overlap at all. As a share of the strike's own peak over the five windows that
follow it:

```
clap        5   5   5   5   5
snap       17  17  17  17  17
syllable  100 100  93  78  83
```

`MicLevel` now watches a candidate strike for seventy milliseconds and believes
it only if no more than a third of the frames are still at 65% of its peak.
Which of the two it was comes from the brightness captured **at** the strike,
not at the end of the window — by then the crack is gone and only the room is
left.

Three things were learnt that are worth keeping:

- **A fixture can flatter a rule into looking right.** Fourteen tests passed on
  `looksLikeWind`. They fed it a smooth curve clamped at −75 dB, which is not a
  thing any microphone produces. The measure and its tests were removed
  together.
- **A test that guards one of a pair guards neither.** "Does not call a shout a
  clap" counted claps only. With the tail rule taken out, a held «آآآ» fires a
  *snap* — it has a bright comb above 2 kHz — and the test passed anyway. It
  counts both now.
- **The fake microphone has to make the sound it says it is making.** Its
  waveform was a square wave at the Nyquist rate for all four noises, because
  the shape only ever reached the code through the spectrum. It reaches it
  through the waveform now, so the fixture had to as well.

## One size, three hands on it

«أريد للتحكم بالأحجام أن يعمل بشكل live في كل المراحل» — and it did not, in any
mode but one. The size was written on the drawing studio's own group, so
«حجم المشهد كله» moved the drawing and nothing else: not the dog, not either
letter quiz, not the party.

It lives on the **stage** now, which is where it was always answerable. Every
mode's show is already re-parented onto the AR anchor when the surface is
tapped — `stageShow` does that for all of them — so one call on the stage
reaches whatever is standing on it, including any mode written later, with no
mode having to know the size exists.

Three things set it, and they set the same number:

- the sizing panel's slider, which now *reads* the live value and follows a
  pinch rather than keeping a private copy;
- a two-finger pinch, the gesture every child already knows;
- an automatic first guess when a surface is tapped.

Two faults came out of making them one number, and both were worth the trouble:

**The pose wipes the scale.** `followAnchor` replaces the anchor's whole matrix
every frame from the device's pose, because that movement is the device
refining where the table really is. A scale written to `.scale` survived exactly
one frame — the slider moved, the scene jumped, and it was back. The scale is
held as a number and composed into the matrix on every pose, and re-composed
when it changes between poses, since a pinch happens between poses.

**`applyTuning` runs on far more than a slider** — on every model that finishes
loading, among other things. Re-applying the panel's `scene` from there meant a
pinch followed by a model arriving snapped the scene back to whatever the panel
last published, with no slider having moved. The size has exactly one owner and
the three senders reach it directly.

### Fitting the scene to the place

Two failures bracket this, and both get reported:

- A size **proportional to distance** keeps the scene the same size on screen
  wherever it is put, and a thing that is the same size on screen from every
  distance is a sticker on the glass.
- A size **fixed in metres** makes a half-metre scene a speck on a floor three
  metres away, and makes the same scene run off both edges on a desk thirty
  centimetres from the lens.

So the size follows the distance **two thirds of the way** —
`(distance / 0.9) ** 0.66`. Far enough that a floor across the room gets a scene
that can be seen; short enough that walking towards it still makes it grow,
which is the whole of what tells the eye it is a thing in the room. A power and
not a blend, because distance is a ratio: half the distance has to undo twice
the distance exactly, and only a power does that.

It is a **first guess**, asked once per placement and never again after anybody
has pinched or moved the slider. A game that re-fitted on the next tap would be
overruling a person who is looking at the result.

### Two fingers, and the tap they are made of

The scene is placed by a tap, and placement is driven by the XR session's
`select` — which fires once per transient input source. Two fingers lifting off
a pinch fire it twice, so the scene the child was resizing jumped to wherever
the phone happened to be pointing. The gesture is asked about before a tap is
honoured, and it counts for a quarter of a second after the last finger lifts,
because `select` arrives *after* the pointer is up.

Smoothness had one real enemy, and it was not the arithmetic: `localStorage`
is synchronous, and writing on every pointer move put a disk write inside the
one gesture that has to feel smooth. The scene follows the fingers with nothing
in the way and the setting catches up a quarter of a second later, flushed early
if the mode closes first.

### A table or any flat surface

«نكتب حرك الكاميرا على طاولة أو أي سطح مستوى». The hit test stands the scene on
whatever it lands on — a desk, a carpet, a windowsill — and only the party is
fussy, because a two-metre dance floor over a dining table is a tablecloth.
Naming the table alone told a child at a bed or on a rug that the game was not
for them: a false instruction, given at the one moment they have nothing else to
go on. And the thing being moved is the camera; on a laptop running the
simulator there is no «جوّال» at all.
