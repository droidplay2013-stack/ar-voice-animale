# The music party

> Status: **built**. Reached from the menu as **حفلة الموسيقى 🎵**.

A floor of light on a real surface, the genie dancing on it, and the magic dust
turned into musical notes. Everything visible is a function of one `MusicPulse`
per frame and nothing else — there is no animation timeline and no routine to
start or stop. Stop the track and the whole scene settles by itself.

## The pieces

| Piece | What it does |
| --- | --- |
| `audio/MusicAnalyser.ts` | plays a track and reports `{bass, mid, high, energy, beat, …}` each frame |
| `fx/sonic/SonicFloorEffect.js` | the dance floor, ported whole from an earlier project |
| `fx/SonicFloor.ts` | the adapter that gives it a `Disposable`, an `object3D` and a frame delta |
| `party/PartySession.ts` | the floor, the genie and the notes, arranged and driven |
| `ui/screens/PartyScreen.ts` | three tracks, the microphone, and a stop button |

## The ported effect

`SonicFloorEffect.js` and its `BaseEffect.js` are **kept as JavaScript**, with a
hand-written `.d.ts` beside them. Nine hundred lines of tuned GLSL and exposure
maths came over intact; retyping it would have risked every one of those tunings
for no gain, and the shaders are strings either way. The `.d.ts` declares only
what `SonicFloor` actually calls, so the rest of the project keeps its
strictness right up to the seam.

Its governing rule is worth repeating because it is easy to undo by accident:
**the floor is perfectly flat and never changes height.** Real light falling on
a real floor has no thickness. Any vertical movement in the pool and the eye
reads a painted rubber sheet lying on the carpet instead of light landing on it.
All the depth comes from what stands *above* — the columns and the sparks — and
that depth the eye believes, because walking around changes the view of it.

The arena's size does not pulse with the music either. Its edge is as fixed in
the room as a lamp bolted to the ceiling.

Two things the port needed:

- **A `dispose`.** The effect was written for a page that only ever tore down by
  navigating away, so it had none. A mode the child leaves and re-enters would
  have leaked a floor's worth of geometry every time.
- **A scale.** It was built for a room-sized pool standing on the ground. Placed
  on a table at that size it swallows the entire camera frame and stops being a
  *place* at all; at 0.15 the arena is about 70 cm across and reads as a floor a
  small creature dances on.

## Reading the music

The analysis is carried over from the same project rather than reinvented,
because three parts of it are tuned rather than obvious, and each fixes a
specific way a naive analyser looks wrong:

- **Auto-gain.** A loud track pins every bar at full and the visuals stop moving.
  The normaliser tracks the running peak and pulls the gain down as it nears
  saturation, so the spectrum keeps filling and emptying.
- **Asymmetric smoothing.** Attack fast, decay slow — which is how hearing works.
  Symmetric smoothing makes everything mushy; none makes everything jitter.
- **Onset detection**, not a threshold. A beat is energy above its *own* moving
  average with the bass rising, so it survives a quiet passage and a loud one
  without being retuned per track.

## The microphone as the music

«🎤 الميكروفون» sits beside the tracks: sing, clap, or play a song on something
else in the room, and the floor and the genie follow that instead.

- **It is heard and never played back.** The microphone goes to its own analyser
  and stops there; through the speaker it would howl.
- **The room is taken out first.** Hiss alone fills a third of the scale, so
  each band learns its own quiet and only what stands well over it counts.
- **He does not dance to himself.** While he speaks, and for half a second
  after, the reading is held still.
- **A breath is not the end of a song.** The dance outlasts four seconds of
  silence, and each of his two lines is said once, so he never talks over a child.
- **It is let go of** by choosing a track, by «إيقاف» and by leaving the mode.

## On the floor, not the furniture

The party takes only floor hits. A hit is the floor when it is under 35 cm in a
`local-floor` space, whose origin sits on the ground — a carpet reads near zero
and a table around 0.75 m, with room in between for a thick rug or a low step.
A tap on the table gets a gentle notice instead of a dance floor.

The studio is the opposite and takes any surface, because a genie 7 cm tall
belongs on a child's desk. A two-metre dance floor draped over a dining table is
not a dance floor, it is a tablecloth, and the child cannot stand in it.

The rule is **skipped** without a floor-relative origin. With only `local`, the
origin is wherever the phone started — usually chest height — so every height
would read as furniture and nothing would ever be placed.

### A note on the simulator

The simulated room seats you at a desk, and that desk stands between you and any
floor spot in front of it. A party placed on the simulated floor is therefore
mostly **hidden behind the desk** — which is correct, not a fault: you cannot
see the carpet through a table in a real room either. Judge the party's looks on
a device, or place it on the simulated desk by temporarily relaxing the rule.

## The genie dances

Two motions, because a character that only bobs on the beat is a metronome:

- a **bounce**, an impulse on each beat that decays, so it lands with the drum
- a **sway**, continuous and scaled by how much music is playing, so it keeps
  moving between beats and goes still when the track does

