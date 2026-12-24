# Assets

## Pipeline

```
assets-source/          raw downloads, never modified, NOT shipped
      │  node tools/optimize-model.mjs
      ▼
public/assets/          textures resized + WebP, glTF rewritten — this ships
```

Keeping the untouched download means the optimisation step is repeatable and a
better export can be produced later without re-downloading anything.

## Rules

1. **Everything is bundled.** No model or sound is downloaded at runtime. Assets
   live in `public/assets/` and ship with the build.
2. **Paths live only in `src/config/animals.ts`.** No path literals anywhere else.
3. **Nothing is committed without a licence entry in the table below**: source,
   author, licence, URL, and the required attribution text.
4. Prefer CC0 / CC-BY / Poly Haven / Quaternius / Kenney style assets. Never
   commit a model of unclear provenance, and never scrape a copyrighted model.

## Current inventory

| File | Status | Model | Author | Licence | URL |
| --- | --- | --- | --- | --- | --- |
| `public/assets/animals/dog/dog.gltf` | **in use** | Animated Dog Sits Rolls Over Shake Paw | LasquetiSpice | **CC-BY 4.0 — attribution required** | https://sketchfab.com/3d-models/animated-dog-sits-rolls-over-shake-paw-d9020159339145e6b9ecd5f3d830830f |
| `assets-source/animated_dog_sits_rolls_over_shake_paw/` | raw source | same | LasquetiSpice | CC-BY 4.0 | same |
| `assets-source/dog_from_lamps/` | spare | Dog from Lamps | Flightyfelon | CC-BY 4.0 | https://sketchfab.com/3d-models/dog-from-lamps-a43ed994cafc43ebae92dad0440c246b |
| `public/assets/animals/dog/audio/bark-1..3.sound` | **in use** | Barking of a dog (three barks cut from one take) | Wikimedia Commons contributor | **CC BY-SA 3.0 — attribution + share-alike** | https://commons.wikimedia.org/wiki/File:Barking_of_a_dog.ogg |
| `assets-source/audio/barking-of-a-dog.ogg` | raw source | same | same | CC BY-SA 3.0 | same |
| `assets-source/alternatives/shiba-quaternius.glb` | spare | Shiba Inu (Animated Animal Pack) | Quaternius | CC0 1.0 | https://poly.pizza/m/y4wdQpg767 |
| `assets-source/alternatives/husky-quaternius.glb` | spare | Husky (Animated Animal Pack) | Quaternius | CC0 1.0 | https://poly.pizza/m/wcWiuEqwzq |

These credits are **shown in the game**, at the foot of the main menu, built
from the `attribution` field of each shipped animal plus the sound credit —
`src/config/credits.ts`, guarded by `credits.test.ts`. A line in this file is a
credit in the repository; CC-BY asks for one in the work.

Required credits:

> 3D model: "Animated Dog Sits Rolls Over Shake Paw" by LasquetiSpice,
> licensed under CC-BY-4.0.
>
> Sound: "Barking of a dog" from Wikimedia Commons, licensed under CC BY-SA 3.0.

Note the sound is **share-alike**: fine for an academic project, but if the game
is ever published the bark files must carry the same licence (or be replaced
with a CC0 recording).

### Bark sounds — how they were made

One 2.6 s Commons recording contains three separate barks from the same dog.
The RMS envelope was plotted to find them, then each was cut, high-passed at
110 Hz, peak-limited to −1 dB, faded in/out to avoid clicks, and encoded to mono
96 kbps MP3:

| File | Length | Size |
| --- | --- | --- |
| `bark-1.sound` | 0.30 s | 4.4 KB |
| `bark-2.sound` | 0.30 s | 4.4 KB |
| `bark-3.sound` | 0.32 s | 4.7 KB |

They are ordinary MP3s under another name, as `dog.geometry` is an ordinary glTF
buffer. Internet Download Manager takes `.mp3` and `.bin` away from any page that
fetches them and answers it with an empty «204», so on a PC that has it the dog
never appeared and never barked. `src/config/downloadManagers.test.ts` keeps the
names off its list.

Three variations from **one** recording is deliberate: mixing different
recordings would make the dog sound like several different dogs. The game picks
one at random per bark and scatters the pitch ±8 %.

