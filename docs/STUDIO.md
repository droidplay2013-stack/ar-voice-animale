# مرسم الجنّي — the drawing studio

> Status: **playable**. Buttons choose; the brain is scripted; voice and a real
> model are the next two steps and neither changes the loop.

## What it is

A luminous genie owns magic dust. It asks the child what to draw, the child
chooses, and the dust gathers into that letter or shape before drifting back
into a nebula. Then it asks again.

```
greeting ──► waiting ──(child chooses)──► drawing ──► admiring ──► waiting ──► …
```

`waiting` has **no timer on it**. A child who wants to watch the nebula for a
minute before choosing is not failing at anything.

## The seam that keeps AI optional

```
child taps  ──► ui:choice-made ──┐
child says  ──► ui:choice-made ──┤   (voice, later — same event)
                                 ▼
                          DrawingSession ──► GuideBrain
                                 │            └─ ScriptedGuideBrain (offline)
                                 │            └─ ClaudeGuideBrain   (later)
                                 ▼
                          LetterDust.formText
```

`GuideBrain` returns a `GuideTurn`: a line, an expression, optionally something
to draw, optionally a new offer. **Plain data, never code** — the same rule
`docs/AI.md` sets for the command parser, and the reason a model can never reach
past the game's rules into the scene.

Both implementations are `async`, so swapping one for the other is one line in
`Game.openStudio()`. `ScriptedGuideBrain` is not a placeholder to be thrown
away: it stays as the fallback for every moment the network is missing, slow or
wrong.

## Letters and shapes are one problem

`sampleText` rasterises a glyph to a 2D canvas and samples its opaque pixels, so
an emoji samples exactly like a letter. Measured before the table was written:

| | sampled cells |
| --- | --- |
| letters (ا ب س م) | 41–99 |
| emoji (⭐ 🌙 🏠 🐱) | 185–254 |

Emoji give *richer* silhouettes than letters, not poorer. So the entire shape
library is `config/drawables.ts` — one line per entry, no assets, no models.

Letters are stored in their **isolated** form: a letter drawn alone is what a
child is learning to recognise, and the joined forms belong inside words.

## The two ordering traps

Both of these were real, and both produced a silent, broken screen rather than
an error.

**The HUD arrives after the conversation starts.** The genie greets as soon as
its world is built, which is before any screen exists — so the first line and
the first offer were published into an empty room and the child faced a silent
genie with nothing to press. `StudioScreen` now emits `ui:studio-ready` when it
mounts and the session answers with `republish()`. That also covers the HUD
being rebuilt mid-session.

**Opening the studio in AR passes through the ordinary session states.** The
session announces itself as `scanning`, and only then does the studio take the
floor — so `Scanning → Drawing` has to be a legal transition. It was not, the
state machine correctly refused it, and the AR HUD stayed up over a studio that
was running perfectly well underneath.

## On a desk

The studio is designed to stand on **a single student desk or a dining table** —
1–2 m long, 0.5–1 m deep — and it is built at that scale natively rather than
shrunk down from a room-sized one. Measured from the surface it stands on:

| | |
| --- | --- |
| genie | hovers 13 cm above the surface, 7 cm across |
| the letter it draws | **level with the genie**, 19 cm tall |
| resting nebula | same height, ~30 cm across |
| the two, apart | 19–26 cm, so a letter never grows into the genie |

The genie and the letter share a height on purpose: side by side, level, the
genie reads as *holding the letter up* rather than dropping it on the table.
Those proportions are the difference between a genie standing on the child's
desk and one hovering somewhere behind it. They are also judgements about how it
looks, which is why every one of them is a slider in the development calibration
panel — **الأحجام ⚙** — alongside the genie's height above the surface and the
distance between it and its dust.

The simulator has a matching desk (1.12 × 0.56 m at 0.75 m, an arm's length in
front of a seated child) so all of this can be judged without carrying a phone
to a classroom.

### Nothing sinks into the furniture

`LetterDust` clamps every sampled shape to a surface height before morphing to
it. The samplers know nothing about tables — `sampleNebula` scatters a ball and
`sampleText` scatters a slab — and either one centred a hand's width above a
desk puts part of itself *inside* the desk. Half a letter swallowed by the
furniture is the fastest way to break the illusion, and the calibration panel
can widen the nebula until it would happen, so the clamp is not optional.

The test for this was wrong before it was right: the first version used a cloud
small enough that it never reached the surface anyway, so it passed with the
clamp deleted. A test that passes whatever the code does is worse than no test.

### The shape becomes a stone

