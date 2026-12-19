# The guide & particle effects

**فوفو** — the guide — is a small orb of light with a face. It greets the child,
asks what the letter is, and draws it in dust *beside* itself. The letter becomes
the animal's name, and the name becomes the animal.

```
        ✦ the guide  (always present, watching, talking)

  dust cloud ──► letter "ك" ──► word "كلب" ──► dog silhouette ──► the dog
```

**The guide never becomes the letter.** An early version dissolved it into each
shape, and it stopped being a character — a host that vanishes every time it
shows you something is just an effect. The guide and the dust are two separate
systems for that reason.

Everything lives in `src/fx/` and knows nothing about dogs, commands or voice.
Delete the folder and the game still runs.

## Five files

| File | Responsibility |
| --- | --- |
| `ShapeSampler.ts` | turns *anything* into a cloud of target points |
| `ParticleField.ts` | draws points and morphs between clouds |
| `GuideCharacter.ts` | the host: glowing body, face, expressions, mouth |
| `LetterDust.ts` | the dust it draws with |
| `IntroShow.ts` | the sequence: who says what, when, and which shape forms |

Plus `audio/SpeechVoice.ts` for the voice, injected into the show rather than
owned by it.

## The guide

The first version was a sphere of particles with two dark dots for eyes, and it
looked cheap. Both causes were structural, not a matter of tuning.

### A glowing body is not a particle cloud

The technique that reads as professional is **two spheres**:

| Layer | How |
| --- | --- |
| **Core** | solid sphere, custom shader: vertical gradient + fresnel rim light |
| **Halo** | sphere at 1.45× radius, `side: BackSide`, additive, `depthWrite: false` |

Seen from the inside, the halo's normals face away from the camera — so
brightness peaks directly behind the core and falls to nothing at the shell's
edge. That is light spilling around a body, and it costs two draw calls.

The usual alternative is `UnrealBloomPass` post-processing, which is far too
expensive for the target device. This gets the same read for almost nothing.

Particles survive only as **~90 sparkles** orbiting the body. They are an accent;
they were never a good body.

### Cuteness is mostly eyes

Character design for young children converges on the same rules, and the
research is unambiguous about which ones carry the effect:

| Rule | Applied |
| --- | --- |
| Eyes large relative to the head | eye radius = 0.27 × body radius |
| Set wide apart | ±0.36 × radius |
| **Specular highlights** | a large highlight *and* a small counter-glint per eye |
| Round shapes throughout | circles and a ring arc, nothing angular |
| Instantly readable expressions | four presets, distinct at a glance |

The highlights matter most. A pupil without one is a painted dot; with one it is
a wet, living eye. That was the single biggest thing missing.

The face is flat geometry over the glow (`depthTest: false`, `renderOrder: 3`),
not particles — eyes and a mouth must stay crisp at phone size. Features are deep
navy rather than black: softer, and it never looks like a hole punched in the
camera feed.

Expressions — `happy`, `asking`, `excited`, `thinking` — change eye scale, raise
or cock the **brows**, tilt the head, toggle the **blush**, and swap the mouth.
The body also **breathes**: a ±2 % scale pulse and a slow float, because absolute
stillness reads as "switched off".

### Built for AR

The guide is going to stand in a real room, over a live camera feed. That
constrains the design in ways a dark app background does not:

| Decision | Why |
| --- | --- |
| The core is **opaque**, never additive | additive alone vanishes against a bright wall; the body has to hold over any background |
| A **contact shadow** on the floor beneath it | without one, anything hovering in AR looks pasted onto the screen rather than present in the room |
| The shadow lives **outside** the billboarded group | so it stays flat on the ground while the face turns to follow the viewer |
| The shadow grows and fades as the guide rises | height is unreadable in a single frame otherwise; the shadow is what states it |
| Features are chunky and low-frequency | thin detail shimmers badly once the camera is handheld |
| It **aims at the camera's position**, not its rotation | see below |

#### Looking at the viewer, not past them

The usual billboard copies the camera's rotation, leaving the object's face
parallel to the screen. For a character standing **off to one side** that is
subtly wrong: its line of sight runs parallel to the view direction, which passes
*beside* the viewer rather than reaching them. With the guide at its current
position the gaze missed by **12.3°** — enough to read plainly as "looking away".

