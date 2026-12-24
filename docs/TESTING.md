# Testing this, start to finish

For someone who has just been given access and wants to play it on a phone.
Fifteen minutes end to end, most of it `npm install`.

## 1. Get it running

```bash
git clone https://github.com/droidplay2013-stack/ar-voice-animale.git
cd ar-voice-animale
npm install
npm run dev:https
```

Use `dev:https`, not `dev`. WebXR and the microphone both need a secure context,
so a phone cannot use a plain `http://192.168.x.x` address at all. The command
prints an `https://<lan-ip>:5173` — open that on the phone, on the same Wi-Fi,
and accept the self-signed certificate warning once.

**Phone:** Android, Chrome 90+, with Google Play Services for AR installed. It
was built against a Xiaomi Redmi Note 10 Pro. iOS has no WebXR and will not run
the AR modes.

No keys are needed for any of this. See §4 for what keys would add.

## 2. What you should see

The start page lists five modes and one that is not built. In every AR mode:
point the camera at a floor or table, wait for the genie to appear, then talk to
him. He speaks Arabic from recorded clips — there is no robot voice anywhere.

| Mode | What to try |
|---|---|
| **ارسم لي** | Say «ارسم لي نجمة» (or قطة, شمس, قلب…). He draws it in the air. |
| **احزر الحرف العربي** | He shows a letter in dust; say its name. Right answer turns it solid. |
| **احزر الحرف الإنجليزي** | The same in English. |
| **العب مع الكلب** | Guess the letter ك, then the dog comes out. Say «اجلس», «قف», «صافحني», «تدحرج». |
| **ارقص مع فوفو** | Music and lights. |
| **المهمّات** | Marked «قريباً» on purpose — not built. |

After a correct answer, the shape stays and you can play with it by sound:
clap, whistle, blow at the phone, shout. Each does something different. Nothing
moves on to the next round until you press **التالي**, which is deliberate — the
playing-with-it part is half the point.

On the start page there is a switch for **how the game hears you**. Leave it on
the default; §4 explains the other half.

## 3. What is worth reporting

The useful reports are about the experience, not the code:

- He mishears you — say **what you said**, what the screen printed under
  «سمعتك», and which mode. The screen prints every transcript on purpose, so
  this is always answerable.
- He says something in bad or stilted Arabic, or mispronounces a word. Quote it.
  All his speech is pre-recorded, so a bad line is a bad recording, and naming
  the exact sentence is enough to find it.
- Something overlaps something else on screen, or you have to scroll to reach a
  control.
- The frame rate drops. There is an FPS readout in development builds.
- Anything that made a four-year-old lose interest. That outranks everything
  above.

### Already known — no need to report

- **المهمّات** does nothing. Not built.
- A `>500 kB chunk` warning during `npm run build`. Known, harmless.
- Some sliders in the development **الأحجام ⚙** panel do not affect the letter
  quiz. Known gap.
- A listening tone before and after you speak, on the default hearing engine.
  That tone is Android's, the page cannot mute it, and §4 is how it goes away.

## 4. The two optional keys

Neither is needed to test. Both are read from the **server's** environment and
never reach the browser — do not put either in any `VITE_*` variable, which Vite
inlines into the public bundle.

| Key | What it changes if set | Without it |
|---|---|---|
| `ELEVENLABS_API_KEY` | The game records its own audio and transcribes it, so no listening tone and a child may pause mid-sentence. | Android's recogniser: a tone each time, and a sentence is cut at the first pause. |
| `ANTHROPIC_API_KEY` | The genie answers things the local matcher could not place. | He falls back to scripted lines. Everything still works. |

Ask whoever gave you access for a key if you want to test either path; don't put
one in a file that is committed. `.env` is git-ignored for this reason — copy `.env.example` to
`.env` and fill it in there.

## 5. Before you push anything

```bash
npm run verify       # typecheck + 937 tests + production build
```

It must exit 0. The test suite guards things that are invisible when broken —
duplicate CSS selectors, undefined gradient references, recordings a line
claims to have — so a passing suite is worth more here than it looks.

[docs/ARCHITECTURE.md](ARCHITECTURE.md) is the way in to the code itself.
