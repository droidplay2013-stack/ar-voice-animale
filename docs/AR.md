# AR (WebXR)

> Status: **phase 2 implemented** — the session runs and the animal stands on the
> real floor at a fixed distance. Hit testing and tap-to-place are phase 3.

## Approach

Plain camera-based WebXR `immersive-ar` with the `hit-test` feature. Deliberately
**no** depth sensing, no LiDAR, no plane-detection API requirement — the target
device (Xiaomi Redmi Note 10 Pro) supports ARCore hit testing and nothing fancier.

## Support gate

`platform/Capabilities.ts` answers four questions at boot:

1. Is there a WebGL context at all?
2. Is the page a secure context? (`https://` or `localhost` — WebXR refuses otherwise)
3. Does `navigator.xr` exist?
4. Does `navigator.xr.isSessionSupported('immersive-ar')` resolve true?

`describeArBlocker()` turns the first failure into a child-readable Arabic
sentence. No other module is allowed to sniff `navigator`.

## Components

| Class | Sole responsibility | Phase |
| --- | --- | --- |
| `ar/ARManager` | XR session lifecycle: request, end, `visibilitychange`, `ar:*` facts | 2 ✅ |
| `world/WorldRenderer` | Binding that session to the WebGL context, and reading the viewer pose | 2 ✅ |
| `world/ARStage` | The scene as seen through the camera: lights, anchor, contact shadow | 2 ✅ |
| `ar/HitTestManager` | The `XRHitTestSource` **and the anchor**: finds surfaces, pins the scene to one | 3 ✅ |
| `ar/placement` | Pure arithmetic: is this hit usable, how big should the scene be, is it steady | 3 ✅ |
| `world/Reticle` | The mark on the surface, while the scene is still looking for one | 3 ✅ |

None of them may know what a dog is. They emit `ar:*` events; `Game` decides what
to place and `App` decides which state that means.

## Session settings

```
requiredFeatures: ['hit-test']
optionalFeatures: ['local-floor', 'dom-overlay', 'light-estimation']
domOverlay:       { root: <the .ui-layer element> }
```

**`local-floor` must appear here.** A session grants only `viewer` and `local`
by itself. three.js requests the configured reference space *while binding the
session to the renderer*, so leaving it out fails the bind — after the child has
already allowed the camera, which is the worst possible moment to find out.
three's own helpers work around this: `ARButton` sets the space to `local`, and
`VRButton` lists `local-floor` as an optional feature.

`dom-overlay` lets the existing HTML UI render on top of the camera feed, so the
HUD stays plain DOM instead of becoming 3D geometry. **The root element must be
passed with the request** — asking for the feature without it means the browser
grants nothing and the whole HUD vanishes the moment the session starts.

The overlay root is the same `.ui-layer` the menu uses, handed to `ARManager` by
`App`. Inside a session the browser displays it like a fullscreen element, so
`main.css` keeps that element and its `::backdrop` transparent; every opaque
pixel there is a piece of the room the child cannot see.

## Reference space and placement

`local-floor` where the device offers it. That single choice is what makes
placement arithmetic trivial:

- **y = 0 is the real floor.** An animal at y = 0 stands on it, with no offset
  to tune per device.
- **−Z is straight ahead** of where the child was standing when the session opened.

It is requested as an *optional* feature and then **probed**, not assumed:
`pickReferenceSpace()` asks the session for a `local-floor` space and falls back
to `local` if it is refused. Requiring the feature instead would deny AR outright
to a device that cannot offer a floor, and assuming it fails the bind — probing
costs one throwaway space and cannot be wrong.

On the `local` fallback the origin is wherever the phone was held when the
session opened, so `ARStage.setFloorOffset()` drops the ground by
`ar.assumedEyeHeight`; otherwise the animal stands in mid-air at chest height.