The two Quaternius models are kept as fallbacks: they are stylised rather than
realistic, but they ship a complete `Walk`/`Gallop`/`Jump` set, which neither
Sketchfab model has.

### Comparison of the two candidates

| | **LasquetiSpice (in use)** | Dog from Lamps (spare) |
| --- | --- | --- |
| Triangles | 33 384 | 6 009 |
| Bones | 122 | 45 |
| Materials / draw calls | **1** | 2 |
| Timeline | 35.73 s, continuous | 11.17 s, hard cuts |
| Actions | idle, stand, **sit**, **roll over**, **shake paw** | idle, sit, one gesture |
| Walk / run | none | none |
| Shipped size | 3.7 MB | 1.4 MB |

The heavier model was chosen for its action coverage: roll-over and shake-paw
turn into real commands a child can give, and its sit is a full transition
rather than a pose jump. One material means one draw call, which offsets part of
the extra geometry cost.

### Optimisation result (`tools/optimize-model.mjs`)

| Texture | Before | After |
| --- | --- | --- |
| `material0_baseColor` | 2048² PNG, 5 879 KB | 1024² WebP, **174 KB** |
| `material0_normal` | 2048² PNG, 6 419 KB | 1024² WebP, **314 KB** |
| `material0_metallicRoughness` | 2048² PNG, 3 144 KB | 512² WebP, **24 KB** |
| **Total incl. geometry** | **18 663 KB** | **3 732 KB** |

Textures are now only 512 KB; the remaining 3.3 MB is `dog.geometry` — geometry plus
35.7 s of keyframes for 122 bones. That is the next thing to attack if the
download proves too heavy on mobile data (trimming unused timeline regions after
slicing would remove most of it).

### Required attribution (CC-BY)

If **Dog from Lamps** ships in the build, this text must appear in the game (a
credits entry in the menu is enough) and in the project report:

> This work is based on "Dog from Lamps" by Flightyfelon, licensed under CC-BY-4.0.

### Animated Dog (in use) — segment analysis

Derived by tracking the rig's centre of gravity (`COG_jnt`) over the timeline:
height, X/Z travel and body pitch. The performance is continuous — there are no
hard cuts — so boundaries were placed where the pose settles.

| Range | Mapped to | Source |
| --- | --- | --- |
| 1.6 – 6.0 s | `Sit` | **observed on screen** |
| 8.6 – 17.0 s | `RollOver` | **observed on screen** |
| 17.2 – 21.4 s | `ShakePaw` | curve analysis, confirmed |
| 22.0 – 35.5 s | `Idle` | curve analysis, under review |

### Never slice a sparse timeline

The obvious way to get named clips out of a single timeline is
`AnimationUtils.subclip()`. **It breaks this model.** Exporters write a single
keyframe for every bone that does not move, so a slice contains no keys at all
for most bones and each of those snaps back to its bind pose:

| Window | Tracks with no keyframes inside (of 180) |
| --- | --- |
| 1.6 – 6.0 s (`Sit`) | **108** |
| 8.6 – 17.0 s (`RollOver`) | 65 |
| 22.0 – 35.5 s (`Idle`) | 67 |
| 17.2 – 21.4 s (`ShakePaw`) | 53 |

On screen that appears as a dog with its legs splayed wide — the bind pose
leaking through. `AnimalAnimator` therefore keeps the clip whole and confines
playback to a time window instead of cutting it.

**Lesson learned:** curve analysis put `Sit` and `RollOver` the wrong way round.
Height and pitch alone cannot distinguish "lowers its rear to sit" from "drops
and rolls" — both lower the centre of gravity. Numbers narrow the search; only
watching the model decides. Hence the timeline scrubber in the preview HUD:
drag it across the full 35.73 s, read the boundaries directly, and write them
into `config/animals.ts`.

`Stand` was removed: this model has no separate standing action, and it was
simply a duplicate of `Idle`.

Net travel over the whole clip is 0 and the only displacement is the roll —
confirming there is **no locomotion cycle** in this model either.

`Idle`, `Stand`, `Walk`, `Run` and `Dance` loop; every other clip plays once and
holds its final pose (`isLoopingClip()` in `animals/Animal.ts`).

