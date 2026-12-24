# The letter quizzes

> Status: **built**. Two menu entries — **احزر الحرف أ** for Arabic and
> **الإنجليزية A** for English — over **one** loop.
>
> The menu shows each mode a letter rather than an emoji. 🔠 and 🔤 both draw a
> tiny grid of Latin characters that is unreadable at that size, and both say
> "English" about a mode that teaches Arabic.

## One loop, two alphabets

`LetterQuizSession` never learns which language it is teaching. The alphabet
arrives as data: a list of letters, each with a name, a word and a picture, plus
the five sentences the guide says.

Arabic and English differ in exactly those things and in nothing else, so
writing the Arabic mode as a second copy would have meant maintaining every rule
below **twice** — and the rules are the whole value here.

The one asymmetry is translation, which only English needs. Rather than give the
shared sentence an `{arabic}` slot that Arabic would always leave empty, English
folds the meaning into its *word*: `{word}` carries "Apple — تفاحة", and both
languages use the same template.

### Naming, not reading out

The guide praises the letter by its **name**, never its shape: «أحسنت! هذا حرف
جيم», not «حرف ج». A child learning ج is learning to call it "جيم", and a guide
that reads the drawing back is naming the picture rather than the letter — the
one thing the mode exists to teach.

The genie draws a letter in dust and the child names it. This is the studio's
loop turned around: there the child chooses and the genie draws, here the genie
draws first and the child has to **recall** what it is.

Recognition and recall are different skills. Recall is the harder and the more
valuable one — but only once recognition is there, which is why this is a
separate mode rather than a replacement for the studio.

## One turn

| Step | What is on the table | Why |
| --- | --- | --- |
| ask | the letter, **in dust only** | a half-legible letter is the question; making it crisp would be answering it |
| choose | four letters | |
| right | a burst of stars, and the stone appears | the letter finally sharp — the reward and the confirmation in one image |
| word | the stone **stays**, steps aside, and the picture joins it | the letter alone is not the lesson; "A is for apple" is — and both halves have to be on the table at once for that to be the sentence it says |
| wait | nothing, until the child asks for more | |

### Why it waits

The turn used to run on timers from end to end: celebrate for 2.6 seconds, show
the word for 4.2, then ask the next letter. That quietly made the shout and the
clap unusable. Both are guarded on there being a letter to act on, the letter
was being cleared to make room for the picture, and what was left was a pair of
buttons sitting on screen doing nothing for the whole time the word was up.

So the stone stays, and the quiz stops. A **التالي** button appears once the
word has been said and nothing happens until it is pressed. The seconds after
an answer are the only ones in the mode where a child has something of their
own to play with; a timer there takes the toys away, usually just as they work
out what the two buttons do.

### The dust goes round what it introduced

Once the picture is up the cloud stops swirling in place and circles it. A
cloud carrying on with its own business beside a new object reads as two things
sharing a table; a cloud going round it reads as one thing presenting the
other.

### Making the picture an object

Three attempts, and what each one taught:

**A flat quad with the emoji on it**, turned to face the camera. Legible, and
unmistakably a sticker — because it was one.

**The same quad with a fake surface normal** from the distance field. Better: it
had a lit rim and shaded edges. Still flat, and still flat *in the one way that
matters in AR* — moving the phone changed nothing about it. **Parallax is how an
eye decides that something is really there**, and a plane has none to give.

**An extrusion.** The silhouette is stacked into sixteen copies at increasing
distance behind the front face, building a real side out of the shape's own
outline. One `InstancedMesh`, so it is still a single draw call. Turn it and the
side comes into view; walk around it in AR and it foreshortens, because it is an
object rather than a picture of one.

It does not billboard. It faces the child and then **swings slowly past them and
back**, because the point of having built a side is that the side gets seen.

Two things that had to be got right:

- **Opaque, not transparent.** The layers must occlude each other or the stack
  is a smear, and alpha blending with depth writing off cannot do that. A hard
  `discard` with depth writing **on** can. Appearing is therefore done by scale
  rather than by fade — which reads better anyway: things arrive by growing.
