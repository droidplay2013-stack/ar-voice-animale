# Commands

> Status: types and the Arabic phrase table exist (phase 0). The parser lands in
> phase 8, the executor in phase 9.

## The pipeline

```
Arabic text ──► CommandParser ──► GameCommand[] ──► CommandExecutor ──► Animal
```

`GameCommand` is plain, serializable data:

```ts
interface GameCommand {
  action: CommandAction;      // SIT, COME, JUMP, …
  animal?: string;            // omitted = the active animal
  target?: string;            // e.g. "ball"
  parameters?: { count?: number; factor?: number; duration?: number };
}
```

Every input path — voice, UI button, AI, mission script — produces a
`CommandRequest` and hands it to the executor. **The executor is the only
component allowed to act on a command.** This is the rule that keeps the game
testable: the whole game can be driven from a unit test by pushing requests.

## Actions

`COME · SIT · STAND · STOP · WALK · RUN · JUMP · BARK · FOLLOW · FETCH · DANCE ·
EAT · MOVE_TO · SCALE`

Defined once in `src/commands/Command.ts` as `CommandAction`.

## Adding an Arabic command

### Case A — a new phrase for an existing action (no code)

Add it to the `phrases` array of that action in `src/config/commands.ts`:

```ts
{ action: CommandAction.Sit, phrases: ['اجلس', 'اقعد', 'انزل'], feedback: 'جلس!' }
```

`src/config/config.test.ts` guards against mapping the same phrase to two actions.

### Case B — a brand-new action

1. Add the member to `CommandAction` in `src/commands/Command.ts`.
2. Add a `CommandDefinition` (phrases + Arabic feedback) in `src/config/commands.ts`.
3. Add the clip to `AnimalClip` and map it in `config/animals.ts` if it needs animation.
4. Handle it in `CommandExecutor` (phase 9).

The compiler finds every place that must change — the executor switches over the
enum, so a missing case is a build error, not a silent no-op.

## Arabic normalization (phase 8)

Before matching, text is normalized so spelling variation does not multiply the
phrase table:

- unify hamza forms: `أ إ آ` → `ا`
- unify `ى` → `ي`, `ة` → `ه`
- strip tashkeel (diacritics) and tatweel (`ـ`)
- collapse whitespace, drop punctuation
- drop the vocative `يا` and the animal alias ("يا كلب اجلس" → "اجلس")

Matching is longest-phrase-first (so "جيب الكرة" wins over "جيب"), with
`priority` breaking ties.

## Multiple commands in one sentence

"روح عند الكرة وبعدين اقفز مرتين" produces two commands. The local parser splits
on connectors (`و`, `وبعدين`, `ثم`); the AI parser returns an array directly. The
executor runs them **in order**, and a new request cancels whatever is queued
unless it is `STOP` (which always wins immediately).


## Talking to the dog (built)

«يا كلب اجلس» and the dog sits. The oldest promise in the project, and the
pieces for it had been sitting unconnected since phase 0: a vocabulary table,
a `CommandAction` enum, an animator that can play any clip, and — since the
letter quiz — a speech recogniser that works.

### Hearing

`LocalCommandParser` is the letter matcher's twin, for the same reason: the
same child and the same engine, so nothing arrives in the shape the table
holds. «اجلس» comes back as «إجلس», or «اجلس يا كلبي», or buried in a
sentence. Matching is therefore **scored** over normalised words, and the
winner must beat the runner-up outright.

One thing differs, and it points the other way from the quiz. There are no
four choices to narrow the field to — every command is always on offer — so a
spurious match is cheaper to produce and more expensive to suffer: a child
chatting to a parent must not have the dog running across the room. The floor
is higher here than it is for letters, and:

- **A short command is matched exactly.** «قف» is two characters, and one
  edit from it lie «كف», «صف» and «وقف» — the last of which is a *different
  row of the same table*.
- **A correction must agree on the opening sound**, as for letters.
- **Two words found verbatim outrank one word found exactly.** «بسرعة» is one
  of the words for *run* and also an adverb a child hangs on the end of
  anything, so «هيا جيب الكرة بسرعة» was making the dog run instead of fetch.

The table used to carry a hand-set `priority` to break exactly that tie. It is
gone: the phrase-length rule decides it on the merits, and falsifying the
priority term showed no test could tell whether it was there — a second place
to keep the same judgement, already drifted out of use.

### Whistling

A whistle rolls the dog over. It is the gesture a dog is actually trained
with, and the trick a child tries first. Detected by `spectrumShape`, the same
way the letter modes detect it, and **edge-latched**: a whistle lasts a second
or more and must produce one roll, not sixty.

### What is not built

`Come`, `Follow` and `Fetch` are journeys — walk somewhere, then stop — and
only the first half exists. They play a walk so the dog does *something*, and
the going-somewhere is still ahead. `animalCommands.ts` says so in the table
rather than hiding it.


## The dog is introduced, and the microphone is its own

Two faults in the mode, both found by playing it on a phone.

**It said nothing.** A dog appeared on the table and the child was left to
discover on their own that it listens, which nobody does. Three short lines
now arrive as it lands: «انظر! هذا كلبي.», «كلّمه بصوتك… هو يسمعك!», and then
an example — «جرّب أن تقول: اجلس». The third is an example rather than a rule
because a child handed a rule does nothing with it and a child handed a
sentence repeats it. They are timed rather than chained on the voice, so they
still arrive in order on a device with no recording for them.

**The mode was stealing its own microphone.** `openMicrophone` had been
widened to cover the animal, on the reasoning that both the spoken commands
and the sound effects arrive through one device. They do — and on Android only
one of them can hold it. The effects' `getUserMedia` took it and the dog's
recogniser got nothing, so «يا كلب اجلس» did nothing at all.

The other three modes take turns because their phases say when each half is
wanted. The dog has no such phase, and nothing it does matters more than being
spoken to, so the microphone is simply the recogniser's.

**The cost, stated plainly:** a whistle does not roll the dog over on a phone.
Saying «تدحرج» does, and always did.