### Leaving a pose smoothly

Jumping straight from a held pose to another clip is a visible cut — the dog
teleports from seated to standing. Two mechanisms avoid it, both travelling
*along the timeline* rather than blending skeletons (blending a seated pose with
a standing one produces a broken in-between):

1. **`exitTo`** — when the artist animated the way out, name where it ends:

   ```ts
   [AnimalClip.Sit]: { clip: T, from: 1.6, to: 6.0, exitTo: 6.9 }
   //                 sits down │ holds │ animated stand-up
   ```

   Asking the dog for anything else plays 6.0 → 6.9 first: it stands up the way
   it was animated to, then the new clip starts.

2. **Rewind** — with no `exitTo`, the clip runs backwards from where it is to
   its start. Always available, and works on any model, but it is film run in
   reverse, so prefer `exitTo` when the source has one.

Looping states (idle, walk) are already neutral and need no exit.

### Dog from Lamps (spare) — measured

| | Value | Budget |
| --- | --- | --- |
| Triangles | 6,009 | ≤ 30,000 ✅ |
| Bones | 45 (Blender naming: `Pelvis_02`, `Thigh.L_020`, …) | ✅ |
| Materials / images | 2 / 3 | ✅ |
| baseColor texture | 2048² PNG, 2.32 MB | ⚠️ resize to 1024², convert to WebP |
| normal texture | 1024² PNG, 2.28 MB | ⚠️ convert to WebP |
| Total download | ~5.7 MB | ❌ over the 4 MB budget until textures are compressed |

Texture compression is a build-time step (phase 4); expect ~5.7 MB → well under 1 MB.

### Dog from Lamps — animation analysis

The file contains **one 11.17 s clip** (`Doggo_Armature|Doggo_ArmatureAction`),
not a set of named clips. Analysing the motion curves (bone energy per frame,
pelvis pitch, thigh fold) shows three segments separated by hard pose cuts:

| Range | Signature | Most likely |
| --- | --- | --- |
| 0.15 – 5.4 s | pelvis frozen, low body, small motion in head/tail only | standing idle |
| 5.6 – 8.2 s | pelvis pitches back 42° → 102°, thighs fold 5° → 56°, then holds | **sitting** |
| 8.3 – 11.17 s | still seated, high motion across chest/legs | seated gesture / transition |

**The pelvis never translates in X or Z across the whole timeline — there is no
walk or run cycle in this model.**

**What ships today**: `src/animals/DogMotion.ts` generates the travel — a
position, a heading and a height, applied to the whole model each frame while
the resting pose keeps playing underneath. No leg moves, so the body *bounds*:
short arcs keyed to distance covered, which reads as a small animal bounding
over rather than a static mesh sliding across a table. It is what made «تعال»,
«اتبعني», «اقفز» and the rest answer at all; before it they were mapped to
clips that do not exist and did nothing whatsoever.

Three ways to do better, in increasing order of effort:

1. a procedural gait driven by the leg bones (`Thigh/Calf/Foot` L+R are cleanly
   named, so a sine-driven 4-leg walk cycle is feasible) — this would compose
   with `DogMotion` rather than replace it: it already supplies the travel, and
   a gait would only have to move the legs in step with it,
2. retargeting the Quaternius `Walk`/`Gallop` clips onto this rig in Blender,
   after which `Walk` and `Run` move from `MOTION_FOR_COMMAND` back to
   `CLIP_FOR_COMMAND` and nothing else changes, or
3. keeping Quaternius as the model and giving up photo realism.

Named sub-clips are produced with `AnimationUtils.subclip()` and the ranges above
recorded in `config/animals.ts` — no re-export needed. Current mapping:

| Game clip | Range | Confidence |
| --- | --- | --- |
| `Idle` | 0.2 – 5.4 s | high |
| `Sit` | 5.7 – 8.2 s | inferred from pelvis pitch + thigh fold |
| `Dance` | 8.35 – 11.15 s | **provisional label** — rename once seen on screen |

*Segment labels come from curve analysis, not from watching the model. The clip
buttons in the preview HUD exist to confirm or correct them.*