`lookAt(camera.getWorldPosition())` turns the body so its +Z — where the face is
— points at the viewer, and the error is zero from any angle. This matters more
in AR than on a flat screen, because there the viewer walks around the character.

Still to come with the AR session: tinting the body from WebXR light estimation
so it matches the room's own light, and occlusion against real geometry.

### Layout

The guide stands well over on the **left** and draws on a stage to its
**right**, with clear empty space between them. The separation is what makes it
read as *presenting* something rather than wearing it.

Nothing occupies the gap. An earlier version put a line of light there; it was
the wrong answer — a divider adds another object to look at, where what the
composition needed was emptiness.

### The layout is relative, because the frame is not

Fixed world coordinates cannot read the same on a narrow phone and a wide
desktop window. A position 55 % of the way to the edge of a portrait frame sits
almost dead centre on a landscape one — which is exactly what went wrong: the
guide was placed "on the left" and appeared in the middle.

Two mechanisms together:

1. **`gameConfig.rendering.camera.composition`** — the camera frames a *box*
   (1.05 m × 0.95 m) rather than sitting at a fixed distance, pulling back until
   the box fits whatever shape the window is.
2. **`IntroShow.layout(halfWidth)`** — the guide and the stage are placed as a
   fraction of the visible half-width, clamped so they neither collide on a
   narrow frame nor drift to opposite walls on a very wide one.

| Frame | Camera | Half-width | Guide | Stage | Gap |
| --- | --- | --- | --- | --- | --- |
| Phone, portrait | 2.18 m | ±0.53 m | −0.30 | 0.14 | 0.14 m |
| Tablet | 1.34 m | ±0.52 m | −0.30 | 0.14 | 0.14 m |
| Desktop 16:9 | 0.91 m | ±0.85 m | −0.49 | 0.20 | 0.39 m |
| Ultra-wide | 0.91 m | ±1.14 m | −0.62 | 0.27 | 0.59 m |

Text is fitted to a **box**, not just a height. A single letter is roughly
square, but a whole word is two or three times wider than it is tall: scaled by
height alone, «كلب» sprawled straight across the gap and over the guide.

Horizontal room is the binding constraint on a portrait phone — at the preview
camera distance the frame is only about ±0.37 m wide, against ±0.9 m of vertical
room. The guide (0.105 m radius, 0.16 m including its halo) and a 0.22 m letter
fit side by side with 2 cm to spare; anything larger has to move the camera back.

## The voice — off for now

`config/gameConfig.ts` → `guide.speech: false`.

Synthetic Arabic voices sound poor on most devices, so the guide's lines are
**read on screen** instead (`guide:line` → the caption in the HUD). The mouth is
driven by the show's own clock — a duration estimated from the line's length —
not by the speech engine, so the guide looks like it is talking whether or not
anything is audible.

`audio/SpeechVoice.ts` is written and tested, waiting behind that flag. Recorded
narration by a real voice is the better answer and can replace it without
touching the show.

The sampler's three sources all return the same thing — a `Float32Array` of
`count * 3` world-space positions — so the field can morph between a sphere, a
letter and a dog without knowing which is which.

## Drawing Arabic letters with no assets

The letter is not a model or an image. It is rasterised at runtime:

```
canvas.fillText('ك')  ->  read ImageData  ->  keep opaque pixels  ->  particle targets
```

The browser already knows how to shape and render Arabic, so any letter or word
works with no prepared asset and no font pipeline — `"كلب"` renders with its
letters correctly joined because the platform's text engine does the shaping.

Sampling detail: a thin letter has fewer opaque pixels than there are particles,
so pixels are sampled **with replacement** plus jitter. That fills the stroke
with grain instead of leaving gaps.

If there is no 2D canvas (the test environment), `sampleText` returns
`undefined` and the guide silently skips those beats — the animal is still
revealed. That is covered by a test, because a show that stalls halfway would
leave the child staring at an empty room.

## Why the motion is entirely in the shader