- **The side samples inward.** Every layer shares one set of texture
  coordinates, so a side sampled straight through is built entirely from the
  silhouette's *edge* pixels — and an emoji's edge is its black outline. The
  first extrusion came out with a thick black wall for exactly that reason.
  Pulling the sample along the thickness gradient reaches the material behind
  the outline, so a blue fish gets a blue side and purple grapes get a purple
  one.

The front face keeps its shaped light, applied only near the edges where the
surface curves away — shading a whole face by its normal tints the emoji and
destroys the colours that carry the meaning. The whole thing is scaled by the AR
light estimate, so a dim room dims it.

### The earlier flat version, for the record

The first build of this was a flat quad with the emoji on it, turned to face the
camera. It was perfectly legible and it looked like a **sticker** — because that
is what it was. Three things gave it away, and each is now fixed:

| Tell | Fix |
| --- | --- |
| no thickness | the distance field is turned into a fake surface normal, so the shape has a moulded rim that catches light on one side and loses it on the other |
| nothing to do with the room | the shading is scaled by the AR light estimate, so a dim bedroom dims it |
| facing the camera exactly | it turns about the **vertical axis only**, so it stays upright and foreshortens as the child moves |

That last one matters more than it sounds. A billboard tracking all three axes
never leans and never foreshortens, which is how no physical thing behaves and
exactly how a screen overlay does.

The shading is kept **off the middle** and applied only near the edges, where
the shape curves away. Shading the whole surface by its normal tints the emoji
and destroys the colours that carry the meaning.

### The word is shown, not suggested

The word's picture is the emoji at full size in **its own colours**. Not dust,
and not a gemstone. (What draws it is now `GlyphHologram`; the argument below is
why it is a picture at all, and the hologram section further down is why it is
a projection rather than an object.)

The dust is wonderful for a letter *forming* and hopeless for a thing being
*named*. A child asked "what is this?" can read a cloud shaped like an E,
because they are matching an outline they already half know. A child told "this
is a house" and shown a cloud has nothing to match it against — they are meant
to be learning the word, and the picture has to carry it. The first build used
dust here and the apple came out as a coloured smudge.

A gemstone was the other option and is wrong for the opposite reason: `GlyphGem`
recolours everything into one mineral, which is right for a letter and wrong for
a red apple. Here the emoji's colours *are* the information.

Browsers draw colour emoji in colour whatever `fillStyle` says, so the existing
rasteriser already holds them and the quad only has to show it.

### One picture per letter

No two taught letters may show the same emoji, and a test enforces it. رمّان was
borrowing تفاحة's apple, because Unicode has no pomegranate — so a child met the
same picture for two different letters in a ten-letter set, in the one mode
whose entire claim is *this letter begins this thing*. ر teaches روبوت 🤖 now.

### The round starts over, it does not go random

Letters already asked are skipped until the set is exhausted, and then the set
is **cleared** rather than the pick falling through to "anything at all". The
fallback included the letter still on the table, so a child who answered ق could
be asked ق immediately — which reads as the game being broken, not as chance.

## Shouting and clapping, for real

The two buttons were always standing in for the child's own voice. Now
`audio/MicLevel` reads the room: shouting swells the letter, clapping makes it
jump, and both arrive on the same `audio:level` / `audio:beat` events the
buttons emit — so nothing downstream can tell which a child used, and the
buttons keep working for a device that will not give up a microphone.

**The three switches that had to be off.** A browser hands you a microphone
configured for a phone call, and every default destroys what is being measured:
*auto gain control* exists to make a quiet talker and a loud talker sound the
same, which is exactly the difference this reads; *noise suppression* is
trained to remove short non-speech sounds, and a clap is a short non-speech
sound; *echo cancellation* gates the input in ways that swallow a sudden shout.

**The peak has a floor.** Without one the running peak starts near silence, the
first breath becomes "as loud as this child gets", and the letter sits visibly
swollen before anybody has spoken. With it, ordinary room noise reads as
nothing and only a raised voice moves anything.

**A clap is a change, not a volume.** It must be several times louder than the
running average, with a short refractory gap — otherwise a noisy classroom has
the letter hopping continuously, and one clap counts as ten because it lasts
several frames.

### Blowing scatters the dust

The child blows at the phone and the cloud comes apart, then settles back when
they stop. Nothing is destroyed — the grains still know where they belong, so
letting go of the breath is enough to bring the letter back.

