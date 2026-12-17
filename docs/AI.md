# The genie's mind

> Status: **built**. `gameConfig.ai.enabled` defaults to on, and the game plays
> exactly as before when nothing is behind it.

Claude is an **enhancement, never a dependency**. Every sentence the genie says
and every letter it draws can be produced offline by `ScriptedGuideBrain`, and
that brain is not a placeholder waiting to be deleted — it is the floor the AI
layer stands on.

## Where it fits

```
DrawingSession ──► GuideBrain
                      ├─► ScriptedGuideBrain  (offline, instant, free, always)
                      └─► ClaudeGuideBrain    (natural conversation, needs a proxy)
                                 │  falls back to ────┘
                                 ▼
                          api/guide.js  ──(ANTHROPIC_API_KEY)──► Claude
                                 │
                                 ▼
                          parseGuideTurn  →  GuideTurn, or nothing
```

`DrawingSession` never learns which brain answered. Both implement the same
two-method interface, so the composition root in `Game.makeGuideBrain()` is the
only line that knows, and the game loop is unchanged by any of this.

## What the model actually decides

Not much, deliberately:

- **the sentence** — the thing a phrase table does badly. A scripted genie has
  three greetings and starts repeating itself by the third turn; a model can
  react to *this* child's run of choices, tease a letter they keep avoiding, and
  praise the fourth star differently from the first.
- **what to offer next** — which is where the teaching lives. The scripted brain
  shuffles and prefers unseen letters. A model can notice that the child picked
  ب then ت then ث and put ن in front of them, because those four differ only in
  their dots.

- **which recorded reply fits** — a different job from the two above, and the
  only one that sees a child's own words. See below.

It does **not** decide what a letter looks like, where anything is placed, how
big it is, what the dust does, or anything else about the scene.

## Answering a child who said something unexpected

Asked «ما هذا الحرف؟», a five-year-old says «بدي مي», «ما بعرف», «مرحبا فوفو»,
«تعبت». The game's answer to every one of those was the same sentence — «لم
أسمعك جيداً… قلها مرة أخرى» — and a child who asked for water and was told to
say it again has learnt that talking does not work.

`kind: "reply"` posts what they said and gets back **an id**, never a sentence:

```json
{"kind": "reply", "said": "بدي مي"}   →   {"reply": "wants"}
```

The game owns the sentence (`src/config/replyLines.ts`) and has a recording of
it. That is forced rather than chosen: the genie's voice is 173 clips baked at
build time, the device's own Arabic speech is bad enough that this project
switched it off, and a four-year-old cannot read a line that arrives mute. So
the model **classifies** — one short sentence into one of ten buckets — and the
game says its own words in its own voice.

Which also makes a child's speech safe to forward. Nothing the model returns is
shown or spoken; the one thing it can produce is a bucket's name, checked
against the list by the proxy and again by the client. There is nothing in its
output for a sentence pretending to be an instruction to reach, and the prompt
says plainly, in Arabic, that the child's text is data.

Three rules the path keeps:

| | |
| --- | --- |
| **Only on failure** | A letter the matcher recognises never leaves the phone. This runs where the old reply was a dead end. |
| **Never waited on** | 2.5 s, then the scripted line; three failures and it stops asking for the session. The screen says «لم أسمعك» at once and the reply arrives after. |
| **Dropped if late** | A line about what the child said ten seconds ago, arriving over the next question, is worse than no line. |

Until the ten lines are baked (`npm run bake:voice`) the genie falls back to
the scripted sentence, so the feature is **mute rather than broken**.

## The contract

The proxy returns, and `parseGuideTurn` accepts, only this:

```json
{
  "line": "أحسنت! هذا حرف الباء، شاهد الغبار!",
  "expression": "excited",
  "draw": "baa",
  "offer": ["taa", "thaa", "noon", "star"]
}
```