`ARStage` parks its anchor at `(0, 0, −ar.fallbackPlacementDistance)`
and hangs the animal off it. Phase 3 keeps the class and simply moves that anchor
to a hit-test result — placement changes one `Vector3`, not the scene graph.

The stage draws **nothing** the child cannot see in their own room: no platform,
no backdrop, no sky. The single exception is a soft contact shadow disc, whose
falloff is baked into vertex alpha rather than a texture — without it the animal
reads as floating above the floor rather than standing on it.

## Frame loop

An XR session provides its own `requestAnimationFrame`, and three.js hangs the XR
camera update off *its* animation loop. So `WorldRenderer` exposes a
`frameScheduler` — a `FrameScheduler` that adapts `renderer.setAnimationLoop` to
the one-shot `request`/`cancel` contract — and `Game` hands it to the `Ticker`
for **both** modes, in `buildWorld`. Driving the loop straight from
`session.requestAnimationFrame` would skip three's camera update and render
every frame with a stale head pose.

`Game.update()` does not change; the only AR-specific work in it is reporting
tracking. `Game.stop()` puts the `windowScheduler` back before the renderer,
and its loop, are destroyed.

### The installation has to come first

`renderer.setAnimationLoop()` arms the XR loop **and starts a page-level one**.
three.js stops the page loop when the session starts — by listening for
`sessionstart`. Install the loop after a session is already running and that
event has been and gone, so both loops keep going: the game renders at the
page's refresh rate *and* at the compositor's, roughly twice as often as
anything is displayed, and the frame counter reports the sum.

Measured against real three.js, page-level frames arriving during a session:

| loop installed | page frames during the session |
| --- | --- |
| before `sessionstart` | 0 |
| after `sessionstart` | every one of them |

`RendererFrameScheduler` therefore installs the loop **in its constructor**, so
it exists before any session can — the ordering is structural, not a rule to
remember.

## Tracking

Every frame, `WorldRenderer.readTracking()` asks the current `XRFrame` for a
viewer pose. A missing pose is the browser saying *"I have lost the room"* — the
difference between an animal glued to the floor and one sliding around it.

It returns `undefined` for a third case: **asked outside an XR frame**. three
only holds an `XRFrame` during its own callback, and "no information" is not the
same fact as "lost" — reporting them alike puts a "move your phone" hint over a
session that is tracking perfectly. `Game` ignores `undefined`.

`Game` publishes the change (never the per-frame value) as `ar:tracking-changed`;
`App` maps it to `scanning` ⇄ `playing`, and the HUD shows or hides the
"move the phone slowly" hint. The UI never inspects a pose.

## States

```
menu ──PLAY──► starting ──session granted──► scanning ⇄ playing
  ▲                │                            │
  │                └── refused / unsupported ────┴──► preview
  └───────────────── session ended ◄── paused ◄── backgrounded
```

`scanning` means "the camera is live but the device has not found the room yet",
`playing` means the animal is standing in it. `paused` is the notification shade
or the app switcher: `visibilitychange` on the session, not on the document.

Leaving AR always goes through the browser — `App` asks the session to end and
tears the world down when `ar:session-ended` comes back, so the exit path is the
same whether the child pressed our button or the system's back gesture. Disposing
the renderer first would pull the framebuffer out from under a live session.

## Failure modes

| Situation | Behaviour |
| --- | --- |
| `isSessionSupported` false | 3D preview mode + a toast with the Arabic reason; the game stays playable |
| User denies the camera | preview mode + "لازم تسمح باستخدام الكاميرا…" |
| `requestSession` throws for any other reason | preview mode + a generic Arabic notice, the browser error logged |
| Session cannot be bound to the renderer | session ended again, preview mode, and the underlying reason is shown in the notice — this failure only happens on a phone, where there is no console to read |
| Device offers no floor-relative space | AR still runs on `local`, with the ground assumed at `ar.assumedEyeHeight` |
| Session ends unexpectedly | `ar:session-ended` with reason `interrupted`, back to the menu with a notice |
| Session backgrounded | `ar:visibility-changed`, state → `paused`, resumes where it left off |
| Tracking lost | state → `scanning`, on-screen hint "حرّك الهاتف ببطء نحو الأرض" |