It is driven through the drift and wave the shader already applies, not by
moving anything: every grain wanders on its own seed, so the cloud breaks up
unevenly the way a real one would, and it costs two uniforms a frame where
re-sampling the cloud sixty times a second would cost everything.

Unlike the shout and the clap this works **during the question too**. Blowing
the dust about does not reveal the letter — if anything it hides it — so there
is nothing here to protect, and a child discovering they can blow the question
around is a child who has discovered the dust is real.

#### Every threshold is measured in multiples of the room

Automatic gain control is switched **off** for this microphone, deliberately:
it exists to flatten exactly the differences these effects read. The price is
that the raw signal from a handset is very quiet, and its scale is unknowable
from inside the page — two phones in the same room differ by about an order of
magnitude.

So every fixed threshold was a guess in a unit that varies by ten times
between devices. A snap did nothing at all on a real phone, and shouting
barely moved the letter, because the clap's loudness floor and the swell's
minimum peak were absolute numbers that a quiet microphone never reached.

They are now multiples of a learned noise floor, which makes them mean the
same thing on any device. The floor is a **decaying minimum**: it drops to any
quieter moment instantly and creeps up at most half again per second
otherwise. An envelope was tried first and is wrong from a cold start — the
estimate begins far below the truth and climbs so slowly that, for the first
half-minute, ordinary room tone measures as a shout.

One consequence worth knowing: a sound present from the very first frame and
never absent *is* the room, by any definition available from inside. A child
already shouting when the microphone opens will be heard as silence until they
stop once.

#### Three sounds, three physical tests

The microphone drives three different things, and for a while they ran into
each other: a clap is loud, the swell knew only loudness, so every clap gave a
jump *and* a lurch in size. Loudness cannot separate them because all three are
loud. What separates them is what they physically are.

| Sound | What it is | What it does |
| --- | --- | --- |
| «آآآ» | **voiced** — a pitch with a comb of harmonics behind it | swells the letter |
| a clap, or a finger snap | one unvoiced transient | makes it jump, and land with a squash |
| two clicks of the tongue | **two** sharp transients within half a second | spins it round twice, like a top |
| a whistle | **one pure tone**, high, with no family | dances it from side to side, changing colour |
| a blow | unvoiced noise that **lasts**, well above the room | tips it over and scatters the dust |

A whistle is the purest sound a person makes without an instrument, and that
is exactly what identifies it: one peak, with almost nothing either side. It
is not a voice, because a voice is a *comb* — a fundamental and a dozen
harmonics. It is not a strike, which may be bright but is spread across the whole top
end rather than gathered into one bin. And it is not breath, which has no tone
at all.

Two things had to be said explicitly for it. A whistle has no harmonic comb,
so the voicing test already calls it unvoiced — which meant it was unvoiced
*and* sustained, the definition of breath here, and whistling scattered the
dust instead of dancing the letter. And it needs a frequency floor: a fridge is
a pure low tone, and without one it would keep the letter dancing all
lesson.

Three questions, asked in order. **Is there a pitch?** separates the shout
from the other three. **Did it last?** separates the blow from the two bangs.
**Was it one sharp strike or two?** separates the clap from the tongue. A
finger snap used to be a third kind and could not be told from a clap on real
recordings, so it is one: see [HARDWARE.md](HARDWARE.md).

No two sounds share a movement: the whistle used to lift the letter, which beside
the clap's jump was the same thing twice. And none of them acts while the genie is
speaking, or in the first moments after the microphone opens: his own praise came
back through the speaker as a shout, a clap and a breath (`playersNoises.ts`).

The tongue spins the letter about its upright. It is the only
moment in the game where a child sees that the letter has a **back**: it is
fourteen quads stacked along its own depth and it is not a billboard, so it
keeps the heading the scene was placed at and spends the rest of its life face
on. Two clicks are crisp, deliberate and over in an instant, which is the right
gesture to ask a solid object to turn with.

One measurement decides the first split: is there a pitch in this frame?
`blowDetector` already answers it, so the swell asks for *voiced* sound, and
the clap and the blow both insist on the opposite. The second split is
duration: breath has to have lasted about a third of a second before it counts,
which is longer than any clap and shorter than any blow.

