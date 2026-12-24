# Putting it on a free server

So someone can open a link on their phone and play, with nothing to install.

**Vercel's free tier, and the reason is `api/`.** The game is a static bundle
plus two tiny Node functions — `api/guide.js` (the genie's mind) and
`api/listen.js` (hearing without the Android tone). Vercel's convention for
serverless functions is a root `api/` directory holding Node handlers exported
as `export default async function handler(req, res)`, which is exactly what
those two files already are, deliberately: *"it runs as a serverless function
anywhere that speaks Node 20."* Nothing needs adapting.

GitHub Pages is simpler and free as well, but it serves static files only. Both
functions would be gone, which means the listening tone comes back and the
genie falls back to scripted lines — the two things most worth testing.

## The steps

Someone with the account has to do these; they involve a login.

1. **Rotate the ElevenLabs key first** if it has ever been pasted anywhere, and
   use the new one below.

2. On [vercel.com](https://vercel.com) sign in with the GitHub account that owns
   the repository, then **Add New → Project** and pick `ar-voice-animale`. A
   private repository is fine.

3. Vercel detects Vite on its own: build `npm run build`, output `dist`, and
   Node from `engines` in `package.json` (≥20). Leave all of it alone.

4. Before the first deploy, open **Environment Variables** and add:

   | Name | Value | Why |
   |---|---|---|
   | `ELEVENLABS_API_KEY` | the new key | Hearing with no tone, and no sentence cut at the first pause. |
   | `ELEVENLABS_API_KEY_BACKUP` | a key from a second account, if there is one | Taken up by itself when the first runs out of credit. |
   | `ANTHROPIC_API_KEY` | a Console key, if there is one | The genie answers what the local matcher could not place. Without it he uses scripted lines and everything still works. |

   All are server-side. **Never give any of them a `VITE_` prefix** — Vite inlines
   every `VITE_*` variable into the public JavaScript, so that would publish the
   key to anyone who opens the page.

5. **Deploy.** A few minutes, then a `https://<name>.vercel.app` link. HTTPS is
   automatic, which WebXR and the microphone both require.

Every later `git push` to `main` redeploys by itself.

## Checking it worked

Open the link on an Android phone in Chrome and look at the device report at the
bottom of the start page. Then:

- `https://<name>.vercel.app/api/listen` in a browser should answer
  `{"ready":true}`. `false` means the key is missing, wrong, or out of credit —
  and the game then quietly keeps Android's recogniser, so a `false` here is the
  only way to tell.
- In a mode, say something. If «سمعتك» prints what you said with no tone before
  or after it, the ElevenLabs path is live.

## What the link is, and is not

The URL is **public to anyone who has it**. It is not listed anywhere and search
engines will not find it unless it is linked from a page they crawl, but there
is no password: Vercel's own password protection is a paid feature, and the free
alternative asks visitors to log in to Vercel, which a tester will not have.

So treat the link as shared with everyone it is sent to, onward, forever. In
particular, the music loops in `public/music/` arrived with the Sonic Floor port
with no licence information at all (see [ASSETS.md](ASSETS.md#music-party-mode)),
and publishing them distributes them. That is a known, accepted risk for a
testing link, not a settled question.

## Taking it down

Vercel's dashboard → the project → **Settings → Delete Project**. The link stops
working immediately. The repository is untouched.