Every particle carries three constants — where it starts (`position`), where it
is going (`aTo`), and a random seed — and the CPU updates **one** uniform per
frame:

```
uProgress: 0 ──────────────────► 1
```

Moving 4 500 positions in JavaScript every frame would cost more than the rest
of the game together on a mid-range phone. This costs one number.

The vertex shader adds what makes it read as dust rather than sliding dots:

| Effect | How |
| --- | --- |
| Arrival as a wave | per-particle delay from the seed (`uStagger`) |
| Curved flight | outward bow peaking mid-flight (`sin(eased * π)`) |
| Never quite still | slow per-axis shimmer, larger while in flight |
| Twinkle | slow, shallow brightness oscillation |
| Softness | **gaussian falloff** (`exp(-d²·3.6)`), no cutoff, so no grain has a rim |
| Depth per grain | pale core blended into a warmer halo inside each point |
| Dust, not confetti | per-particle size variation (0.55×–1.65×) |

The falloff is what separates dust from confetti. A `smoothstep` disc has a
visible edge at every size; a gaussian has none, and overlapping grains merge
into something silky instead of dotty.

### Floating dust, not a stencil

A letter whose grains sit exactly on the rasterised pixels looks like something
printed in mid-air. Four things turn it into a drift of dust that happens to
hold a shape:

| Change | Effect |
| --- | --- |
| Wide sampling jitter (×5) | grains scatter *around* the stroke instead of filling it |
| Deep spread, biased to the middle | the letter is a slab of dust, not a decal |
| **Per-grain drift** (`setDrift`) | every particle wanders its own slow three-axis path |
| A very slow common swell (`setWave`) | the whole shape breathes, faintly |

The drift matters most. Each grain uses a different frequency per axis, offset
by its seed, so **no two move alike and the cloud never moves as one body** —
which is exactly how real floating dust reads. A single shared motion, however
pretty, always looks like one rigid object wobbling.

Both are near zero for the animal's silhouette: that shape has to match the
model it is about to hand over to.

`frustumCulled = false` is required: the CPU-side bounding sphere describes the
*start* positions, so the cloud would be culled at the wrong moment without it.

### Interrupting a morph

`morphTo()` first writes each particle's **current** position back into the
`position` attribute, mirroring the shader's staggered easing on the CPU
(`particleProgress` / `smoothstep`, exported and unit-tested). Without that step
a second morph would snap the cloud back to where the previous one began.

The stagger constant is passed to the shader as a uniform rather than duplicated
in GLSL, so the two copies cannot drift apart.

## The show

`IntroShow.play()` builds a list of **beats** — `{ at: seconds, run }` — advanced
by one clock in `update()`. Not nested timeouts: it can be restarted mid-run, it
cannot leak a pending timer, and its timing is testable without rendering
anything.

```
0.0s   the guide fades in, dust drifts beside it
0.9s   «مرحباً! أنا فوفو.»
3.0s   «ما هذا الحرف؟»          expression: asking
3.4s   the dust forms  ك
6.4s   «أحسنت! ك… أول حرف من»   expression: excited
7.3s   the dust forms  كلب
9.4s   «هيا نلتقي به!»
10.1s  the dust forms the dog's silhouette
11.8s  the model is revealed *behind* the dust
12.0s  the dust disperses
13.2s  «كلّمه الآن… جرّب أن تقول: اجلس!»
```

The reveal is timed so the model becomes visible **while the dust is still
holding its silhouette**, then the dust dissolves off it. The swap is never seen.

## Performance budget

| | Value |
| --- | --- |
| Guide sparkles | 240 |
| Dust particles | 6 000 |
| Point size | 4.2–4.6 px at 1 m, scaled by pixel ratio (glinting grains swell up to 3.8×) |
| Glinting grains | 20% of the dust, 30% of the guide's sparkles |
| Dust brightness | 0.46 (0.32 while idling) |
| Per-frame CPU work | one uniform per field |
| Per-morph CPU work | one pass over the buffer |

The real cost is **overdraw**: additive blending means every particle blends
with what is behind it. If frame rate drops on the target device, reduce the
point size before reducing the count — size costs fill rate, count costs almost
nothing.