The analyser's own `smoothingTimeConstant` is set to **zero** for this. Its
default averages each bin with the previous frame's, four parts to one, which
smears a clap across the next quarter second of spectra — and makes every
judgement about *this* frame really a judgement about the one before it.

#### Telling a blow from a shout

Both are loud, so loudness decides nothing. What separates them is shape: a
voice is periodic, and a pitch is a spiky spectrum; a blow is turbulence, which
has no pitch and — being literally wind on the capsule — puts most of its
energy very low. `audio/blowDetector` asks both questions and a blow must pass
both: most of the energy below 320 Hz, and no bin standing over its immediate
neighbours.

**Only the pitch test decides.** There was a second gate — most of the energy
below 320 Hz — and on a real phone it was what stopped blowing working at all.
Handset microphones high-pass hard, somewhere between 100 and 300 Hz, to kill
handling noise, and that is exactly the part of a blow they remove. What
reaches the page is breath without its bottom end, which the gate then refused.
Dropping it costs almost nothing: the sounds it was keeping out — a hiss, a
«سسسس» — *are* breath, and the dust is happy to be scattered by one.

**Counted, not maxed.** The rule was that one bin standing over its neighbours
made it a voice. The power in a noise bin is exponentially distributed, so
across four hundred bins a stray outlier turns up about once a frame purely by
chance — and roughly half of all genuine breath was being rejected by it. A
pitch does not make one peak; it makes a comb of them. Three is the threshold.

**Against the median of the neighbours, not their mean.** A low voice spaces
its harmonics three or four bins apart, so a window wide enough to see past the
noise also contains the next two harmonics. Their mean is then so high that
nothing looks prominent, and every deep «أوووو» read as breath. The median of a
window holding a few tall bins is still a typical quiet one.

Two measures were tried and discarded before any of that, and both failures are
worth keeping:

- **Spectral flatness** — the geometric mean over the arithmetic one. The range
  from a harmonic down to the noise floor is six orders of magnitude, so the
  geometric mean collapses to near zero for *any* real input and the measure
  stops discriminating at all.
- **Peak over the whole-band average** — defeated by slope. Breath rolls off
  steadily, so its loudest bin always towers over the quiet ones beyond it, and
  plain wind scored as peaky as a voice.

Comparing each bin with the bins *either side of it* asks the same question and
is blind to slope, which is exactly the blindness wanted.

A wider guard band above the cutoff was also tried, on the reasoning that the
rolloff's shoulder might read as a peak. No case could be built where it
mattered — rough breath with nine decibels of bin-to-bin noise passes without
it — so it was removed rather than kept as untested caution.

**Where to see the numbers.** The development tuning panel carries a live
readout — `صوت 0.00 · نفخ 0.00`, four times a second — because when a child says
blowing does not work, the three explanations look identical from outside:
nothing reaching the page, reaching it too quietly, or reaching it and being
judged a voice. Those three numbers tell them apart in a second, and they are
what the thresholds here are set from.

### Nothing works at all over plain http

The first thing to check when the game cannot hear. A microphone — either
one — needs a **secure origin**, and `http://192.168.x.x:5173` is not one:

- `navigator.mediaDevices` is not merely refused there, it is **undefined**,
  so the shout, the clap and the snap die silently.
- `SpeechRecognition` is worse. Chrome *defines the constructor* on an
  insecure origin and only refuses when you start it — so the capability
  probe read it, reported a working microphone, and the menu showed a tick
  while every spoken answer was ignored.

`hasSpeechRecognition` now requires `isSecureContext`, and
`describeVoiceBlocker` says which of the three things is wrong — a different
URL, a different browser, or a tap on "allow". They need three different
responses from whoever is holding the phone, and they are indistinguishable
from the outside without being told apart.

Testing on a phone therefore means `npm run dev:https`, never `npm run dev`.

### Two users, one microphone, taking turns

**They cannot share it.** The browser's speech recogniser opens its own
capture, and on Android it returns nothing at all while another one is held.
This was learned twice, in both directions:

- Opening the effects' microphone only when the reward appeared meant calling
  `getUserMedia` on a timer, with no tap in flight — which Android refuses, and
  which inside an immersive session cannot even show a prompt. Clapping did
  nothing.