### Measured against the budget

| | Shiba Inu | Husky | Budget |
| --- | --- | --- | --- |
| Triangles | 1,950 | 1,920 | ≤ 30,000 ✅ |
| File size | 0.81 MB | 0.88 MB | ≤ 4 MB ✅ |
| Materials | 6 | 5 | ≤ 3 ⚠️ (mergeable — vertex colours, no textures) |
| Bones | 46 | 49 | ≤ 40 ⚠️ (acceptable; ARM GPUs handle this fine at one animal) |
| Textures | none (vertex colours) | none | ✅ |

### Animation coverage

Both models ship 12 clips from the same rig:

`Idle · Idle_2 · Idle_2_HeadLow · Walk · Gallop · Gallop_Jump · Jump_ToIdle ·
Eating · Attack · Death · Idle_HitReact_Left · Idle_HitReact_Right`

Planned mapping in `config/animals.ts`:

| Game clip | GLB clip | Note |
| --- | --- | --- |
| `Idle` | `Idle` | |
| `Walk` | `Walk` | |
| `Run` | `Gallop` | |
| `Jump` | `Gallop_Jump` | |
| `Eat` | `Eating` | |
| `Bark` | `Attack` | head lunge; paired with a bark sound it reads as barking |
| `Dance` | `Idle_2` + spin | composed in the animator |
| **`Sit`** | **missing** | see below |
| `Stand` | `Idle` | |

**`Sit` has no clip in this rig.** Since «اجلس» is the headline command of the
game, phase 5 must solve it one of three ways:

1. **Procedural pose** — rotate the hip/spine/rear-leg bones into a sitting pose
   and blend over ~0.4 s. No new asset, works on any rig, ~40 lines in the
   animator. Recommended.
2. **Author the clip in Blender** — import the GLB, pose a `Sit` action, re-export.
   Best quality, needs Blender work.
3. **Find another rig** that already contains a sit clip and re-map everything.

`Death` and the `HitReact` clips are deliberately unused — this is a children's game.

## Budget (Xiaomi Redmi Note 10 Pro)

| Item | Budget |
| --- | --- |
| Triangles per animal | ≤ 35 000 (raised from 30 000 for the current dog — one material, one draw call) |
| Texture size | ≤ 1024×1024, KTX2/Basis preferred |
| Materials per animal | ≤ 3 |
| Animation clips | ≤ 12, ≤ 40 bones |
| GLB file size | ≤ 4 MB |
| Audio | mono, 64–96 kbps, ≤ 200 KB per clip |

## Required animations (dog)

`idle · walk · run · sit · stand · jump · bark · dance`

Clip names inside the model do not need to match those words — map them in
`config/animals.ts`, in either of two forms:

```ts
clips: {
  [AnimalClip.Sit]: 'Armature|dog_sit',                        // a named clip
  [AnimalClip.Idle]: { clip: 'Action', from: 0.2, to: 5.4 },   // a slice of one timeline
}
```

An unmapped clip means the animal simply does not support that action, and the
executor reports `unsupported-action` instead of crashing.

## Adding an asset — checklist

- [ ] Licence permits use in a distributed game (commercial-safe if in doubt)
- [ ] Row added to the inventory table above
- [ ] Attribution text recorded, and shown in the credits screen if required
- [ ] Model decimated / textures resized to the budget
- [ ] Placed under `public/assets/…` and referenced from `config/animals.ts`
- [ ] Loads on the target device without a frame-rate drop

## Music (party mode)

| File | Source | Size |
| --- | --- | --- |
| `public/music/music1.m4a` | carried over from the author's `Music_Effects-gpt` project | 363 kB |
| `public/music/music2.m4a` | same | 365 kB |
| `public/music/music3.m4a` | same | 362 kB |

Each is a 45-second mono loop cut from the full track and encoded at 64 kbps —
1.1 MB in total, down from 14 MB. See [PARTY.md](PARTY.md) for the exact ffmpeg
pass and how to recut them; the full-length originals are kept, untracked, in
`assets-source/music-source/`.

**Their provenance still needs settling before release.** They arrived with the
Sonic Floor port and no licence information came with them. Compressing them
made the download reasonable; it did not make them ours.