Dust alone can never look solid, and no amount of tuning grain size or density
fixes it. Additive particles **add** light and nothing else: no continuous edge,
no dark side, nothing hidden behind them — and solidity, to an eye, is precisely
the act of *blocking* light. The missing thing was never detail; it was opacity.

So the dust now gathers into the shape and then hands it over. `GlyphGem` cuts a
letter of coloured glass and the dust dims to a sparkle around it.

**Only a letter is a stone.** A shape keeps the picture's own colours and
features on the same solid body, so a cat has its eyes and whiskers. A star and a
heart are one flat colour, so a small face is painted on them (`faceAt` in
`config/drawables.ts`).

**A different stone each time.** `JEWELS` holds six minerals — amethyst,
aquamarine, emerald, ruby, topaz, sapphire — each a saturated core with a much
lighter, slightly shifted rim, and `DrawingSession` advances through them per
shape drawn. A child who asks for six letters gets six jewels rather than the
same violet six times. The pairing matters more than the hues: one flat colour
lit from a single side reads as plastic however bright it is, because a real
stone's rim is a different colour from its heart.

The cores are also lit *from inside*. Light entering a stone bounces around and
leaves again from the thick parts, and without that term the core fell to near
black against a dim room — the letter read as an outline, which is precisely
what the stone was introduced to stop.

It is one quad carrying the same raster the dust is sampled from, plus a
**distance field** computed from that raster. Distance-from-edge stands in for
thickness, which gives the shader everything a flat cut-out cannot have: a bevel
normal from the field's gradient, colour that deepens with thickness, a fresnel
rim, and a glint that travels as the child moves.

**The edge is the tell.** The rasteriser packs *fractional* coverage rather than
a yes-or-no: the browser already anti-aliased the glyph when it drew it, and
rounding that to 0 or 255 throws away the only edge information there is,
leaving the shader to choose between a jagged cut and a mushy fade. Keeping the
coverage lets it antialias with `fwidth`, so the outline stays clean when the
child leans right up to it. Just inside that outline sits a bright bevel band,
the way a cut edge catches light — that band is what separates a stone from a
sticker, because the outline stops being where the colour ends and becomes a
surface that turns.

**Transparency is a dial, not a constant** — «شفافية الحجر» in الأحجام, 0 solid
to 1 barely there, defaulting to 0.25. It trades two things that cannot both be
maximised: a transparent stone looks like glass, and an opaque one holds its
shape against a busy camera image. Which wins depends on the room, so it is the
child's desk and not the shader that decides. The glass thins in the *middle*
rather than at the rim, since the edges of a real stone are where you are
looking through the most of it.

Two traps found while building it:

- The quad carries the **whole canvas**, but the glyph fills only part of it.
  Scaling the quad to the requested height made the letter roughly half size and
  off-centre — and, worse, a different size from the dust, which is fitted to the
  glyph's own bounding box. Both the gem and its shadow scale by the share of the
  canvas the glyph occupies, then shift so the glyph's centre lands on the mesh.
- three reads `alphaMap` from the **green** channel, which in the packed texture
  is the distance field. The shadow therefore comes out softly graded — denser
  where the letter is thick — which is what a shadow should look like anyway. It
  depends on the gem being cut first; both say so.

### The genie speaks when it is there

In the preview the genie is on screen the moment the studio opens, so it may
greet at once. In AR it is built **invisible**, waiting for the child to tap a
surface — and greeting an empty room means the child arrives after the welcome
is over: the line already gone from the screen, the voice already finished.

So the conversation is not opened by the studio's construction. It is opened by
the genie becoming visible, which is the same moment in the preview and a later
one in AR. `revealStudio()` starts it, guarded by a flag because placement can
be reached down two paths — a real tap, and the fallback for a device that
cannot hit test at all.

### Calling a letter by its name

Every letter carries its **name**, not its shape: ج is `حرف جيم`, not `حرف ج`.
A child learning ج is learning to call it "جيم", and a guide that reads out the
drawing is naming the picture rather than the letter — which is the one thing
this game exists to teach.

The names are an explicit field in `config/drawables.ts` rather than the first
entry of the `phrases` list, even though the two happen to agree today. What the
guide says out loud is content; a lookup table's first row is an accident.

### Shouting and clapping at the shape

Once a stone is on the table the child can do two things *to* it, and both are
deliberately unlike each other:

| The child | The shape | Why this shape of control |
| --- | --- | --- |
| shouts, and holds it | swells, up to half again as big | a shout is a **dial**: louder is bigger, quieter is smaller, continuously. A switch would teach nothing |
| claps | hops once and lands | a clap is an **instant**, so it gets an impulse thrown upward and pulled back, not a target |

