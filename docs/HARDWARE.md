# The board: an Arduino Uno and a KY-038 as the game's ears

Written for whoever wires the board and runs the game from it — not for the
child, and not for someone reading the rest of `docs/`.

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

Zero crossings stand in for the FFT's brightness. The **steadiness** of those
crossings stands in for pitch, which is what separates a whistle from a blow.

---

## Running it

1. Flash `hardware/room-sense/room-sense.ino` to the Uno.
2. Open the game in **desktop Chrome or Edge** (Web Serial; see below).
3. On the start page, open **حالة الجهاز** and pick **لوحة أردوينو**.
4. The browser asks which port. Pick the Uno. It asks once, ever — after that
   every session finds the board without asking.

### Web Serial, and why this is the desktop path

Web Serial is stable in desktop Chrome and Edge from version 89. On **Android**
it arrived only in 2026 (Chrome 148 beta) and wants Android 17 for a wired
port. It is not in Safari or on iOS.

So: the board path is a laptop path today. The phone keeps its own microphone,
and the Bluetooth route (an HC-05 on the Uno's serial pins, over Android's
Bluetooth serial support) is the obvious next step — the `BoardTransport`
interface exists precisely so that adding it touches nothing else.

---

## The simulation

There is no hardware in the simulated path at all, and two separate ways to run
without a board.

### 1. In the game: **لوحة محاكاة**

Pick it on the start page. `FakeTransport` emits the readings a real board
would, on the same 20 ms clock: quiet, then a clap, then a snap, then a held
whistle, then a wandering blow. The whole chain runs — parser, judgement,
effects, the dog — with nothing plugged in. This is the honest way to
demonstrate the feature.

### 2. In Wokwi: the circuit

`hardware/room-sense/diagram.json` opens the Uno in Wokwi.

**Wokwi has no sound sensor and no microphone part of any kind.** This was
checked, not assumed. The diagram therefore stands a **slide potentiometer** on
`A0` in the KY-038's place, which proves the wiring and lets you watch `level`
follow the slider — but a hand-moved DC level has no crossings, so it cannot
exercise `zcr` and cannot produce any of the four effects.

For that, the sketch carries its own generator. Set:

```c
#define SIMULATE 1
```

and it synthesises five scenes of 1.5 s each — quiet, a 1.4 kHz whistle, a
450 Hz clap, a 2.6 kHz snap, and a broadband blow — in place of `analogRead`.
With that flag on, Wokwi drives the real game through real effects with no
sensor part in the circuit at all.

Turn it back off before flashing a real board, or the board will ignore the
room and play its script.

---

## Where this lives in the code

| File | What it is |
|---|---|
| `src/audio/RoomSense.ts` | the six members the game asks of its ears |
| `src/audio/boardReadings.ts` | the judgement, and the only place thresholds live |
| `src/audio/BoardTransport.ts` | what a transport must offer |
| `src/audio/SerialTransport.ts` | Web Serial over USB |
| `src/audio/FakeTransport.ts` | the board in software |
| `src/audio/BoardRoomSense.ts` | a `RoomSense` over any transport |
| `src/audio/chooseRoomSense.ts` | reads the adult's choice and builds one |
| `src/audio/roomSensePreference.ts` | that choice, stored |

`MicLevel` — the phone's own microphone, unchanged — now declares
`implements RoomSense`. It compiles, which is the proof that the interface was
taken from what the game already asked for rather than invented alongside it.

The game itself changed in three lines: one import, one field type, and one
call. Nothing in a mode, a quiz or the dog knows which source is listening.