That trade also decides how the dust *looks*. A drawn letter is about 0.27 m
tall in a frame barely a metre across, so an 11 px grain is a tenth of the glyph:
the strokes fuse and it reads as molten metal rather than dust. Many small grains
is both the finer look and the cheaper one — 5 200 grains at 4.6 px cost less
fill rate than 1 800 at 11 px.

## What makes a grain look like dust

Four things, and they fight each other:

**Colour** is carried per particle, in an `aColor` attribute picked from a
palette at construction. Doing it on the CPU costs one buffer and keeps the
shader free of palette uniforms and dynamic indexing. A tint spread of
±20% is applied on top, or the cloud separates visibly into as many flat groups
as there are colours.

**Volume** comes from two places. The shape itself is a slab — `sampleText`
scatters grains through 30% of the letter's height in Z — so it has a near and a
far side to walk around in AR. And each grain recovers a sphere normal from its
own `gl_PointCoord`, lights it, and adds a highlight; that is what makes a flat
point read as a bead rather than a dot.

**Sparkle** is two rhythms. A shallow shimmer everyone shares keeps the cloud
alive; a rare, very sharp flash per grain (`pow(sin, 20)`) is what a child
actually sees twinkling. One in five grains also throws a four-point star while
it flashes — a cross flare is the shape children read as a sparkle, where a
brighter dot is only a brighter dot. Those grains swell while flashing, because
a star drawn inside a five-pixel quad is not a star.

**Legibility** is the constraint all of the above push against:

- Grain size. At 11 px a grain was a tenth of the glyph and the strokes fused.
- Drift while settled. 1.4 cm of wander on a 27 cm letter is a 5% smudge; it is
  now 0.5 cm.
- Sampling. Picking glyph pixels at random *with* replacement made roughly a
  third of the grains land on a pixel another grain already had — clumping them
  and leaving the strokes gappy. `sampleText` now draws without replacement via a
  partial Fisher-Yates shuffle, so every grain gets its own pixel.
- Brightness. These are additively blended and a stroke is nothing but
  overlapping grains: turned up too far, the core clips to white and the colour
  survives only at the edges.

**Speed** is the fifth, and it was missing until it was not. A grain in flight
was drawn at exactly the same round size as a grain standing still, so a
thousand of them crossing a table read as a thousand dots appearing in new
places rather than as dust being carried. An eye reads speed from the smear a
moving thing leaves inside one exposure, and a point sprite has no way to leave
one.

So the vertex shader grows the quad along the direction of travel and the
fragment shader squeezes it back across that direction, which turns a square
into a capsule lying along the path — longer, and no wider than the grain ever
was. Three things each turn it off on their own:

- The easing's own rate, `6t(1-t)`, so a grain stretches most in mid-flight and
  is perfectly round at both ends.
- How far it has to travel, so the thousands of grains that barely shift during
  a morph do not smear.
- How much of that travel is *across* the screen rather than into it. The
  direction is found by stepping a centimetre along the heading and taking the
  difference in clip space, because a world direction cannot be rotated into
  screen space under perspective: a grain flying at the camera barely moves on
  screen however fast it is going.

The heading itself is exact rather than remembered. The flight path is known in
closed form — `mix(from, to, eased)` plus a bowed arc — so its derivative is
too, and no previous frame has to be stored.

While a grain is settled `vStretch` is 0 and the whole thing reduces, line for
line, to the cloud that was there before. `uStreak: 0` removes it entirely.

## Light in the air around the letter

The stone had a fresnel rim, which is light *on* its own edge, and a silhouette
shadow, which is light it blocks — and between the two, nothing at all in the
air around it. An eye reads a bright object with no spill as a *picture* of a
bright object, which over a camera feed is the one failure the whole stone was
built to avoid.

It is the genie's own trick, which had been proved in this project already: a
cheap additive surface standing in for a bloom pass a mid-range phone cannot
afford. One quad behind the stack, 2.2× the glyph, adding two things that each
fail alone:

- A **shaped halo**, from thirteen taps of the glyph's own coverage. This ties
  the light to the letter: an alif glows like an alif.
- A **broad wash** from the centre. The halo alone hugs the silhouette and
  reads as a thicker letter; the wash is what puts light *between* the letter
  and the desk.