- Holding it open for the whole session fixed the clap and broke the answer:
  the recogniser had nothing to listen to.

So the stream is handed back and forth, **a phase at a time**. The recogniser
drove the handover for a while, on the reasoning that it already knows when a
question is open for an answer — and that was wrong in a way worth recording:
it stops and restarts for every single line the guide speaks, so the
microphone was being torn down and reopened several times a round. Acquiring
one takes a few hundred milliseconds on a phone, so it spent its life halfway
through opening or closing and almost never simply working. A phase changes
once a round.

**There is no handover any more.** The microphone is opened once, inside the
tap that opens the mode, and held for the whole session. The belief that the
two cannot share it came from a session where recognition failed while this
was held — and it had failed for an entirely different reason: the page was on
plain http, where `SpeechRecognition` is refused outright. Three rounds of
handover logic were written to solve a problem that did not exist, and each
one broke the effects in a new way, because a `getUserMedia` racing an
`abort()` does not fail — it returns a stream that reads silence.

Which effects may *act* is still decided by phase, in `publishRoomSound`.
That is a rule about the lesson, not about hardware, and it costs nothing to
get wrong.

The two faults below were real while the handover existed, and are recorded
because the shape of them recurs: **neither made the microphone look broken.**

**The recogniser lets go first, and the effects then wait.** Two separate
faults, both of which make the microphone *appear* to work while reading
silence:

- The phase handler emitted `guide:phase` before telling the recogniser to
  stop, so the effects asked for a device that was still held. On Android that
  call does not fail loudly — it hands back a stream that reads silence for its
  whole life. Every effect was dead for that reason and nothing said so.
- `abort()` returns well before the operating system has actually released the
  device, so even in the right order a request sent in the same tick gets the
  same dead stream. The acquisition now waits a quarter of a second first.

**The recognition session is not torn down when the guide speaks.** It used to
be, and that was why answering felt intermittent: the guide speaks the
*question*, so the recogniser was being stopped and restarted in the second
before the child answered, and anything said across the gap was lost — starting
a session takes long enough on a phone to swallow a whole word. The microphone
is now held through the line and only its *results* are ignored while the phone
is talking.

That is safe because of what the guide says in this phase: «ما هذا الحرف؟»,
and «لا، ليس هذا الحرف» after a wrong answer. Neither contains a letter's
*name*, so the game cannot answer itself. The lines that do name the letter —
the praise and the word — belong to phases where nothing is listening anyway.

Two smaller things fell out of the same bug. A request that arrives while
another is in flight now **waits for it** instead of being dropped — a dropped
one left the microphone shut for the rest of the round with nothing reporting
it. And the first acquisition happens inside the tap that opens the mode and
is handed straight back: its purpose is not to listen yet but to get the
permission granted and the audio context started while a gesture is in flight,
because neither can be had later.

What is **not** handed back is the `AudioContext`. It is built once, inside the
tap that opened the mode, and kept for the whole session. A context created
later starts suspended and cannot reliably be resumed, and an analyser on a
suspended context reads silence for ever — so `release()` stops the stream and
leaves the context running, and `start()` afterwards costs nothing but a new
stream against a permission already granted.

## Answering out loud

The child says the letter and the quiz takes it. The four buttons stay exactly
where they were — speaking is a **second** way to answer, never the only one,
because a browser without recognition, a refused microphone and a noisy room
are all ordinary and none of them may end the lesson.

Three pieces, and the split is the point:

| Piece | Knows about |
| --- | --- |
| `voice/WebSpeechRecognizer` | the browser's API, and nothing about letters |
| `quiz/hearLetter` | letters, and nothing about microphones — a pure function |
| `quiz/VoiceAnswering` | *when* a microphone may be open, which is neither of the above |

### When it listens

Three things have to be true at once: the quiz is waiting for an answer, the
guide has stopped talking, and the child has not already answered.

The middle one is the one that is easy to miss and fatal to get wrong. **The
guide's recorded voice comes out of the same phone the microphone is on**, and
it says the answer aloud — «أحسنت! هذا حرف جيم». A microphone left open hears
the game answer its own question, and the child never gets a turn. The `speak`
callback is wrapped so the microphone closes for exactly as long as the mouth
is moving.