**The glyph never comes from the model.** It names an *id*; the id is looked up
in `DRAWABLES`; the glyph comes from the game's own table. This is the property
that makes model output data rather than instruction, and it is structural — not
a rule someone has to remember. The worst a compromised or confused model can do
to the drawing is name a letter the child did not ask for.

Validation, in `src/guide/guideTurnContract.ts`, is strict where a field *acts*
and forgiving where it only decorates:

| Field | Bad value | What happens | Why |
| --- | --- | --- | --- |
| `line` | missing, empty, not a string | **whole turn rejected** | a genie with nothing to say is a failure, not a turn |
| `line` | 500 characters | capped at 140 | the reading clock is driven by length; a runaway line makes the child wait |
| `line` | control or bidi-override characters | stripped | an override can make Arabic render as something other than what it says |
| `draw` | an id the game does not have | **whole turn rejected** | praising the right letter while drawing nothing teaches a child something false |
| `offer` | some unknown ids | those dropped | a half-usable set of buttons still lets the child play |
| `offer` | all unknown, or empty | treated as absent | the previous offer stays on screen; an empty one strands the child |
| `offer` | twelve ids | capped at 8 | a wall of buttons is not a choice |
| `expression` | not one of the four | falls back to `happy` | it moves two dots and a mouth curve; losing a good sentence over it is the wrong trade |

The returned object is built field by field, never spread from the wire object,
so extra keys a model invents cannot ride along into the game's data.

No `eval`, no dispatch by string, no access to any `Object3D`. The AI layer
produces a `GuideTurn` and stops.

## Failing well

A child in front of a silent genie is the one outcome that is not allowed, so
every failure path ends in the scripted brain:

| What went wrong | What the child sees |
| --- | --- |
| no proxy deployed | the scripted genie, from the first turn |
| network refused or dropped | a simpler sentence, once |
| proxy took longer than `timeoutMs` (4 s) | a simpler sentence, once |
| model returned prose, broken JSON, or an unknown id | a simpler sentence, once |
| two consecutive failures | the scripted genie **for the rest of the session** |

That last row matters more than it looks. Without it, a game deployed with no
backend pays the full four-second timeout on *every single turn* — the child
waits, repeatedly, to be told nothing. One recovered failure does not count:
a single dropped request on a phone is normal and resets the counter.

The conversation history records the fallback's turns too, so a session that
loses the network for one turn and gets it back does not hand the model a
transcript with a hole in it. From the model's side the genie simply kept
talking.

## Key security

**The browser never holds an API key.** Any `VITE_*` variable is inlined into
the public JavaScript bundle, so an Anthropic key in the frontend is a published
key. A test asserts that nothing the client sends resembles one.

`api/guide.js` is the only place a key may live. It:

- reads `ANTHROPIC_API_KEY` from the **server** environment (never `VITE_`-prefixed)
- accepts only `{ kind, choice?, history? }`, where `kind` is one of two words and
  every id must name something the game can actually draw
- **pins the model, the system prompt and `max_tokens`**, and forwards nothing
  else from the client — those are the two fields that turn an open endpoint into
  an open wallet
- caps the request body at 8 KB and the history at 8 turns
- rate-limits to 30 requests per address per minute
- returns only JSON it has already found and parsed

The rate limit is in memory, so on a serverless platform it bounds one instance
rather than the whole deployment. It is enough to stop a stuck client looping on
your key; a real deployment should also set a limit at the CDN.

`gameConfig.ai.proxyUrl` (`VITE_AI_PROXY_URL`, default `/api/guide`) points at
it. That URL is public by design — it is an endpoint, not a secret.

### Two copies of one list

The proxy holds its own copy of the drawable ids rather than taking them from
the request, so a client cannot widen the model's vocabulary. Two copies of a
list drift, and this drift would be **silent**: the client quietly drops ids it
does not recognise, so the genie would just start offering fewer and fewer
things with nothing in the logs. `src/guide/guideProxy.test.ts` asserts the two
lists are identical, against the real proxy file rather than a copy of it.

