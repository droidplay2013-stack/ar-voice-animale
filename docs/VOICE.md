# Arabic voice

> Status: **planned** — phase 7. Phase 0 defines the `SpeechRecognizer` contract
> and detects whether the browser supports speech recognition at all.

## The genie's voice (built)

Three tiers, in order, in `SpeechVoice.speak()`:

| Tier | Used for | Sounds like |
| --- | --- | --- |
| **a recording** | any line in the offline phrase bank | a character — a real Arabic voice, sung once at build time |
| **speech synthesis** | lines the model invented | whatever the device has, usually an adult reading a form |
| **silence of the right length** | devices with no Arabic voice at all | nothing, but the mouth still moves and the timing still works |

The child reads the line on screen in every case. **Text is never only audio**,
and nothing in the game waits on a sound to continue.

### Why recorded rather than spoken live

The browser's own synthesis is free and offline, but most Android phones have
no Arabic voice at all, and the ones that do sound like an adult reading a form.
A hosted TTS gets the voice right and costs a call plus one to two seconds
*before the genie opens its mouth* — every line, with a five-year-old waiting.

Recording is the third option and it beats both, for one reason: **the phrase
bank is a closed set.** It can simply be sung once and shipped. 123 lines,
3.8 MB, no network, no cost, no latency.

The split falls out naturally: fixed sentences sound good, improvised ones still
get said.

### Baking the clips

```bash
npm run bake:voice                      # only what is missing
npm run bake:voice -- --force           # everything again
npm run bake:voice -- --prune           # delete clips no line uses any more
npm run bake:voice -- --provider edge   # the free, keyless fallback
```

Clips land in `public/voice/`, named by a hash, and `src/config/voiceClips.ts`
is rewritten as the manifest. The hash covers **the provider and voice as well
as the text**, deliberately: switching voice has to produce different filenames,
or a re-bake would find the old clips present, skip them, and leave the bank
half in one voice and half in another with nothing reporting it. `--prune` then
deletes what the new manifest no longer references.

An unchanged line is never re-recorded, so a re-bake after editing one greeting
costs one request rather than 123.

The tool expands templates before recording: `أحسنت! هذا {name}` is never
spoken, `أحسنت! هذا حرف ب` is, and the manifest must hold what is *said*, not
what is written, or every lookup misses.

### The test that keeps it honest

`src/audio/VoiceClips.test.ts` asserts every spoken line has a clip. Edit a
greeting, add a drawable, or bake a harvest, and the text changes — **the
recordings do not follow on their own**. Without that test the genie silently
drops to synthesis for the changed lines, which on most Android phones means it
drops to *silence*, and nothing anywhere would say so.

### The autoplay lock

Browsers refuse `play()` until the page has seen a real tap, and the genie
greets the child **the moment the studio opens** — triggered by a state change,
not by the tap that caused it. That is exactly the case the policy refuses, and
it made the entire recorded voice silent with only a console line to show for
it: `NotAllowedError: play() failed because the user didn't interact`.

Two things fix it, and both are needed:

- Playback goes through **one reused `HTMLAudioElement`** whose `src` changes
  per line, not one element per clip. Only one element ever needs permission,
  memory stays flat where 123 cached clips would not, and the files stay in the
  ordinary HTTP cache.
- `SpeechVoice.unlock()` primes that element with a fraction of a second of
  silence **from inside the user gesture**, alongside `AudioManager.unlock()`
  which does the same for the `AudioContext`. They are separate permissions on
  separate objects and one does not grant the other. Called at both entry
  points, `startAR()` and `startPreview()`, before any `await`.

A refused unlock is logged and ignored: some browsers allow playback anyway,
and the line is on screen regardless.

### The voice, and why this one

**Matilda** (`XrExE9yKIg1WjnnlVkGX`) on ElevenLabs, `eleven_multilingual_v2`.
123 lines, 5.4 MB.

Chosen by the project owner by ear, from a field of about forty candidates
across two services. The search is worth recording, because the constraint that
decided it is not obvious:

**Every Arabic voice on ElevenLabs is classed `professional`, and a free plan
cannot reach any of them through the API.** All thirty voices on the account
were tested one at a time: the 21 `premade` voices work and are all English; the
9 `professional` ones return 402, and that set contains every Arabic voice —
Habibah, Fatima, Nadia, Farida, Leila, Laloosh — plus the one child-cartoon
voice. Adding them to the account library does not help. Voice Design, which
could have generated a child's Arabic voice from a description, returns 403 on a
free plan. Four models were tried; the restriction is the subscription, not the
model.

So Matilda speaks Arabic through the multilingual model, with an accent. That is
a real trade and the owner made it with the samples in hand.