The other two are the same mistake in different clothes: a microphone open
during the celebration hears the child cheering and spends it on the next
question.

### It never guesses

A phrase with no letter in it returns nothing, the guide says «لم أسمعك
جيداً… قلها مرة أخرى», and the microphone stays open. Two of the four named in
one breath — «جيم ولا سين؟» — is a child thinking aloud, and that is not an
answer either.

The alternative was to take the closest letter by spelling. That turns a
misheard word into a wrong answer the child never gave, and being marked wrong
for something you did not say is the one thing that stops a child answering out
loud at all.

Matching is restricted to the **four on offer**. The alphabet is full of names
that sound alike — «سين» and «شين», «دال» and «ذال» — and choosing between four
is far more accurate than choosing between ten. The buttons were already the
question; narrowing the field is free.

### What a child actually says

Not one word. «جيم», «ج», «حرف الجيم», «هذا جيم يا فوفو» are all the same
answer, and the engine adds its own spelling on top — diacritics, a hamza that
was never pronounced, «الجيم» for «جيم». `voice/spokenText` throws all of that
away before anything is compared. It is safe to throw away precisely because
the thing being matched is a closed set of a few dozen short words: no two
letter names collapse onto each other once the vowels are gone.

### The English mode listens in English

It used to listen in Arabic, on the reasoning that Arabic is the language of
the lesson and of the child. The reasoning was right about the lesson and
wrong about the answer: a child naming an English letter is saying an English
word — "jay", "bee" — and an Arabic engine asked to transliterate foreign
phonemes is guessing. It guessed wrong often enough that **J and B could not
be answered aloud at all**, and J and G both came back as «جي», which made
them indistinguishable whenever both were offered.

The guide still speaks Arabic throughout. Only the ear changes, and only in
this mode.

Each letter keeps its Arabic spellings beside its English ones. A phone whose
recogniser falls back to the system language still produces them, and a wrong
entry costs nothing where a missing one costs the whole letter.

**A one-character name is only looked for in a short utterance.** «a» is the
commonest word in English and «I» is a pronoun; hunting for bare letters
anywhere in a sentence made "I see a C" name A and C equally well, so it was
thrown away as ambiguous and the child was told they had not been heard. In a
sentence, the spelled-out name is what answers.

The Arabic mode is unchanged: it listens in Arabic, for letters whose names
are Arabic words.

### Android chimes on every start

The system plays its listening earcon each time a recognition session begins.
That is fine once; it was happening several times a question, because the
engine was configured for one session per utterance and restarted after each
one — including on the silences *inside the guide's own line*. From the
child's side: a notification-like tone they cannot explain, over the genie's
voice, arriving exactly as they are working out what to say.

Two changes, and the first reverses an earlier decision:

- **`continuous` is on.** It was off on the reasoning that Android treats a
  continuous session as a long dictation and grows less willing to return
  anything, so a short utterance and a fresh start is more accurate. All true,
  and it loses to a cost it did not account for. One session per question now,
  so one tone, at the moment it means something: the game is listening.
- **No new session while the phone is talking.** `setQuiet` defers the restart
  rather than stopping outright — stopping would hand the device back and cost
  two tones to get it again — and takes it the instant the room is quiet.

### Every reading, not only the first

The engine is asked for five readings of each utterance and the matcher works
down the list, taking the first that names one of the four.

This is safe here and would not be in a text box. A free-text consumer has to
take the top guess because it has no way to judge the rest; a matcher that
knows the answer is one of four letters can look past an ordinary word that
answers nothing. The right reading is often second for exactly that reason —
the engine's language model prefers a common word, and the common word is
never a letter's name.

### Android will not let the two share the microphone

Desktop Chrome will. Android Chrome will not, and the difference is the whole
story of this part of the code.

The handover was built, removed on contaminated evidence, and rebuilt. The
first sign that the two conflicted came from a session where recognition
failed while `getUserMedia` was held — but the page was on plain http then,
where `SpeechRecognition` is refused outright, so the sharing was never what
broke it. Removing the handover was reasonable and produced the decisive
test: with https working **the effects hear every clap and snap, which proves
`getUserMedia` has the device, and not one spoken answer gets through — on
the phone only.**

