#!/usr/bin/env node
/**
 * Talks to the genie from a terminal, so its Arabic can be judged in seconds.
 *
 * The browser is the wrong place to iterate on a prompt: opening the game,
 * clicking into the studio and waiting for the dust costs half a minute per
 * sentence, and only ever shows you one. This runs the *real* proxy — the same
 * `api/guide.js` that a deployment uses, the same pinned system prompt — and
 * prints what comes back.
 *
 *   ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs
 *   ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs --turns 8
 *   ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs --harvest 3
 *
 * Every line is checked the way the game checks it, so a sentence that reads
 * beautifully but would be thrown away is reported as thrown away rather than
 * quietly printed. What you see here is what a child would get.
 */

import { writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { DRAWABLE_IDS, MODEL, handleGuide } from '../api/guide.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const ROOT = join(HERE, '..');

const argv = process.argv.slice(2);
const flag = (name, fallback) => {
  const at = argv.indexOf(name);
  return at >= 0 ? (argv[at + 1] ?? String(fallback)) : String(fallback);
};

if (!process.env.ANTHROPIC_API_KEY) {
  console.error(
    '\nANTHROPIC_API_KEY is not set.\n\n' +
      '  PowerShell:  $env:ANTHROPIC_API_KEY = "sk-ant-..."; node tools/guide-chat.mjs\n' +
      '  bash:        ANTHROPIC_API_KEY=sk-ant-... node tools/guide-chat.mjs\n\n' +
      'It is read from this process only. It must never go in .env, and never in\n' +
      'any VITE_ variable — those are inlined into the public bundle.\n',
  );
  process.exit(1);
}

/** Mirrors what the game keeps, so the model sees the same conversation. */
const history = [];

/** Mirrors `parseGuideTurn`, so a line that would be rejected shows as rejected. */
function check(turn, expectedDraw) {
  const problems = [];
  const line = typeof turn?.line === 'string' ? turn.line.trim() : '';

  if (!line) problems.push('no line at all — the turn is discarded');
  if (line.length > 140) problems.push(`line is ${line.length} characters, capped at 140`);
  if (/\p{C}/u.test(line)) problems.push('line carries control or direction-override characters');

  if (expectedDraw && turn?.draw !== expectedDraw) {
    problems.push(`draw is "${turn?.draw}", the child chose "${expectedDraw}"`);
  }
  if (turn?.draw && !DRAWABLE_IDS.includes(turn.draw)) {
    problems.push(`draw "${turn.draw}" is not something the game can draw — turn discarded`);
  }

  const offer = Array.isArray(turn?.offer) ? turn.offer : [];
  const unknown = offer.filter((id) => !DRAWABLE_IDS.includes(id));
  if (unknown.length) problems.push(`offer names ${unknown.join(', ')} — dropped`);
  if (!offer.length) problems.push('no offer — the previous buttons stay up');

  const expressions = ['happy', 'asking', 'excited', 'thinking'];
  if (turn?.expression && !expressions.includes(turn.expression)) {
    problems.push(`expression "${turn.expression}" is unknown — falls back to happy`);
  }

  return { line, problems, offer: offer.filter((id) => DRAWABLE_IDS.includes(id)) };
}

async function turn(request) {
  const started = Date.now();
  const result = await handleGuide({ ...request, history });
  const ms = Date.now() - started;

  if (result.status !== 200) {
    console.error(`  ✗ ${result.status} ${JSON.stringify(result.body)}`);
    return undefined;
  }

  const checked = check(result.body, request.choice);
  if (checked.line) history.push({ ...(request.choice ? { chose: request.choice } : {}), said: checked.line });
  if (history.length > 8) history.shift();

  return { ...checked, ms, raw: result.body };
}

function report(label, outcome) {
  if (!outcome) return;
  console.log(`\n  ${label}  ${outcome.ms} ms`);
  console.log(`  ${outcome.line}`);
  if (outcome.offer.length) console.log(`  ← ${outcome.offer.join('  ')}`);
  for (const problem of outcome.problems) console.log(`  ! ${problem}`);
}

/** A child plays for a few turns, picking whatever is put in front of them. */
async function session(turns) {
  console.log(`\nmodel: ${MODEL}\n${'─'.repeat(60)}`);

  const greeting = await turn({ kind: 'greet' });
  report('greet', greeting);
  let offer = greeting?.offer ?? ['alif'];

  for (let i = 0; i < turns; i++) {
    // Picks at random rather than always the first, so the offer is exercised
    // rather than one corner of it.
    const choice = offer[Math.floor(Math.random() * offer.length)] ?? 'alif';
    const answer = await turn({ kind: 'respond', choice });
    report(`chose ${choice}`, answer);
    if (answer?.offer.length) offer = answer.offer;
  }
  console.log(`\n${'─'.repeat(60)}\n`);
}

/**
 * Collects lines for the offline phrase bank.
 *
 * Runs a fresh conversation per pass so the greetings differ, and writes
 * everything to a file for a human to read and cut down. Nothing here decides
 * what is beautiful — that is the point of harvesting rather than caching.
 */
async function harvest(passes) {
  const collected = { greetings: [], letters: {}, shapes: {} };

  for (let pass = 0; pass < passes; pass++) {
    history.length = 0;
    process.stderr.write(`pass ${pass + 1}/${passes}`);

    const greeting = await turn({ kind: 'greet' });
    if (greeting?.line && !greeting.problems.length) collected.greetings.push(greeting.line);

    for (const id of DRAWABLE_IDS) {
      const answer = await turn({ kind: 'respond', choice: id });
      process.stderr.write('.');
      if (!answer?.line || answer.problems.length) continue;

      const bucket = DRAWABLE_IDS.indexOf(id) < 28 ? collected.letters : collected.shapes;
      (bucket[id] ??= []).push(answer.line);
    }
    process.stderr.write('\n');
  }

  mkdirSync(join(ROOT, 'assets-source'), { recursive: true });
  const out = join(ROOT, 'assets-source', 'harvested-lines.json');
  writeFileSync(out, JSON.stringify(collected, null, 2) + '\n', 'utf8');

  const total =
    collected.greetings.length +
    Object.values(collected.letters).flat().length +
    Object.values(collected.shapes).flat().length;
  console.log(`\n${total} usable lines → ${out}`);
  console.log('Read it, delete what is not beautiful, then run tools/bake-lines.mjs.');
}

const harvestAt = argv.indexOf('--harvest');
if (harvestAt >= 0) {
  await harvest(Number(argv[harvestAt + 1] ?? 2));
} else {
  await session(Number(flag('--turns', 5)));
}