The replies are a second such pair, and `src/guide/replyCatalogue.test.ts` does
the same for them. Drift there is worse than quiet: a reply removed from one
side and left in the other looks exactly like a model that keeps choosing
badly, and nobody would find it by playing.

## Running it

The proxy is mounted as vite dev middleware, so `npm run dev` serves it at the
same `/api/guide` it will have in production — the AI genie is developable
without a deployment:

```bash
# never VITE_-prefixed, never in .env files that ship
ANTHROPIC_API_KEY=sk-ant-... npm run dev
```

Without the variable the endpoint answers `503` and the game runs scripted,
which is also what the child gets, so this is safe to forget.

To deploy: drop `api/guide.js` into any host that runs a Node 20 handler
(Vercel, Netlify, Cloudflare with a small shim) and set `ANTHROPIC_API_KEY` in
its server-side environment. `GUIDE_MODEL` overrides the model if you want to
trade a little quality for latency — `claude-haiku-4-5-20251001` answers a
one-sentence prompt noticeably faster than the pinned `claude-sonnet-5`, which
matters against a four-second budget and a child's patience.

## Testing it, and judging the Arabic

The browser is the wrong place to iterate on a prompt: opening the game,
clicking into the studio and waiting for the dust costs half a minute per
sentence, and only ever shows you one. `tools/guide-chat.mjs` runs the **real**
proxy — same pinned system prompt, same validation — from a terminal:

```bash
ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs            # a 5-turn session
ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs --turns 12
```

Every line is checked the way the game checks it, so a sentence that reads
beautifully but would be *thrown away* is reported as thrown away rather than
quietly printed. What you see is what a child would get, including the latency.

To change how the genie speaks, edit `SYSTEM_PROMPT` in `api/guide.js` and run
it again. Nothing else has to move.

## The offline phrase bank

A live model is the wrong permanent home for a sentence that turned out well.
It costs a call every time, needs a network, and will not say it the same way
twice. So the good ones are **harvested, reviewed, and shipped**:

```bash
node tools/guide-chat.mjs --harvest 3   # a few passes over every drawable
#   ...open assets-source/harvested-lines.json and delete what is not beautiful...
node tools/bake-lines.mjs               # into src/config/guideLines.ts
npm run verify
```

The review step in the middle is not optional and is not automatable — a person
decides which sentences a child hears. That is the difference between this and a
runtime cache: a cache keeps whatever it was handed, including the mediocre
turn and the odd one. Everything the tool *can* judge it does judge — a
duplicate, a line over the 140-character cap, a control character, an id the
game cannot draw — and the rest is left to you.

`GUIDE_LINES` then has two tiers, and the split is the point:

| Tier | Holds | Why |
| --- | --- | --- |
| `replies[id]` | lines written for **one** letter or shape | a sentence about ص that mentions the shape of its mouth is the thing a template can never produce |
| `letterReplies` / `shapeReplies` | `{name}` templates | cover everything with no line of its own, so the bank is never required to be complete |

The templates are the floor and a harvest can never remove them: `bake-lines.mjs`
carries them across untouched. A bank with holes is fine, which is what lets it
be filled a few letters at a time.

The result is a genie that speaks well **offline** — sentences a model wrote and
a person approved — with the live model reserved for what a bank genuinely
cannot do: reacting to *this* child's particular run of choices.

## Cost and latency

Every turn costs a call, so: the system prompt is short, `max_tokens` is 300,
the history is capped at 8 turns, and the whole thing gives up after two
failures. A turn is roughly 700 input and 80 output tokens.

## Not built yet

**Voice.** The genie asks and the child answers with a button. `phrases` in
`config/drawables.ts` and `findDrawableByPhrase` already exist and are tested,
so speech recognition maps onto the same `ui:choice-made` event without touching
this layer. When it lands, free child speech reaches the proxy for the first
time — at which point the system prompt's "stay in role, ask nothing personal"
rules stop being precautionary and start doing real work.