So they take turns, by phase. The effects only matter once there is a shape
to play with and recognition only matters while a question stands: the two
needs are disjoint in time, which is the only reason one device can serve
both.

What the detour bought is everything else on this path, because the handover
broke the effects three times before and each break is now closed:

- a request landing mid-acquisition **waits** rather than being dropped
- the recogniser is told to let go **before** the effects ask
- the ask then **waits a quarter second** for the device to actually come free
- the `AudioContext` is **never torn down**, only the stream — a context built
  outside a gesture starts suspended and reads silence for ever

The meter in the HUD disappears while the microphone is lent out. A flat bar
left on screen reads as a dead microphone rather than a lent one.

### When it still does not hear you

Five rounds were spent guessing at a phone nobody here can hold, and each
guess fixed something real while leaving the symptom in place. Three
explanations remain and they look identical from outside:

| What the log shows | What is wrong |
| --- | --- |
| nothing, or `not-allowed` | the engine is not running — permission, or the AR session holding the microphone |
| words, but not the ones said | the engine is mishearing; the fix is a `heard` entry |
| the right words | the matcher refused them; the fix is here |

So the development tuning panel keeps a log of everything the recogniser
produces — each partial, each settled phrase, each error code, and each time
it starts or stops listening. Reading it turns the next round into a fix
rather than a sixth guess.

### One utterance at a time

`continuous` is off. Android's implementation treats a continuous session as a
long dictation and grows steadily less willing to return anything; a short
utterance followed by a fresh start is both more accurate and how the engine is
meant to be used. The restart is invisible — the indicator does not blink
through it, because an indicator that blinked would tell the child to stop
talking several times a sentence.

### Not tested on a phone yet

Everything above is verified in a desktop browser against a stand-in
microphone, which proves the wiring and the rules and proves nothing about
Android. Two things need a real device: whether recognition works **inside an
immersive AR session** at all, and whether the permission prompt can be shown
once the page is fullscreen. Both fail safely — the buttons carry the mode —
but neither is confirmed.

## A wrong answer is told plainly, and never punished

The genie says «لا، ليس هذا الحرف. جرّب مرّة أخرى!» — and the dust shudders
sideways for half a second before redrawing.

It used to say «قريب! انظر مرة أخرى…», which never actually told the child
anything: a four-year-old hears *close!* as approval and presses the same
button again. Being told **no** is the lesson. What must not follow it is a
score, a red flash or a dead end.

The shake matters as much as the words. The child is looking at the letter, not
at the bubble, and half of them cannot read it anyway — a head-shake is the one
refusal that needs no language, and shaking the cloud puts it where they are
already looking. It is **not** a colour: red is the thing this mode has always
refused, because a child who is afraid of the buttons stops pressing them, and
a child who stops pressing learns nothing at all.

No counter and no score anywhere in the mode. The buttons stay up.

## Ten letters, not twenty-six

`ENGLISH_ALPHABET` holds all 26 with a word, a picture and a meaning each.
`ENGLISH_LETTERS` — what the quiz actually asks about — is the first ten.

A child meeting English letters for the first time learns a **short set well**
before a long set badly. Ten gives every letter several turns in a sitting, so
each is met again while it is still remembered; twenty-six means one turn each
and a tour of the alphabet rather than a lesson in it.

The first ten in order, deliberately: that is the block a child already half
knows from the alphabet song, and their words are the easiest to picture —
apple, ball, cat, dog, egg.

**To teach more**, raise `TAUGHT` in `config/english.ts`. The other sixteen are
written and waiting. The recording coverage test will then fail until their
lines are baked, which is the point: the alternative is a mode that silently
goes quiet for whichever letters nobody remembered.

## The wrong answers are not near-misses

Distractors are drawn from the whole taught set rather than from letters that
look like the answer. A quiz whose wrong answers are all near-misses tests
eyesight rather than whether anything was learned.

## What the genie says

Arabic, with the letter and the word necessarily in English — you cannot teach
"A is for Apple" without saying A and Apple. The Arabic meaning follows
immediately, so the child hears the letter in its own language and understands
it in theirs.

