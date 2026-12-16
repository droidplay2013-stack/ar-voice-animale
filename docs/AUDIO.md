# Audio & music mode

Two unrelated concerns, deliberately kept apart:

1. **Game audio** — barks, praise, UI feedback (`AudioManager`). ✅ implemented
2. **Music analysis** — making the animal dance to music (`MusicAnalyzer`,
   `BeatDetector`). Planned, phases 12–13.

One *plays* audio, the other only *listens*. Neither lives inside an animal class.

## Game audio (`src/audio/AudioManager.ts`)

Web Audio, one `AudioContext`, a master gain node, and a cache of decoded
buffers. `play()` is fire-and-forget and returns `false` rather than throwing.

### The two browser realities it hides

**Autoplay policy.** An `AudioContext` starts suspended; only a user gesture may
resume it. `unlock()` is therefore called from `Game.start()`, which runs inside
the click handler that opened the session. Any sound played before that is
dropped silently instead of failing.

**Audio that isn't there.** No Web Audio support, a 404, or an undecodable file
all end in silence plus a log line. A failed path is remembered so it is not
requested again on every bark.

### Barking: the mouth follows the sound

The dog model has **no bark animation**, so a bark is composed at runtime — and
the mouth is driven by the *actual waveform* of the sound that is playing:

```
bark()  -> AudioManager.play(random of bark-1..3, analyse: true)
                    │
Game.update()  ─────┤ playback.level   (RMS of the live signal)
                    ▼
             JawGesture.drive(level)  -> jaw bone rotation
```

**Why not a fixed curve?** That was the first attempt and it never looked right.
A recorded bark has a very sharp attack and an uneven tail; any hand-tuned
envelope is an approximation of it, so the mouth was always slightly ahead of or
behind the sound. Measuring the signal removes the problem by construction —
there is nothing left to tune, and it works for any sound file dropped in later.

Shaping rules, all in `config/animals.ts`:

```ts
jaw: {
  bone: 'jaw_jnt.41_39',   // rig-specific
  axis: 'x',
  angleDegrees: 12,        // opening at full loudness
  limitDegrees: 15,        // hard cap — see below
  sensitivity: 4,          // RMS -> opening multiplier
  release: 0.25,           // how fast it eases shut
  durationSeconds: 0.18,   // only used by the silent fallback
},
barkPattern: { count: 2, gapSeconds: 0.26 },
```

### Never rotate a bone further than its animator did

Pushing the jaw to 22° produced a dark patch around the hinge: a rig is only
skinned for the range it was animated in, and beyond that the mesh tears open
and the unlit inside of the head shows through.

The right value is not a guess — it is in the model. Reading the jaw's own
rotation track across its 885 keyframes gives the artist's real range:

| Axis | Range in the source animation |
| --- | --- |
| **x** | −7.5° … +15.1° (**22.6° total — the hinge axis**) |
| y | −4.2° … +4.0° |
| z | −8.3° … +5.5° |

and the largest deviation from the rest pose is **11.9°**. Hence
`angleDegrees: 12` with a hard `limitDegrees: 15`. The cap limits what the
gesture *adds*; it never pulls the bone below the pose the clip set, because the
clip is allowed to exceed it.

The same measurement identifies the correct axis: the one with the widest range
is the hinge.

### "Woof woof"

A single bark reads as a sound effect; a real dog barks in bursts. `barkPattern`
fires two barks 0.26 s apart, the second slightly quieter, both pitch-scattered,
with ±40 ms of jitter on the gap.

The burst is scheduled on the **audio clock** (`source.start(currentTime + delay)`),
not with `setTimeout`, so the rhythm is sample-accurate and unaffected by frame
rate. The jaw needs no extra logic for this: it follows loudness, so it opens
twice on its own.

Opening is **instant** and closing is **smoothed**: a mouth snaps open and eases
shut, and an instant attack is what makes the sync read as tight.

**Fallback.** If audio is blocked, muted or unsupported, `JawGesture.trigger()`
runs a timed envelope instead (fast open, slower close) so a silent dog still
visibly barks.

**Bone names are not what the file says.** `GLTFLoader` strips the characters
reserved by the animation binding syntax — `[ ] . : /` — from every node name, so
`jaw_jnt.41_39` in the glTF becomes `jaw_jnt41_39` in the scene graph and a
literal `getObjectByName()` finds nothing. `findBone()`
(`src/animals/BoneLookup.ts`) therefore tries the exact name, then the sanitised
name, then the stem as a prefix; config can quote the name as the modelling tool
shows it. When it still fails, the warning lists the matching bones in the rig.

**Ordering.** `JawGesture` **must run after the animation mixer** in
`Game.update()`: the mixer rewrites every bone from the clip each frame, so the
gesture layers on top of the result — which also means the rotation cannot
accumulate.

### Variation

`sounds` accepts one path or several. With several, one is chosen at random per
play and the pitch is scattered ±8 %, which is what stops a repeated bark from
sounding like a button click.

### Not yet spatial