Nothing in this list throws. A refused camera is an ordinary outcome that ends in
the preview, not an error screen.

## Testing it by hand

WebXR needs a secure context, so `http://192.168.x.x` will not do:

```bash
npm run dev:https
```

Open the printed `https://<lan-ip>:5173` on an Android phone with Chrome and
Google Play Services for AR, accept the certificate warning, and press **العب مع الكلب**.

Expect: a camera permission prompt, then the room with the hint at the top. Move
the phone slowly; the hint fades and the dog appears standing on the floor about
1.6 m ahead of where you were standing. The clip buttons work exactly as they do
in the preview. **‹ خروج** returns to the menu, and so does the system back
gesture.

On a desktop — or anywhere AR cannot start — the same **العب مع الكلب** button lands in the
non-AR world instead, with a line saying why. There is no separate button for it:
see `App.onPlayRequested`.

## The dust show in AR

The opening show is staged in the room rather than in a frame: `Game.stageIntro()`
puts it 0.62 m above the animal's anchor and 0.3 m toward the child, and turns it
to face them about the vertical axis only — tipping it to look straight at a
phone held low would leave the letter lying at an angle they have to read around.

Facing the viewer means asking `WorldRenderer.viewCamera`, not `camera`: in a
session three.js poses the XR camera and our own becomes its motionless parent,
so anything that billboards must use the former or it will aim at wherever the
page-mode camera was left.

## Anchoring — why things stay put

Everything positioned relative to the session's origin **drifts**. That origin is
wherever the phone was when the session opened, and the device keeps revising its
opinion of the room as it sees more of it. This was the state of the game until
phase 3: `hit-test` was requested as a feature and never used, and the scene sat
at a hardcoded distance from that origin. Drift was guaranteed on any surface —
a table would not have fixed it and neither would a floor.

An `XRAnchor` is different in kind. The device re-localises it against real
features every frame, so:

```
frame.getPose(anchor.anchorSpace, referenceSpace)  ──►  ARStage.followAnchor()
```

run every frame, is what keeps the scene on the table. The pose genuinely moves;
that movement is the anchor doing its job.

### The rules

**Nothing is placed until the child taps.** The scene stays invisible, the
reticle marks whatever surface the phone is pointing at, and the HUD says
*«وجّه الكاميرا إلى الطاولة ثم انقر»*. Automatic placement was tried and removed:
it has to guess, and the guess is wrong in the most ordinary case there is — a
phone tilted slightly down meets the floor *metres* away, so the scene landed
across the room where nobody had pointed. Choosing the spot is the one decision
in this game that is genuinely the child's; it is their desk.

A genie hovering in mid-air that teleports onto the table when tapped looks like
a bug. Arriving *on* the table looks like magic, and it is the same code — only
the waiting differs.

**The scene has a real size**, about half a metre across, built to stand on a
desk. It is *not* scaled by viewing distance: a scene that fills the same part of
the screen from every distance is a sticker, not an object on a table. The size
is calibrated once, through the development panel, and then it is simply true.

**Everything optional is guarded.** `requestHitTestSource` and `createAnchor` are
both optional members of the spec. A browser that cannot hit test can never be
tapped usefully, so rather than waiting for a tap that could never work, the
scene places itself at `ar.fallbackPlacementDistance` and the game plays on —
drifting, exactly as it did before anchors existed.

### Three traps, all of which produced silence rather than errors

**The reticle outlives its purpose.** Anchoring is asynchronous, and the frames
between placing the scene and the anchor arriving will put the reticle back on
screen — leaving a cursor sitting under the genie for the rest of the session.
It is hidden whenever the scene is *placed*, not merely when an anchor exists.