`--provider edge` re-records the whole bank with `ar-LB-LaylaNeural` — a native
Arabic voice, free, keyless, no licence restriction, plainer delivery. It exists
so anyone cloning this repository can rebuild the audio with no account at all,
and as the fallback if the ElevenLabs terms stop suiting the project.

### Shaping the voice

The shipped voice is not the recording as it arrived. Every clip is passed
through one ffmpeg filter on the way out:

```
pitch x1.12, speed x0.94
asetrate → aresample → atempo
```

`asetrate` raises the pitch **and the formants together**, which is a shorter
vocal tract — physically what a *smaller* speaker is — and `atempo` puts the
duration back and adds the slowdown. Chosen by ear from a ladder of eight, kept
in `assets-source/foufou-greeting/`.

The slowdown matters as much as the pitch. Anyone addressing a small child slows
down, and the ear reads that as warmth rather than sluggishness; `06_slow_only`
in that folder is slowdown with no pitch change at all, and it is closer to
childlike than `07_pitch_only` is.

**Raw recordings are kept**, in `assets-source/voice-raw/`, and the two stages
have separate filenames: the raw hash covers provider, voice and text, while the
shipped hash also covers the pitch and speed. So adjusting how the voice is
shaped re-filters 123 clips locally and buys nothing — which matters, because
re-recording them is a third of a free month's quota and shaping is exactly the
part that gets adjusted by ear over and over.

### Saying the genie's name

`فوفو` is hard for a speech engine: two long vowels in a row and it swallows
one. Fixed in the text rather than the audio — the greeting is written

```
مرحباً! أنا، فوفو، ماذا تريدني أن أرسم لك؟
```

The commas make the engine slow down around the name and separate it from what
follows. Chosen by ear against tashkeel (`فُوفُو`), an ellipsis pause, splitting
into two words, elongation (`فوو فوو`), and putting the name first.

The commas change what is **shown** as well as what is said. That was
acceptable for one greeting; it stopped being acceptable once every line needed
treatment, which is what `src/audio/pronounce.ts` is for — see below. The rule
for فوفو now lives there with the vowels written in around it.

### Writing the short vowels in

Arabic omits short vowels, so a speech engine has to guess the case ending of
every word, and it guesses from statistics rather than grammar. Reported from
the English mode: «هذا حرف A» came out as *hadha harfi A*, a kasra where the
possessive calls for a damma. The same guess is wrong somewhere in nearly every
line.

No rule recovers the vowels — the ending depends on the word's job in the
sentence, which is exactly what the writing leaves out. «حرف» is *ḥarfu* after
«هذا», *ḥarfa* after «سأرسم لك», and *ḥarfin* before «في»: one word, three
endings, decided by the phrase around it and nothing else. So they are written
down, in `pronounce()`, as phrase rules over the fixed fragments and word rules
over the closed vocabulary. Anything in neither list passes through untouched,
which is the honest behaviour for the lines the model invents at runtime.

**Only the audio changes.** `guide:line` still carries the plain text, because
that is what a child reads in a book. The diacritics exist to tell the engine
what to say.

The recorder and the player must agree exactly: `bake-voice.mjs` keys the
manifest by `pronounce(line)` and `SpeechVoice` looks a clip up by the same
function's output. `clipKeys()` is the single definition of that rule, and it
also names the plain text as a fallback — so a bank recorded before a
pronunciation changed keeps playing rather than going silent while the
re-record waits on quota.

### Making a voice sound childish

Two techniques were tried on the native voice. The distinction matters and is
easy to get wrong:

- **Pitch alone** — raise the fundamental, keep the formants. This is "the same
  adult speaking higher", and at any useful amount it is audible as a trick.
- **Pitch and formants together** — `asetrate` up, then `atempo` back down to
  the original duration. A shorter vocal tract at the same speaking rate, which
  is physically what a *smaller person* is. This is the one that works.

`assets-source/voice-samples/K1_*` and `K3_*` hold the ladder (6/10/14/18 %,
with and without a slight slowdown). It is pure ffmpeg post-processing, so it
applies to any provider's output and could be added to the bake step as one
filter pass. Not enabled — the shipped voice is unmodified.

### Keys

`ELEVENLABS_API_KEY` is read from the **build shell**, by the bake tool, and
nowhere else:

```bash
ELEVENLABS_API_KEY=sk_... npm run bake:voice
```

Because recording happens at build time rather than run time, this key never
touches the browser, the server, or the bundle — it lives in one terminal for
one command. It is not a `VITE_` variable and must never become one.

A free plan gives 10,000 characters a month; the bank is 3,319, so a full bake
plus one re-bake fits. The free plan does **not** grant commercial use — publishing
the game needs a paid plan or the `edge` provider.