The two therefore feel different in the hand, which is the point of having both.

**The buttons are standing in for a microphone.** They emit `audio:level` and
`audio:beat` — the events phase 12 already declares — rather than any
button-shaped event of their own. When voice lands it replaces the *input* and
not the feature: `DrawingSession.setExcitement()` and `celebrate()` never learn
which produced them.

Three rules the implementation exists to keep:

- **Nothing on the table, nothing happens.** Cheering at an empty desk does
  nothing, or the child learns the control is noise and stops believing it.
- **Hammering the clap cannot fling the letter away.** The impulse is *taken*,
  not added — and an excited child will hammer it.
- **A level from a microphone is clamped.** Microphones report whatever they
  like; a letter three metres tall is not a louder cheer.

The shadow follows both: it grows with the letter, and as the letter rises it
**shrinks and fades**, which is what a shadow does when its object leaves the
ground and the only cue that says "off the surface" rather than "further away".

That last part caught a real bug. `swell` first reported the *target* size
rather than the size actually reached, so the shadow snapped to full while the
stone above it was still easing there — the one thing a shadow must never do.
It now reports what is drawn, and a test holds it to that.

The buttons are hidden, not greyed, until there is a shape to play with. A
greyed button still invites the press it is about to refuse.

### Shadows are what make it real

Two contact shadows on the surface — one under the genie, one under the dust —
plus a warm pool of the genie's own spilled light. A glowing thing does not only
block light, it casts some; and an object with no shadow reads as a picture laid
over the camera feed rather than something standing in the room. This is the
cheapest and strongest realism cue there is, worth far more than detail on the
objects themselves.

### Matching the room's light

`light-estimation` was requested on the session from the start and never read.
`LightSense` now reads it and publishes `ar:light-changed`, and the genie scales
its own glow to match.

This is what stops a luminous character reading as a sticker: in a dim bedroom
nothing else is as bright as a genie at fixed brightness, so the eye rejects it
before noticing anything else that is right. Clamped, because it is still made of
light and has to stay visible in the dark. Devices without the feature send no
events at all and keep the neutral lighting the scene was built with.

## Staging

The studio stands **on the floor**, `AR_STUDIO_DISTANCE` (2.1 m) in front of the
child. Within it:

| | height | position |
| --- | --- | --- |
| the dust | 0.26 m | just right of centre, settled on the ground |
| the genie | 1.02 m | up and to the left, looking down at what it draws |

That separation is what makes the genie read as the *author* of the dust rather
than a second object standing beside it — and the dust takes the middle because
the dust is what the child asked for. A host standing in front of the thing they
just made is a host in the way.

Two metres is further than the animal's placement, and deliberately so: the
whole composition has to be taken in at once. Standing closer puts the child
inside the scene instead of in front of it.

**Distance decides size.** A point shrinks with distance, so everything in the
studio is sized for the two metres it is watched from — the genie's radius, the
grain size, the nebula's reach and the height of a drawn letter are all larger
than the opening show's, where the guide stood barely a metre away. At the
show's numbers the genie reads as a bead and the nebula as a smudge.

The genie has **no tail**. An earlier version trailed a wisp of dust beneath the
body; it read as a comet and competed with the magic dust for attention, which
is the one thing the host must never do.

## Still to come

1. **Voice** — `WebSpeechRecognizer` mapping a transcript onto the *same*
   `ui:choice-made` event, via the `phrases` already in `config/drawables.ts`.
   Nothing in the session or the brain changes.
2. **`ClaudeGuideBrain`** — `docs/AI.md` exactly: key server-side only, strict
   validation, timeout, and the scripted brain as the fallback.

## The calibration panel is inside the AR overlay

**الأحجام ⚙** now mounts into the `dom-overlay` root rather than onto
`document.body`, so it is visible **in AR**.

That was not a cosmetic move. WebXR composites exactly one element over the
camera — the overlay root handed to `requestSession` — and anything outside it
is simply not on screen. The panel had been placed on the body out of a
reasonable fear that `UIManager` would wipe it on every screen change, with the
result that the sizes it exists to calibrate could be judged everywhere **except
on a real surface, at real distance, through a camera**, which is the only place
the answer is worth anything.

The fear turned out to be misplaced: `UIManager` clears that layer once, in
`start()`, and afterwards removes only its own screen element. Mounting the
panel after `app.start()` is therefore safe, and screen changes leave it alone.
Verified through the menu, into AR, across a placement, and back to the menu.