The recorded voice is Matilda, who is natively English, so `A` and `Apple` come
out with a correct English pronunciation. In this one mode that is an advantage
rather than the accent problem it is elsewhere.

## A bug worth remembering

`buildChoices` was written as `while (picked.size < 4)`. That spins **for ever**
the moment the random source returns the same number twice — which a seeded one
does by design and a real one does often enough to matter. It was found by a
test *hanging*, not by a test failing, which is the kind of failure that is easy
to mistake for a slow machine. The loop is now bounded and fills any shortfall
in order, so four buttons is guaranteed.

## The guide's mouth, and the child's hands

Both quizzes now carry what the studio already had, because they are the same
scene with a different question in it.

**The mouth moves with the voice.** The session is handed a `speak` callback
rather than speaking through the bus, so the mouth opens when the sound actually
starts and closes when it actually ends. Driving it from an estimate of the
line's length drifts badly against a recorded clip, and a mouth still moving
after the voice has stopped is more unsettling than one that never moved.

**Shouting and clapping work on the answer.** The same two buttons and the same
two events as the studio — `audio:level` and `audio:beat` — extracted into
`ui/effectsBar.ts` so all three screens share one copy of the pointer handling,
which is the part that is easy to get wrong.

They appear **only after the child has answered**. Letting them inflate the
*question* would hand a child a way to make a half-legible letter unmissable,
and the half-legibility is the question.

## Everything on the table is solid

The reward stone is extruded like the word's picture: a stack of copies behind
the front face, giving it a side that catches light and a silhouette that
foreshortens as the child moves. The bevel it already had recovers a *lit* edge
from a flat image and is most of what says "carved" — but not depth. Moving the
phone left the old stone unchanged, and in AR that is the tell.

One thing the picture did not have to worry about: the stone is **transparent**,
because it is glass, so it writes no depth and its layers blend in the order
they are drawn. Filled front-first, thirteen darker copies land over the bright
face and the letter turns to soot — which is exactly what the first build looked
like. The layer attribute therefore runs **1 to 0**, back to front, so the face
lands last.

## The word is a hologram the genie projects

Three attempts went into making the word's picture look like it belonged in the
room, and the first two lost the same argument.

A flat quad with an emoji on it reads as a **sticker**. Lighting it from a fake
surface normal made it a better-lit sticker. Extruding it into a stack of
fourteen layers should have fixed it — and the prototype settled the question
instead: **three renders from three angles came out identical**, because a shape
that always turns towards you never shows the depth you just paid for. The
layers were hidden exactly behind the face, every frame.

A hologram has no such argument to lose. It is *supposed* to be flat, glowing
and half-transparent, so there is no pretence for the eye to catch. Facing the
child from every angle is simply what a projection does. And additive light over
a camera image genuinely **is** light in the room, which is what "integrated
into AR" was asking for all along.

It also speaks the game's own language. Foufou is a creature of light carrying
magic dust; a glowing projection belongs to it in a way a lump of stone never
did. A faint pool of light sits underneath instead of a shadow — a hologram
casts none, but its light spills onto whatever it floats over, and *something*
under a hovering thing is what stops it looking pasted on.

### The rule it must not break

**No monochrome cyan.** The film-classic hologram is one colour, and one colour
would destroy the only thing this mode teaches: an apple is red, a leaf is
green. The treatment goes *over* the emoji's own colours — scan lines, flicker,
a chromatic split, a glowing rim — and the hues are left alone.

The scan lines are faint on purpose (0.1). Heavy banding is what makes a
hologram look like one in a film, and it is also what would take a letter away
from a five-year-old meeting it for the first time. Atmosphere loses to
legibility here.

### The creature moves

Each word carries a `motion`: a rabbit hops, a duck waddles, a fish swims, the
moon floats, and a house stays where it is. A house that bounces is a cartoon,
and the mode is teaching what a house *is*.

This is one picture being **moved**, not a picture being redrawn — the rabbit's
legs never change. That is the honest limit of animating an emoji, and it hides
better than it sounds: what says "alive" to an eye is weight and timing, not
detail. The hop carries a squash on landing, and without that squash the same
hop is a balloon on a string.

Real frame-by-frame animation would need an artist and an asset per word. This
needs neither, and works for every entry in both alphabets.