Taps rather than a mip level, because three transpiles these sources to GLSL ES
3.00 and explicit-level sampling is not reliably reachable the same way across
drivers — and a glow that is simply missing on one phone is worse than one that
costs twelve lookups on all of them.

Drawn before the stack, and no sorting would do that for it: both surfaces are
transparent and write no depth, so draw order is document order. Over the stone
it would wash the letter out rather than light the air around it. It takes the
stone's own edge colour, fades with it, and dims with the room. **توهّج الحرف**
in the sizing panel turns it from nothing to twice the built-in amount, because
how much glow a room can take is a property of the room.

## Why the letters stopped fizzing

Every canvas texture in this project was set up the same way — `minFilter =
LinearFilter`, which turns mipmapping off — because that is what the three
examples show and nothing ever said it was wrong.

It is wrong *here* specifically. The camera in this game is a phone in a child's
hand, so a glyph rasterised at 256 texels is magnified when a child leans
towards the table and minified the moment they lean back, and minifying with
plain bilinear samples four texels out of hundreds. The edge of a letter crawled
and sparkled with every small movement. It is the most AR-specific rendering
fault in the project, because on a desktop — where the camera does not move — it
never appears at all.

`filterForARMovement` in `textureQuality.ts` is now the only place that decides,
and `textureQuality.test.ts` scans `src/fx` to keep it the only one: mipmaps and
anisotropy together, never one without the other, since mipmaps alone trade the
crawl for a smear at a glancing angle and on a desk that is most angles. The
distance field is the happiest of them — the average of two distances is a
distance, so the bevel survives the whole chain intact.

## A trap worth knowing about

GLSL has **no shadowing**: declaring the same name twice in one scope fails the
whole program. three.js logs that failure instead of throwing, so the effect
disappears while the draw call, the point count and every unit test stay
perfectly healthy — the hardest kind of bug to notice.

It shipped once, with two different quantities both called `drift` in the vertex
shader. `ParticleField.test.ts` now scans the shader source for duplicate local
declarations, which is the cheapest guard that runs without a GPU.

## Ideas this opens up

- The child *answering* the guide out loud, once speech recognition lands: the
  same closed-vocabulary matcher, with letters as the vocabulary.
- Letters for other animals: `introLetter` is per-animal in `config/animals.ts`.
- The guide reacting to the child — pleased, puzzled, encouraging — using the
  expressions that already exist.
- Stars, praise bursts, and materialising the animal onto a real surface in AR.

## Every shader is scanned

A GLSL program that redeclares a local name fails to compile, and three.js
**logs** that failure rather than throwing it. The mesh then draws nothing at
all. Earlier in this project a `vec3 drift` and a `float drift` in one scope
made the whole particle field invisible, and it took a long time to find because
nothing anywhere reported an error: the console was clean and the screen was
empty.

`src/fx/shaders.test.ts` reads every shader under `src/fx` from source and
checks for it. From source, because some of these materials belong to classes
that cannot be built without a 2D canvas — and a shader nobody can instantiate
in a test is exactly the one that goes unread.

Two things about how it finds them are worth keeping:

- It **splits on backticks** rather than matching a name followed by one.
  Shaders appear both inline and hoisted into shared constants, and any *other*
  template literal earlier in a file pairs with a shader's opening backtick and
  swallows it. The first version did match that way, found two shaders out of
  twelve, and its own "did it find anything" check passed — because two is more
  than none. That check now demands six.
- It also watches for **unbalanced braces**, which is the other way a shader
  silently stops being a shader.

Related trap, found while writing the picture's shader: GLSL has builtins named
`step`, `length`, `normalize` and so on, and a local of the same name shadows
them. Nothing broke, because nothing in that shader called `step()` — which is
precisely how that kind of thing survives to bite someone later.

That note sat here as a note for months, and then a loop counter called `step`
was written into the glow shader anyway. So the scanner now checks two more
things, and both of them earn their place by having already happened:

- **Reserved words.** GLSL ES keeps a list of names for future use, and `half`
  is on it. A half-vector is called a half-vector, so `vec3 half` is what gets
  typed. It compiles nowhere.
