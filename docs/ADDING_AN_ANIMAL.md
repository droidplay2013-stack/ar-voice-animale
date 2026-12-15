# Adding an animal

Worked example: adding a **cat**. Nothing outside these steps needs to change —
no changes to AR, voice, parsing, missions or UI.

## 1. Add the assets

Drop the raw download in `assets-source/cat/`, add a job to
`tools/optimize-model.mjs`, and run it:

```bash
node tools/optimize-model.mjs      # writes public/assets/animals/cat/
```

Record the model in [ASSETS.md](ASSETS.md) with source, author and licence, and
check it against the polygon/texture budget there.

## 2. Register it in `src/config/animals.ts`

```ts
{
  id: 'cat',
  displayName: 'القطة',
  arabicAliases: ['قطة', 'القطة', 'بسة'],
  modelPath: 'assets/animals/cat/cat.gltf',
  heightMeters: 0.3,          // real-world size; the loader scales the model to match
  walkSpeed: 0.5,
  runSpeed: 1.1,
  clips: {
    [AnimalClip.Idle]: 'CatIdle',                              // a named clip
    [AnimalClip.Walk]: 'CatWalk',
    [AnimalClip.Sit]:  { clip: 'CatAction', from: 2, to: 4 },  // a slice of a timeline
    [AnimalClip.Jump]: 'CatJump',
    // no Dance clip -> DANCE is reported as unsupported, nothing crashes
  },
  sounds: { [AnimalSound.Happy]: 'assets/animals/cat/audio/meow.mp3' },
  available: true,
}
```

The clip map is why a differently-rigged model needs no code: game logic asks for
`AnimalClip.Sit`, config decides which clip that is.

## 3. Implement the animal (only if its behaviour differs)

```ts
export class Cat extends BaseAnimal {   // BaseAnimal arrives in phase 5
  // Override only what is genuinely different, e.g. a cat ignores COME 30% of the time.
}
```

If the behaviour is the same as the dog's, register the existing generic animal
class with the new definition — no new file at all.

## 4. Verify

```bash
npm run verify
```

`src/config/config.test.ts` checks id uniqueness, path shape and alias resolution.

## Checklist

- [ ] Assets committed and licensed in ASSETS.md
- [ ] Entry in `config/animals.ts` with `available: true`
- [ ] Arabic aliases added, so «يا قطة» addresses it
- [ ] Unsupported clips simply omitted, not faked
- [ ] `npm run verify` green