**`select` fires outside the frame.** A tap arrives as a DOM event, and outside
the XR animation callback `getFrame()` returns nothing — so there is no frame to
hit test against and the tap silently does nothing. The tap is remembered and
answered on the next frame. This is the same rule as `readTracking`: anything
that reads the room must do it from inside the update.

**Distance is measured from the viewer, not the origin.** The reference space's
origin is on the floor where the session began. A child sitting at a desk is
1.15 m above that, so their own desk — an arm's length away — measured as over a
metre distant. Every judgement built on that distance was wrong by the child's
own height.

## Developing without a phone

`npm run dev` and open the site — no special URL. On a machine with no real
`immersive-ar` a simulated device takes over `navigator.xr`, so **العب مع الكلب** opens a
real session driven by the desk:

| | |
| --- | --- |
| tap (press without moving) | place the scene where the phone points |
| drag | look around |
| W A S D / arrows | walk |
| Q / E | crouch / rise |
| T | drop and regain tracking |

Two details that decide whether the simulation feels like a room at all:

- **Horizontal** field of view is the constant, not vertical — a lens does not
  change when the device is turned. Holding the *vertical* angle fixed quietly
  widens the view on a laptop's wide window, and a too-wide view is exactly what
  makes a room read as a doll's house seen from above: everything small, far
  away, and lower than it should be.
- The reference room has **walls, a doorway and a table**, not just a grid. A
  floor with nothing of known height on it gives the eye nothing to measure
  against; objects at heights a person knows by heart fix the scale instantly.

A press that lands on a control belongs to that control: the look-drag ignores
pointers on buttons, inputs and the tuning panel. Claiming every pointer on the
window — and calling `preventDefault` on it — takes the native drag off every
slider on the page, which is precisely what it did.

`src/dev/XRSimulator.ts` fakes the *device*, not the game: `ARManager`,
`attachSession`, `pickReferenceSpace`, three.js's XR camera, `ARStage`, the
tracking states and the AR HUD all run exactly as they do on a phone. The code
that ships is the code that ran on the desk. It also draws a reference room — a
floor grid and two blocks — because without something fixed to move against,
walking around looks like nothing is happening.

It installs itself **only when it would help**: `installXRSimulatorIfUseful()`
probes for real `immersive-ar` first and does nothing when it finds it. A phone
running the dev server over HTTPS therefore keeps its real device — simulating
over a working one would hide every bug the phone exists to find. `?xr=off`
opts out on the laptop, to test the "no AR here" fallback.

It reaches the deployed site on purpose: most people who open the link are on a
desktop, and without it they would get «no AR here». `main.ts` asks the browser
for a real device first and only then downloads the simulator, so a phone never
fetches it. `src/ui/simulatorReachesProduction.test.ts` holds both facts.

`ARStage` draws its reference room only for a session that says it is simulated
(`session.isSimulated`), which a real session never does. The stage learns it
from the session rather than from configuration, so there is no flag to leave
switched on by accident.

## Tuning sizes while looking at them

`src/dev/TuningPanel.ts` mounts a collapsed **الأحجام ⚙** panel in the corner, on
the laptop and on the deployed site alike, with sliders for the animal, the guide, the letters and the
dust grain — each a multiple of the configured value, saved to `localStorage` so
a reload does not throw the session's work away.

None of those four numbers has a derivable right answer; they are judgements
about how the scene reads, and the only honest way to make one is to move a
slider while watching. The panel emits `dev:tuning-changed` and touches nothing
else, so a build that never mounts it behaves exactly as if it did not exist.
Settled values are meant to be copied back into `config/animals.ts` and the
effect classes.

The animal is resized through a wrapper group rather than the model itself:
`prepareModel` offsets the model so its feet sit at y = 0 in its parent, and
scaling the model scales that offset too — the animal sinks into the floor or
floats above it. Scaling a parent pinned to the ground cannot.

