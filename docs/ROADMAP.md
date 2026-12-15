# Roadmap

One phase at a time. Every phase ends with a **working, buildable project** and an
explicit approval gate before the next one starts.

## Definition of done (every phase)

1. `npm run verify` passes (typecheck + tests + production build).
2. No new TypeScript errors, no `any` smuggled in.
3. The architecture rules in [ARCHITECTURE.md](ARCHITECTURE.md) still hold.
4. Documentation for the touched area is updated.
5. A written report: what changed, and exactly how to test it by hand.

## Phases

| # | Goal | Key deliverables |
| --- | --- | --- |
| 0 | Foundation | Vite + TS strict, EventBus, Logger, Ticker, GameState, config, UI shell, tests ✅ |
| 1 | 3D scene | `WorldRenderer`, `PreviewStage`, lights, resize, context-loss handling, `PerformanceMonitor` + FPS HUD ✅ |
| 2 | AR session | `ARManager` (lifecycle + `ar:*` facts), DOM overlay, XR frame loop, `ARStage`, tracking hint ✅ |
| 3 | Surfaces | `HitTestManager` + `XRAnchor`, reticle, auto-place and tap-to-place, distance-scaled composition ✅ |
| 4 | Dog asset | `AssetManager`, glTF loading with progress + placeholder fallback, `ModelPreparer` (scale/ground), `AnimalAnimator` with timeline slicing, texture pipeline ✅ |
| 5 | Animation | `AnimalAnimator`: clip map, cross-fade, one-shot vs looping |
| 6 | Interaction | `Dog` locomotion (walk/run to a point), tap reactions |
| 7 | Arabic voice | `WebSpeechRecognizer` ✅, answering the letter quiz out loud ✅ — the dog's command flow is still ahead |
| 8 | Local parser | `LocalCommandParser` over `config/commands.ts` + normalization, heavy unit tests |
| 9 | Execution | `CommandExecutor`, command queue, STOP/interruption semantics |
| 10 | Missions | `MissionEngine` driven by `command:completed`, stars, progress storage |
| — | English quiz | `EnglishSession`: dust asks, the stone rewards, the word teaches ✅ |
| 11 | Claude brain | `api/guide.js` proxy (key server-side), `ClaudeGuideBrain`, strict turn validation, timeout + scripted fallback ✅ |
| 12 | Music analysis | `MusicAnalyser`: auto-gain, asymmetric smoothing, onset detection ✅ |
| 13 | Music mode | `PartySession`: ported Sonic Floor, the genie dancing, dust as notes ✅ |
| 14 | UI polish | AR overlay, mic button states, mission HUD, transitions |
| 15 | Performance | draw-call and texture budget, pixel-ratio cap, profiling on the Redmi Note 10 Pro |
| 16 | Final | full docs pass, cleanup, release build |

### Note on ordering

Phase 4 was pulled forward, ahead of phases 2–3, because a real model was
available and its animation coverage had to be verified before designing the
animation system — so AR shipped with a real dog in it rather than a placeholder
cube.

Phase 11 was then pulled forward too, past 5–10. The reason is the same shape:
the genie studio ([STUDIO.md](STUDIO.md)) became the game's centre, and its
whole point is a guide that *converses*. `ScriptedGuideBrain` was written
against the interface a model would need, so bringing the model forward changed
one line in the composition root and nothing else — waiting would only have
grown a phrase table nobody wanted to keep.

The dog is now a second mode rather than the game. Phases 5–10 belong to it, and
7–8 (voice, local parsing) serve the genie as much as the dog: the same
`ui:choice-made` event, reached by speaking instead of tapping.

## Known follow-ups

- **Bundle size**: three.js + GLTFLoader put the JS bundle at ~642 kB (166 kB
  gzipped) and Vite now warns about it. The menu needs none of it. Lazy-loading
  `Game`/`world` on first PLAY, warmed during idle time, would cut first paint to
  ~13 kB. Scheduled for phase 15 unless pulled forward.
- **No walk cycle** in the current model — see [ASSETS.md](ASSETS.md). Phase 5
  must add a procedural gait or the model must be replaced.
- **CC-BY attribution** for "Dog from Lamps" still needs a credits entry in the
  UI before the project is presented.
- **`light-estimation`** is requested on the session but not consumed; `ARStage`
  lights the animal with a neutral guess at an interior.
