# AR Voice Animals — حيوانات الصوت

A WebAR game for children. The child points the phone at the floor, a realistic 3D
animal appears in the room, and the child talks to it **in Arabic**:

> «يا كلب تعال عندي» → the dog walks over
> «اجلس» → it sits
> «جيب الكرة» → it fetches the ball

Runs entirely in a modern Android browser (Chrome + WebXR). No app store, no Unity,
no native code.

---

## Status

| Area | State |
| --- | --- |
| Core: event bus, logger, ticker, state machine, config | ✅ |
| 3D scene, preview mode, context-loss handling, FPS monitor | ✅ |
| WebXR session, DOM overlay, hit testing, anchors, tap-to-place | ✅ |
| The dog: loading, real-world scaling, clip slicing, barking, audio-driven jaw | ✅ |
| Talking to the dog in Arabic — thirteen commands, matched locally | ✅ |
| Going somewhere: come, follow, fetch, jump, dance — **generated**, see below | ✅ |
| Letter quizzes, Arabic and English, answered out loud | ✅ |
| Sound play: clap, shout, blow, finger-snap, whistle | ✅ |
| The genie's studio: asks for a shape, draws it in dust, rewards it in gemstone | ✅ |
| Music party: beat analysis, dance floor, dust as notes | ✅ |
| Performance: adaptive pixel ratio, glyph raster cache, per-frame budget | ✅ |
| Missions and stars | ⬜ planned — the menu button says as much |

### One thing worth knowing before reading the code

**The dog has no walk cycle.** Its model ships a single 35.7-second
performance containing four usable actions — idle, sit, roll over, shake a paw
— and nothing else. Five of the spoken commands («تعال», «امش», «اركض»,
«اتبعني», «جيب الكرة») ask it to *go somewhere*, and «اقفز» and «ارقص» ask for
actions it also does not have.

Those are generated rather than played: [`src/animals/DogMotion.ts`](src/animals/DogMotion.ts)
owns a position, a heading and a height above the floor, `Game` applies them
each frame, and the animator keeps the resting pose playing underneath. Because
the legs cannot move, **the body bounds** — a static pose sliding across a table
reads as a toy being pushed, while the same pose rising and falling in short
arcs reads as a small animal bounding over. The arcs are keyed to distance
covered, never to time, so a dog standing still never bobs.

Swap in a model with a real gait and the honest thing to do is map `Walk` and
`Run` back to clips in [`src/commands/animalCommands.ts`](src/commands/animalCommands.ts);
nothing else has to change.

Press **العب** on an AR-capable Android phone and the dog appears **in the room**,
scaled to 55 cm and standing on the real floor, with a contact shadow under it and
the HTML HUD composited over the camera feed. Anything that stops AR from starting
— an old browser, a refused camera, a desktop — lands in the **3D preview** with an
Arabic explanation instead of a dead end, from that same button. The menu used to
carry a **معاينة ثلاثية الأبعاد** entry for this and no longer does: it offered a
child a choice between *play* and *play, but worse*.

Both modes load the real model and play its animation clips from on-screen
buttons. The frame counter lives in the development sizing panel, not the HUD.

The genie's studio is the other mode, and now the game's centre: a small
luminous guide on the child's desk that asks what to draw and forms it from
magic dust, which condenses into a letter of coloured gemstone. Its mind is a
language model when one is reachable and a phrase table when it is not — the
child cannot tell which answered except by how the sentences read. Set
`ANTHROPIC_API_KEY` on the *server* to switch it on; see
[docs/AI.md](docs/AI.md), and note that the browser never holds the key.

The child answers out loud. Both letter quizzes listen for the spoken letter
and accept it when they recognise it; the dog listens for its thirteen
commands; and five sound effects — a clap, a shout, a blow, a finger-snap and a
whistle — are told apart by the *shape* of the sound rather than by loudness
alone, so a snap and a clap do different things. Tapping still works
everywhere: speaking is a second way in, never the only one.

On Android the microphone cannot be shared, so recognition and the sound
effects take turns, and the turn is the phase of the lesson. See
[docs/VOICE.md](docs/VOICE.md) and [docs/EFFECTS.md](docs/EFFECTS.md).