The bounce is *taken*, not added: a dense track fires beats faster than one
decays, and adding them would wind the genie up until it left the floor. The
same rule as the drawn stone's hop, for the same reason.

## The genie asks, then invites

The party has two moods and moves between them by itself:

| Mood | The genie | The marks |
| --- | --- | --- |
| **waiting** | asks for music: «شغّل الموسيقى وسأرقص لك!» | a question mark every few seconds |
| **dancing** | asks the child to join: «هيا نرقص معاً!» | musical symbols, on the beat |

Nothing starts or stops these. The mood is a function of whether there is music,
so pausing a track needs no ending: the genie notices the silence on its next
frame and asks again, in its own words and its own recorded voice.

The announcement is guarded on **having said it**, not on the mood alone. The
party opens in the mood it starts in, and a plain equality check swallowed
exactly the invitation the child needs to hear — that bug shipped for one build
and a test now holds the line.

The HUD writes to the caption only when the *child* acts, so whatever is on
screen always belongs to whichever of the two spoke last.

## Ten notes, from the dust

`NoteSwarm` keeps ten musical notes drifting round the arena at different radii,
heights and speeds — some turning the other way, because all turning together
reads as a carousel. They fade in when the music starts and out when it stops.

They replace what the dust used to do here. Dust can *become* one shape at a
time and does it beautifully — it is how the studio draws a letter — but a party
wants many notes at once, each legible as a note. A cloud of points scattered
into ten shapes is a haze; ten whole symbols is a swarm.

**Twinkling is what sells them.** A note at constant brightness reads as a
sticker; one that pulses reads as light. Each has its own phase so they never
blink together, and the beat lifts all of them at once over the top of that.

Nothing is spawned or destroyed: the same ten exist for the life of the party,
so a fast track never costs an allocation.

## The sunglasses

One drawn texture on one quad. The first version was two dark circles and a bar
— three meshes, and it read as three meshes: flat discs stuck on a face.

Glasses are mostly **highlights**, and highlights are curves and gradients: a
canvas draws those and primitive geometry cannot. `fx/sunglasses.ts` paints two
rounded lenses with a warm-to-cool tint, a diagonal streak clipped inside each
one, and a bright rim. The streak is the single stroke that turns a dark shape
into something the eye reads as glass. It also costs less than the three meshes
it replaced.

## The marks around the genie

Not particles and not a formed shape: whole **symbols** that appear beside the
genie, drift out and up, tumble and fade — the marks anime puts around a
character's head. A face alone cannot carry a feeling at small size; the symbol
says what the feeling is, from across the room, in one frame.

`MoodBurst` rasterises each symbol once with the same rasteriser the dust
samples its letters from, and reuses a fixed pool of twelve quads. Spawning
takes the oldest rather than allocating, so a fast track cannot grow the scene.

Two rules with two reasons:

- **A beat is a decaying level, not an event**, so it is read as an edge. Without
  the latch one drum hit spans several frames above the line, is counted several
  times, and the marks become a continuous spray.
- **Room noise reads as a stream of tiny beats.** Without the energy floor the
  genie would flip between asking and dancing in a quiet room.

## The tracks are loops, not songs

45 seconds each, mono, AAC at 64 kbps — about 360 kB apiece, against the 4-5 MB
the full songs weighed. Music was otherwise **the largest thing this game
shipped**, heavier than the dog model and the entire recorded voice together, on
a phone that has to download it before anything happens.

A child dancing does not notice a loop and does notice a wait.

Three things happen in the one ffmpeg pass, and each is there for a reason:

- **Trimmed from 25 s in**, past the intro, where the beat is already going. A
  loop that starts on a fade-in spends its first seconds with nothing for the
  floor to react to.
- **Loudness-matched** to −16 LUFS. The analyser's auto-gain keeps the *visuals*
  steady from track to track, but it cannot touch what comes out of the speaker;
  without this the second button is startlingly louder than the first.
- **A 150 ms fade at each end.** Long enough to kill the click where the loop
  wraps, short enough that no one hears a gap.

The full-length originals stay in `assets-source/music-source/` — untracked, and
kept only so the loops can be recut from a different section without going
looking for the files again.

To recut:

```bash
ffmpeg -ss 25 -t 45 -i assets-source/music-source/music1.mp3   -af "loudnorm=I=-16:TP=-1.5:LRA=11,afade=t=in:st=0:d=0.15,afade=t=out:st=44.85:d=0.15"   -ac 1 -ar 44100 -c:a aac -b:a 64k -movflags +faststart public/music/music1.m4a
```

## Adding a track

Drop an audio file in `public/music/` and add a row to `TRACKS` in
`ui/screens/PartyScreen.ts`. The HUD owns the playlist; the game only ever
receives a URL, so nothing else has to change.

Starting a track happens **inside the tap**. An `AudioContext` created outside a
user gesture starts suspended and stays that way, and the party would be a
silent floor with a motionless genie on it.