### Pronouncing the diacritics

Arabic TTS guesses vowels from context and gets them wrong. Fully vocalised text
removes the guessing, and it is what a child learning to read should see on
screen anyway — one change, two benefits. The phrase bank is **not** vocalised
yet; doing so means rewriting the lines, re-baking the clips, and adding a
tashkeel rule to the system prompt in `api/guide.js` so harvested lines arrive
vocalised rather than being marked up afterwards.


## Pipeline

```
microphone → SpeechRecognizer → transcript (Arabic text)
           → VoiceManager     → emits `voice:result`
           → CommandParser    → GameCommand
```

The recognizer **never** touches an animal or an animation. Its only output is
text plus a confidence value.

## The contract

`src/voice/SpeechRecognizer.ts`:

```ts
interface SpeechRecognizer extends Disposable {
  readonly isSupported: boolean;
  readonly isListening: boolean;
  readonly locale: string;
  start(): void;
  stop(): void;
  onResult(handler: (r: SpeechResult) => void): Disposable;
  onError(handler: (e: SpeechError) => void): Disposable;
  onStateChange(handler: (listening: boolean) => void): Disposable;
}
```

## Replacing the provider

1. Implement `SpeechRecognizer` (e.g. `AzureSpeechRecognizer`, `WhisperRecognizer`).
2. Construct it in `App` instead of `WebSpeechRecognizer`.

Nothing else changes — not the parser, not the executor, not the UI. Tests inject
a `FakeSpeechRecognizer` to drive the entire command pipeline without a microphone.

## Browser reality (phase 7 notes)

- Chrome on Android exposes `webkitSpeechRecognition`; the unprefixed name is the
  standard. `hasSpeechRecognition()` already checks both.
- Recognition is server-backed in Chrome: it needs a network connection.
- Sessions end on their own after a pause. `gameConfig.voice.autoRestart` restarts
  them, guarded against restart storms.
- Locale defaults to `ar-SA` (`gameConfig.voice.locale`). Dialect coverage varies;
  the local parser normalizes common spelling variants (see [COMMANDS.md](COMMANDS.md)).
- Confidence is **not** thresholded. `gameConfig.voice.minConfidence` existed and
  was documented here for the whole life of the project; nothing ever read it.
  Android reports a confidence of 0 for most Arabic results, so a threshold would
  have refused almost every correct answer. Both the field and this claim are
  gone. What actually decides is the matcher — see [COMMANDS.md](COMMANDS.md).

## Which recogniser listens, and who decides

Two engines ship, and the adult picks between them on the start page
(`voice/hearingPreference.ts`, `MenuScreen.buildHearing`):

| | «التعرّف المحلي» | «التعرّف السحابي» |
| --- | --- | --- |
| Engine | Web Speech API (Chrome's own service) | ElevenLabs Scribe |
| Cost | none — no key, no quota | a key, and credits per answer |
| Network | needed: Chrome sends the audio to Google | a round trip of about a second |
| Listening tone | on every utterance, unmutable by any web page | none |
| End of speech | the first pause | the end of the sentence |

**They are not better and worse, they are different trades**, and which one
wins depends on things the code cannot see: whether there is signal in this
room, how much of the month's quota is left, whether the chime is bearable
today. So it is a setting, not a heuristic. The local one is the default, for
cost: a link handed to anyone who asks should not bill its owner by the
sentence. Where it cannot work at all the game moves to the cloud on its own.

**It is read at startup, not watched.** `chooseRecognition` runs inside the tap
that opens a mode, so a change applies to the next mode opened — which is the
next thing the adult does anyway — and a mode cannot have the ground moved
under it mid-play.

**It sits on the page, not behind the settings drawer.** It spent a while in
the drawer on the reasoning that a child should not meet an engineering
control; it came back out when asked, «اريد ان يكون اختيار التعرف على الصوت
واضح في الصفحة». A setting nobody knows exists is not a setting, and this one
decides whether every single utterance in the game carries a listening tone.

The names and the two descriptions are the owner's own words, tidied and not
rewritten: «التعرّف المحلي · Web Speech API» and «التعرّف السحابي · ElevenLabs».
«المحلي» is their name for it and not a claim that nothing leaves the phone —
Chrome has Google's service read the audio — so a machine that cannot reach
Google is told so by the game itself.

## When speech is unavailable

Microphone denied, no network, or unsupported browser → the game stays fully
playable: the AR overlay shows command buttons that emit the same
`command:requested` events. Voice is an input method, never a hard dependency.

## Privacy

Audio is processed by the browser's speech service and never stored by the game.
Transcripts live only in memory, only for the current utterance.