**`Game` remembers the tuning rather than acting on it and forgetting.** The
panel publishes at boot and whenever a slider moves; the animal does not exist
until a session has started *and* the model has downloaded, and the guide not
until the show is built. So the subscription lives for the whole life of `Game`,
not for one session, and the stored sizes are re-applied at each of those
moments. Without that, a size chosen while looking at the menu — which is when
the panel is first visible — silently does nothing.

The guide, the letters and the grain are only *visible* during the show. Set
them, then press **✨ العرض** to replay it and watch.

**What it does not simulate**, and therefore cannot tell you: the camera feed,
real tracking drift, ARCore's lighting, and the frame budget of a mid-range
phone. It is for building the AR layer, not for judging it — the phone stays the
only honest test of how it feels.

Two constraints make it work, and both are load-bearing:

- It must be installed **before** the first `WebGLRenderer` exists. three.js
  reads `typeof XRWebGLBinding` once, at construction, to choose between the
  layers API and `XRWebGLLayer`; only the latter can be faked. `main.ts`
  installs it above everything else for that reason.
- The fake `XRWebGLLayer` reports `framebuffer: null`, which is the canvas's own
  framebuffer — so the simulated session draws to the page.

An alternative, if you would rather not run project code: the browser
*WebXR API Emulator* extension. It emulates whole devices and needs no code
here, but it cannot be scripted from a test and does not know about this game.

## Known gaps after phase 2

- The animal is placed at a fixed distance, not on a detected surface (phase 3).
- `light-estimation` is requested but not consumed; the stage lights the animal
  with a neutral guess at an interior.


## Making it sit in the room (built)

Anchors stop the scene sliding. They do not stop it looking *pasted on*, and
two things were leaving it that way.

### The light reached only the genie

`LightSense` reads the room's brightness, and its own first paragraph says
why: everything else done to sell the illusion fails the moment a brilliant
character floats in a dim bedroom, because nothing else there is that bright.

It was wired to the genie and the dance floor, and not to the **stone** — the
brightest object on the screen — or to the word's figure. Both now take it, as
how bright they are and never as how solid: it used to scale their opacity, so a
dim room made the letter see-through.

### The shadow sat directly underneath

Which is the one arrangement a real light almost never produces, and it is
what the eye uses to decide a thing has been put on top of the picture rather
than into the room.

`XRLightEstimate` reports `primaryLightDirection` alongside the intensity, and
it was going unread. The contact shadow is now offset by it — away from the
light, further for something floating higher, so the genie's shadow is not
under its feet.

Two details that are not obvious:

- **The slide is capped.** A light low on the horizon casts a shadow halfway
  across the room. That is true and useless: it leaves a dark smear beside the
  scene and nothing underneath, which reads as floating — the opposite of what
  a contact shadow is for.
- **The direction is smoothed and announced on change**, like the intensity. A
  brightness that flickers every frame is worse than one that is simply wrong;
  a shadow that moves every frame is worse still.


## Nothing appears before the tap

Every mode hides its scene in AR until the child puts it somewhere. A thing
that arrives *on* the table is magic; one that is already floating in the room
and jumps to the table when tapped is a bug.

The animal was the exception, and nobody had noticed because the line that
reveals it reads the same either way. `loadAnimal` added the model to the
stage without hiding it, so `revealStudio` had been setting `visible = true`
on something already visible for as long as the mode has existed — the dog
simply appeared, hanging wherever the session's origin happened to be, with
the reticle still hunting for a surface underneath it.

The opening show had the same fault for the same reason: it ran the moment the
model finished loading. Greeting an empty room means the child arrives after
the welcome is over, which is the rule the genie's own greeting already
follows in the other modes.

Both now wait for the surface.

## When the browser will not give the graphics back

After a graphics failure a browser can refuse a page any new context until it is
loaded again, so every mode after it ended on «حدث خطأ». The page now loads itself
again, once a minute at most (`platform/freshStart.ts`); a second failure inside
that minute shows the error screen, whose button loads the page.