Playback is currently non-positional. In AR the bark should come from where the
dog actually is — that means a `PannerNode` (or three's `PositionalAudio`) fed by
the animal's world position, and it is what makes the hide-and-seek mode
possible. The interface does not change when that lands.

## One microphone, two users

Android will not let `SpeechRecognition` and `getUserMedia` hold the microphone
at the same time. It does not say so: the second caller gets a stream that
reads silence, which looks like a bug anywhere but here. So the quiz's two
listeners take turns, and the turn is the quiz phase — recognition while a
question stands, the shout and clap effects once it is answered.

**Both directions of the handover wait, and that is the whole of it.** The
phase fans out in a fixed order (`VoiceAnswering.setPhase` first, then the
`guide:phase` event), so whichever way the device is moving, one side is told
to take it in the same tick the other is told to let go — and `track.stop()`
and `abort()` both return long before Android has finished. The wait makes the
order stop mattering:

| Taking the device | Waits | Where |
| --- | --- | --- |
| The effects, from recognition | 250 ms | `MicLevel.open()` |
| Recognition, from the effects | 250 ms (`HANDOVER_MS`) | `WebSpeechRecognizer.start()` |

A restart *within* a listening run does not wait that long — it takes the
device from nobody — so it costs `RESTART_DELAY_MS` (120 ms) instead. A child
who speaks inside that gap is not heard and has no way of knowing there is a
gap, which is why it stays short.

Releasing is not just stopping tracks. `MicLevel.release()` disconnects the
capture node from the analyser before it stops them; left connected to a
running `AudioContext`, the input route can stay open and the next caller gets
the silent stream again.

### The tone cannot be turned off, so it is rationed

Android plays its listening tone on every recognition session and the page has
no say in it: it belongs to the system's speech service, not to Chrome, and
there is no Web Speech option for it. Desktop Chrome plays none, which is why
the laptop is quiet and the phone is not — the same code, a different platform.

So the only lever is **how many sessions there are**, and the rule the code
follows is that *a tone never arrives in silence*. The ears open when the guide
finishes a line, when a new question is asked, or when the child taps the chip —
each a moment the child just caused or just heard, where a tone reads as "your
turn" rather than as noise. A session that hears nothing is retried
`EMPTY_ROUNDS_BEFORE_GIVING_UP` times (3, about ten seconds) and then the ears
sleep, leaving the chip asking for a tap.

That number was twenty. Twenty is a minute and a half of chiming into a room
where nobody is speaking, and it was the reported fault. The cost of three is
that a child who thinks for longer than ten seconds has to tap; the cost of
twenty was that everyone else listened to it.

### Nothing chimes over the guide's own voice

`setQuiet(true)` is called the moment the guide starts a line, and it does
three things, because a tone can arrive over a line from three directions:

1. **A restart already armed is disarmed.** This is the ordinary order of
   events, not an edge case — a silence ends the session, a restart is armed,
   and *then* the guide speaks, usually because of that very silence. Leaving
   the timer to fire lands the tone squarely on the line.
2. **The session still running is ended.** Left alone it would end by itself on
   `no-speech` somewhere mid-sentence, and Android answers that with the error
   tone. Nothing is lost by ending it early: what the microphone picks up while
   the phone is talking is the phone, and every caller discards it anyway.
3. **`begin()` checks the flag too**, because the call sites are a quarter
   second of waiting away from it — ample time for a line to have started
   since. Redundant with the other two by design: a tone over the guide is bad
   enough to be worth guarding twice.

Each is deferred, never dropped: `setQuiet(false)` takes the session the moment
the line ends, so the one tone it costs lands *after* the guide's voice, where
it reads as "your turn".

`aborted` does not count against the silence budget. It is this class's own
doing — `stop()`, and the guide taking the floor — and counting it would spend
the budget on the guide's three-line introduction and leave the dog deaf before
the child had been asked anything.

### Reading the symptom

Every recognition session that ends without hearing anything plays Android's
error tone, and `no-speech` on a quiet room is the ordinary end of a round — so
a device the engine never really got sounds like a chime on every attempt and
nothing understood. That is indistinguishable from the engine mishearing until
you count: the dev panel shows `جولات فارغة`, fed by `voice:round`. Climbing
while a child speaks means the audio never arrived; flat means the words did,
and the matcher is the thing to look at.

## Music pipeline

```
<audio> / mic
    │
    ▼
AnalyserNode (Web Audio)
    │
    ├── volume, bass energy ──► `audio:level` event
    └── onset detection      ──► `audio:beat` event
                                     │
                                     ▼
                            MusicReactionController
                                     │
                                     ▼
                          Game.performCommand / animator
```

**Rule: no audio code inside `Dog.ts`.** The analyser knows nothing about
animals; the animal knows nothing about FFTs. A `MusicReactionController` listens
to `audio:*` and turns beats into commands (beat → `JUMP` or `DANCE`, bass →
movement intensity). Music mode can be deleted entirely and the game still runs.

## Analysis approach

- `AnalyserNode` with `fftSize` from `gameConfig.audio.fftSize` (1024 — enough
  resolution, cheap on a mid-range phone).
- Bass = mean magnitude of the lowest bins (~20–150 Hz).
- Beat = energy rising sharply above a rolling average, with a refractory period
  of `gameConfig.audio.beatMinIntervalMs` so one kick drum is not counted twice.
- Analysis runs on the existing `Ticker`, not on its own timer.

## Performance

The analyser reads into a preallocated `Uint8Array` — no per-frame allocation.
If the frame budget is exceeded, analysis drops to every other frame before any
visual quality is sacrificed.
