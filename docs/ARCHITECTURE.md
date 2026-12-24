# Architecture

## The one diagram that matters

```
speech / UI button / AI
          │
          ▼
   CommandParser ──────────► GameCommand (plain data)
          │
          ▼
   Game.performCommand      ← the ONLY component allowed to act on a command
          │
          ▼
   Animal (Dog, Cat, …)
          │
          ▼
   AnimalAnimator → three.js AnimationMixer
```

Nothing may short-circuit this chain. A speech result never touches an animation
clip; the AI never touches an `Object3D`; the UI never calls a manager.

## Layers

| Layer | Directory | Knows about |
| --- | --- | --- |
| Composition root | `src/app` | everything (it wires it) |
| Core infrastructure | `src/core` | nothing project-specific |
| Platform | `src/platform` | browser APIs only |
| AR | `src/ar` | WebXR only — no three.js, no animals, no commands |
| Guide | `src/guide` | the genie's loop and its mind; effects and config, never the DOM |
| Development tools | `src/dev` | browser APIs it stands in for; nothing imports *from* it except `main` |
| Domain contracts | `src/commands`, `src/animals`, `src/voice`, `src/missions` | types + core |
| Configuration | `src/config` | domain types only |
| World / rendering | `src/world` | three.js + the context; never commands, voice or AI |
| Effects | `src/fx` | three.js only — takes shapes, draws dust; removable |
| Presentation | `src/ui` | the event bus and the DOM — **never** game systems |

Dependencies point **inward and downward**. `src/ui` may import from `src/core`
and `src/app` types; nothing may import from `src/ui`.

## Communication: one typed event bus

`src/core/events/GameEvents.ts` lists every message that crosses a subsystem
boundary, with its payload type. `EventBus<GameEvents>` makes both `emit` and
`on` type-safe, so a renamed payload field breaks the build instead of the game.

Two families:

- `ui:*` — **intents**, emitted only by `src/ui` ("the child pressed PLAY").
- everything else — **facts**, emitted by the subsystem that owns them
  ("the surface was lost", "the command completed").

`App` is the only translator between the two. That is what keeps game rules out of
the DOM layer: a button knows how to say *"play was pressed"*, and nothing more.

A handler that throws is caught, logged and isolated — one broken listener cannot
crash the emitter.

## Dependency injection, no globals

`GameContext` (`src/app/GameContext.ts`) carries the five things any subsystem may
need: `bus`, `logger`, `ticker`, `config`, `capabilities`. `App` builds it once and
passes it by constructor. There are no singletons, no module-level mutable state
and no `window.game`. Tests construct a context in three lines (see
`src/ui/UIManager.test.ts`).

## Lifecycle and teardown

Everything that holds a resource implements `Disposable`. Owners keep a
`DisposableStore`, so teardown is always one call and always in reverse order.
This matters most for XR sessions, audio contexts and DOM listeners, which leak
silently otherwise.

## Rendering

Two classes, split by responsibility:

- **`WorldRenderer`** owns the WebGL context, the canvas and the camera. Give it a
  `Scene` and it draws it. It knows nothing about animals or commands.
- **`Stage`** owns the *content* of a scene. `PreviewStage` lights the animal on
  an open dark stage; `ARStage` puts the same animal on the real floor and
  deliberately draws nothing else — a backdrop composited over the camera feed destroys the
  illusion instantly. `Game` only ever calls `showAnimal` and `update`, which is
  what stops the AR and non-AR paths from growing two copies of the game loop.

`WorldRenderer` also owns the *binding* between the WebGL context and an XR
session (`attachSession`, `xrScheduler`, `isTracking`). It does not own the
session — `ARManager` does. The split is: `src/ar` talks to WebXR, `src/world`
talks to three.js, and neither imports the other.

`Game.update()` runs one fixed order every frame: **simulate → draw → measure**.

### DOM ownership

`src/ui` owns the *interface*. The renderer owns exactly one element — its
canvas — because a renderer without a canvas is meaningless. `App` creates two
sibling layers so the two never collide:

```
#app
 ├── .stage-layer   ← WorldRenderer appends its canvas here
 └── .ui-layer      ← UIManager owns everything here
```

The overlay screen sets `pointer-events: none` and re-enables it on real
controls, so taps reach the 3D world.

### Frame budget

`PerformanceMonitor` averages over a 0.5 s window and publishes `perf:sample`.
The UI displays it; phase 15 will use the same numbers to reduce quality
automatically. Notice the direction: the game *publishes* the fact and the HUD
*reads* it — the UI measures nothing.

The sample carries three numbers, and only two of them are independent:

| | |
| --- | --- |
| `fps` | how often our frame callback ran |
| `frameMs` | the same fact as a period — exactly `1000 / fps` |
| `cpuMs` | how long our own work took: simulate, animate, issue the draw calls |

`cpuMs` is the one that says whether there is headroom. A loop pinned to the
display's refresh rate reports a healthy `fps` whether it spends 3 ms or 15 ms
getting there. It is JavaScript time only — GPU work is submitted, not awaited —
so a device can be GPU-bound with a small `cpuMs`.

`fps` measures **our loop**. In AR that is the session's own rate: the XR
compositor calls the frame callback once per frame it intends to present, so
the loop is paced by the session and the counter reports what the child
actually sees. If it ever reads meaningfully higher than the AR experience
feels, something is driving a second loop — which is exactly the bug the
one-loop design above exists to prevent. `ARManager` also logs the session's
`frameRate` when the browser reports one, so the two can be compared.

The monitor is fed `FrameInfo.raw`, never `delta`. The clamp on `delta` exists so
a backgrounded tab cannot teleport the dog; feeding it to the monitor as well
would cap the reported rate at `1 / MAX_DELTA_SECONDS`, so a three-second stall
would read as a tidy 10 fps — an optimistic number at the exact moment the truth
matters.