- **A local that shadows a builtin the same shader calls.** Only when it calls
  it: a `float distance` ships in `GuideCharacter` and is perfectly legal,
  because nothing there calls `distance()`. Flagging the name alone would mean
  flagging working code, so the check asks for the call too.

Both were falsified before being trusted — `half` put back, and a local named
`mix` introduced into a shader that calls `mix()`.

## How the letter arrives

Asked for as «أريد للحرف أن يتجسد بشكل أكثر جمالاً وواقعية».

It used to cross-fade: `uOpacity` from 0 to 1, the whole letter at once, over
the dust that had just finished gathering. Nothing wrong with it, and nothing
to it either — a letter that fades in is a picture being turned up, not a thing
becoming solid.

Now the shader gates on the glyph's own distance field. `uForm` drives a
threshold that falls from above the thickest part of the stroke down past the
thinnest, and every texel the front has not reached is discarded. So the letter
grows outward from the fat middle of its strokes into the tips and the serifs,
which is the order the same letter would grow in if it really were crystal —
the thick parts of a crystal are the parts that are there first.

Two things ride along with it:

- **A bright seam at the front**, a gaussian in the distance field centred on
  the threshold, fading out as the letter completes. It is what the heat of
  forming would look like. It costs nothing once settled, because the term is
  multiplied by `1 - uForm`.
- **The halo rises with it.** The glow quad draws the finished shape, so at
  full strength from the first frame it outlines the whole letter in the air
  while the stone inside is still half a letter. It is dimmed by the forming.

The ramp resets in `show()`, uniform as well as field — the second letter of a
session has to crystallise too, and a frame can be drawn between `show()` and
the next `update()`.

### Two ways it went pale first

Reported as «تجسيم الحرف اصبح باهتا وغير واضح الملامح». Both faults came in with
the crystallisation above, and both are worth keeping written down because a
test could not see either one — these tests run no shader.

**The front straddled zero.** `smoothstep(front, front + band, thickness)`
multiplies the letter's alpha, so where the band *finishes* decides whether the
letter ever becomes solid. It finished at `-0.04` with a band of `0.1`, which
leaves `0.06` of it above zero. Every texel thinner than that stayed part formed
permanently — and the texels thinner than that are the anti-aliased rim, the
stroke tips and the serifs, which is to say the letter's whole outline. The
letter was never fully opaque. The front now ends a full band below zero, and
`GlyphGem.test.ts` reads the two literals out of the shader and checks the
arithmetic, at both ends of the ramp.

**The headlight washed the interior.** Inside a stroke the distance field is
flat, so the normal recovered from its gradient is `(0, 0, 1)`; the quad faces
the child; the half-vector lines up with it. `pow(dot, 42)` saturated to 1 over
the entire letter and added a flat white veil, flattening the core-to-edge
gradient, the bevel and the rim all at once. A highlight belongs on the part of
a surface that is tilting — on a glyph that is the bevel alone — so it is now
masked by the magnitude of the gradient.

### Relief, not an outline

The first answer to «نريد أن يصبح أكثر وضوحاً» was a dark contour hugging the
inside of the outline. It was rejected — «لم يعجبني جعل ظلال للحروف» — and the
rejection was right. A dark band added evenly all the way round a shape is an
outline, and an outline is a property of a drawing. It made the letter easier
to find and no more solid.

What makes a raised letter look raised is a light with a direction, so that one
side of every stroke is lit and the opposite side is shaded. Two places needed
it:

- **The bevel.** The bright band inside the outline was added evenly round the
  whole silhouette. It is now multiplied by how far the recovered normal turns
  towards the lamp, with a matching darkening where it turns away, so the band
  has a top and a bottom instead of being a ring.
- **The side walls.** Fourteen layers of real extrusion were being shaded by
  depth alone, so every side of the letter was equally bright and the thickness
  was invisible — a letter cannot look raised while all four sides of a stroke
  are lit identically. The distance-field gradient points straight out of the
  stroke, which is exactly the direction an extruded side faces, so it is the
  one thing that can tell those walls which of them face the light. It is now
  computed before the wall branch rather than after it, for that reason alone.