## Credits

3D model: "Animated Dog Sits Rolls Over Shake Paw" by LasquetiSpice, licensed
under [CC-BY 4.0](http://creativecommons.org/licenses/by/4.0/).

Bark sounds: ["Barking of a dog"](https://commons.wikimedia.org/wiki/File:Barking_of_a_dog.ogg)
from Wikimedia Commons, licensed under CC BY-SA 3.0.
Full asset inventory in [docs/ASSETS.md](docs/ASSETS.md).

---

## Requirements

- Node.js ≥ 20 (developed on 24)
- For on-device testing: Android phone with Chrome 90+ and Google Play Services for AR
- Target device: Xiaomi Redmi Note 10 Pro

## Run

```bash
npm install
npm run dev          # http://localhost:5173
```

### Building AR without a phone

Just open the site. On a machine with no real AR, a simulated device takes over
`navigator.xr`, so **العب** opens a real `immersive-ar` session on the laptop:
drag to look, `WASD` to walk, `Q`/`E` for height, `T` to drop tracking. The whole
AR path runs — session, reference space, XR camera, the AR stage, the tracking
states, the HUD — against a mouse instead of a room. A phone with real AR is
left alone.

Development builds also carry an **الأحجام ⚙** panel for resizing the animal,
the guide, the letters and the dust while watching them.

See [docs/AR.md](docs/AR.md#developing-without-a-phone) for what the simulator
cannot tell you.

### Testing on a real phone

WebXR and the microphone need a **secure context**, so plain `http://192.168.x.x`
will not work. Use the HTTPS dev server:

```bash
npm run dev:https
```

Open the printed `https://<your-lan-ip>:5173` on the phone and accept the
self-signed certificate warning once.

## Build

```bash
npm run build        # typecheck + production bundle into dist/
npm run preview      # serve dist/ on the LAN

```

`preview` serves the real bundle *and* the two `api/` functions, so it is a fair
rehearsal of a deployment: point a phone at it and the genie and the game's own
ears work exactly as they will on a host. See [docs/DEPLOY.md](docs/DEPLOY.md).

## Test

```bash
npm test             # vitest, single run
npm run test:watch
npm run verify       # typecheck + tests + build — run this before ending a phase
```

## Documentation

| Document | What it answers |
| --- | --- |
| [docs/TESTING.md](docs/TESTING.md) | Start here to play it on a phone: setup, what to try, what to report |
| [docs/DEPLOY.md](docs/DEPLOY.md) | Putting it on a free server so a tester just opens a link |
| [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) | How the pieces fit together and which rules are non-negotiable |
| [docs/AR.md](docs/AR.md) | WebXR session, hit testing, placement, fallbacks |
| [docs/VOICE.md](docs/VOICE.md) | Arabic speech recognition and how to replace the provider |
| [docs/COMMANDS.md](docs/COMMANDS.md) | The command pipeline; how to add an Arabic command |
| [docs/AI.md](docs/AI.md) | The genie's mind: the proxy, the turn contract, failing well, key security |
| [docs/STUDIO.md](docs/STUDIO.md) | The genie, the dust, the gemstone letters, desk-scale composition |
| [docs/PARTY.md](docs/PARTY.md) | The music party: the ported dance floor, beat analysis, dancing, notes |
| [docs/QUIZ.md](docs/QUIZ.md) | The letter quizzes, Arabic and English: dust asks, the stone rewards |
| [docs/ASSETS.md](docs/ASSETS.md) | Every 3D/audio asset with source, author and licence |
| [docs/MISSIONS.md](docs/MISSIONS.md) | Mission data model and rewards |
| [docs/AUDIO.md](docs/AUDIO.md) | Bark playback, the audio-driven jaw, music analysis |
| [docs/EFFECTS.md](docs/EFFECTS.md) | The particle guide: dust → Arabic letter → word → dog |
| [docs/ADDING_AN_ANIMAL.md](docs/ADDING_AN_ANIMAL.md) | Step-by-step: add a cat |
| [docs/ROADMAP.md](docs/ROADMAP.md) | Phase-by-phase plan and definition of done |