Renderer settings come from `gameConfig.rendering`; the pixel-ratio cap is the
single biggest frame-rate lever on the target device. `alpha: true` with clear
alpha 0 means the camera feed will show through in phase 2 with no change here.

Losing the GPU context (common when Android backgrounds the app) is reported as
`app:error`, not thrown.

## Time

`Ticker` is the single frame source. Subsystems never call
`requestAnimationFrame` themselves; `Game.update()` fans out to them in a fixed
order.

Both modes run on **one** loop: `renderer.frameScheduler`, installed by
`WorldRenderer` the moment it is constructed. three.js owns that loop and swaps
the clock underneath it — the page's rhythm before a session, the XR
compositor's during one — so `Game` never switches schedulers and no subsystem
notices. See [AR.md](AR.md#frame-loop) for why the timing of that installation
is load-bearing.

Deltas are clamped to 100 ms so a backgrounded tab cannot teleport the dog.

## State

`GameState` is a guarded state machine (`boot → menu → starting → scanning →
playing`, plus `preview`, `paused`, `unsupported`, `error`). `preview` is the
non-AR 3D mode: the graceful fallback for devices that cannot start an AR
session, and the only way to see the animal on a desktop. `scanning` and
`playing` are both the AR HUD — `UIManager` keeps one screen instance across
states that map to the same screen, so a tracking blip does not throw the
controls away and flash the display. Illegal transitions are rejected
and logged rather than silently applied. `App.setState()` is the single funnel;
every change is broadcast as `state:changed`, and the UI simply renders whatever
state it is told about.

## Configuration

Three files, no magic numbers anywhere else:

- `config/gameConfig.ts` — rendering budgets, AR features, voice locale, AI proxy
- `config/animals.ts` — asset paths, scales, speeds, clip-name mapping
- `config/commands.ts` — the Arabic phrase table

Logical names (`AnimalClip.Sit`) are mapped to model-specific clip names in
config, so replacing a GLB never requires a code change.

## Error handling

Each subsystem degrades on its own:

| Failure | Behaviour |
| --- | --- |
| No WebXR / no `immersive-ar` | 3D preview mode plus a toast carrying the Arabic reason from `describeArBlocker()` |
| Camera refused, or the session will not open | 3D preview mode plus the Arabic reason from `describeArFailure()` |
| AR session interrupted or backgrounded | `ar:session-ended` / `ar:visibility-changed`; state → `Menu` or `Paused`, never a crash |
| No WebGL at all | `Unsupported` screen — nothing can be rendered |
| WebGL context lost | `app:error` event, session stoppable, no crash |
| No speech recognition | game stays playable with on-screen command buttons (phase 7) |
| AI proxy down or slow | fall back to `LocalCommandParser` (phase 11) |
| Asset missing | placeholder mesh + logged error, game continues (phase 4) |

Capability sniffing happens exactly once, in `platform/Capabilities.ts`. No other
module inspects `navigator`.

## Directory map

```
src/
  app/        App (composition root), Game (play session), GameState, GameContext
  core/       EventBus, Logger, Ticker, PerformanceMonitor, Disposable, events/
  ar/         ARManager (XR session lifecycle)
  guide/      GuideBrain contract, ScriptedGuideBrain, DrawingSession (the studio loop)
  dev/        XRSimulator — a fake WebXR device, for browsers without a real one
  world/      WorldRenderer (canvas + camera + XR binding), Stage, PreviewStage, ARStage
  fx/         ShapeSampler, ParticleField, ParticleGuide (the dust show)
  platform/   Capabilities (feature detection)
  commands/   Command types, CommandParser contract, the clip and motion tables
  animals/    Animal contract, AnimalClip / AnimalSound slots
  voice/      SpeechRecognizer contract
  missions/   Mission data model
  config/     gameConfig, animals, commands
  ui/         UIManager, Screen helper, screens/, styles/
```

### Deviations from the originally proposed structure

- `utils/` → **`core/`**: `Logger` and `EventBus` are infrastructure, not helpers.
  A `utils` folder attracts unrelated junk over time.
- Added **`platform/`** so browser feature sniffing has one home.
- Added **`core/events/GameEvents.ts`**: a single typed event map is what makes
  "subsystems don't import each other" enforceable by the compiler rather than by
  discipline.
- Added **`GameContext`** instead of a DI container — same decoupling, zero magic,
  no extra dependency.
- `AICommandParser` will live in `commands/` next to the local parser (both
  implement `CommandParser`); `ai/` holds only the transport client. Keeping the
  two parsers side by side makes the fallback obvious.

## Sessions have a generation, and awaits must check it

`Game.sessionGeneration` is bumped every time a session starts or stops. Anything
that awaits across a session boundary captures it first and compares it before
touching the scene.

This exists because of a real bug. The dog's model is loaded with a
fire-and-forget `void this.loadAnimal(...)`, and the guard after the download
asked *"is a session running, and is there a stage?"* — a child who left the dog
for the English quiz while the model was still downloading made both of those
true again, in a **different** world. The download finished and dropped a
three-dimensional dog into the middle of an English lesson.

Both questions were true. Neither was the right one. The right question is "is
this still the session that asked?", and `src/app/sessionRace.test.ts` holds the
shape of the answer — including a test that keeps the *old* guard beside the new
one, because a fix is only legible next to what it fixed.

The same review found that `placed`, `placementRequested`, `hasFloorOrigin` and
the two "has it started talking yet" flags were never reset in `teardown()`.
Left standing, a second visit to any mode believes it is already placed and
already talking: the scene never moves to the surface the child taps, and the
guide never says its first line.