The ground shadow stays. A shadow cast *by* the letter onto the table is what
says it is above the table; the rejected contour was drawn *on* the letter,
which says nothing.

## Why none of that was enough: the material was light

Reported twice — «شيء كأنه وهج ضوئي وليس شيء بارز», and then «هذا واقع معزز». The
shading was not the problem. The material was, and the code said so plainly:

- Every colour term was **added**: a fresnel rim, a travelling glint, a
  specular, and an inner-bounce term standing for light rattling around inside
  the stone.
- The body was **part transparent** — `uGlass`, with the camera image showing
  through the middle of every stroke.
- There was a **spreading additive halo** behind it, added a few commits before
  this to fix a different complaint.
- `depthWrite: false`, with fourteen blended layers sorted by nothing but the
  order they were filled.

Additive light on a see-through body with a glow behind it *is* a hologram.
That is the definition, not an approximation of one. No bevel work was going to
argue an eye out of it, because the eye was reading the material, and the
material was correct about what it was.

A real object in a real room is the other thing entirely: it has a colour, the
colour is **multiplied down** by how much light reaches each part of it, the
side away from the light goes dark, and you cannot see through it. So the front
face is now a lit surface — `albedo * (0.3 + facing * 0.85)`, an ambient floor
and a diffuse term, where before there was a `* 0.82 + facing * 0.55` that could
dim the letter to four fifths at its very darkest.

And everything made of light is now gathered into one `spark` term, multiplied
by `1 - uForm`:

| | while forming | once formed |
|---|---|---|
| fresnel rim, glint, inner bounce, seam | full | **nothing** |
| body | glass, `uGlass` | **opaque** |
| halo behind it | full | **nothing** |
| depth writing | off, so the layers blend | **on** |

So the magic belongs to the arrival. The letter flares as it crystallises and
settles into something that lights nothing — which is what objects in a room do.

One bug came out of this, worth remembering. The halo's opacity was written
inside `if (this.visibility !== this.target)`, which was right while it tracked
only the fade. It tracks the forming now, and **the forming finishes after the
fade does** — so left in there it froze at whatever brightness it had reached
when the letter finished appearing, and the settled letter kept its halo for
good. It is written every frame now.

### And one thing in that change was simply wrong: `depthWrite`

Turned on for the settled letter, on the reasoning that an opaque stack should
sort itself honestly rather than lean on the order it happens to be filled in.

It cannot, and the comment on the fill order said so already. The layers are
offset along the quad's **own** -z, so which of them is nearest the child
depends on which side of the letter the child is standing — and this material is
`DoubleSide` precisely because they walk round the desk. From the far side the
backmost layer is the *nearest*. It writes depth first, and the front face is
then rejected behind it, so the letter becomes a dark slab of its own interior.

Reported as «لا زال لا يظهر شكل ولا يتجسد الحرف». Filling the stack back first
*is* the sort, and it only works while nothing writes depth. The flag now
carries that explanation where it is set, and a test asserts it stays false
however solid the letter gets.

## The floor goes dark

What makes a thing look real in a room is not how it is lit. It is that the
room answers to it — and the one answer this scene can afford is the patch of
shadow under the letter.

That patch used to fade in on its own clock, so it was at full strength while
the letter above it was still dust gathering into a shape. A shadow cast by a
cloud of dust is a shadow cast by air, and nothing in the scene contradicted it
loudly enough to notice — which is how a thing can look subtly unreal with every
individual part of it correct.

It is tied to `GlyphGem.solidity` now, which is the crystallisation ramp. As the
letter gains its body the floor under it goes dark. A quarter strength remains
while it is dust, because the dust is gathering *somewhere* and a cloud with no
mark under it floats.

`GlyphShadow` had no tests at all before this; it has three now.

And the specular is a real one now. It was `pow(facing, 24.0)`: a highlight
computed against a light fixed in the quad's own local space, which put it in
the same place on the letter from every side of the table. That is the
definition of a decal. It is now a half-vector in view space against a lamp
that rides with the camera, so the letter flashes when the child moves the
phone — which is the single strongest cue that a thing is solid and in the
room, and the one thing a photograph of a letter can never do.
