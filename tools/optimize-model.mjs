/**
 * Build-time asset preparation. Run it once whenever a raw model is added:
 *
 *   node tools/optimize-model.mjs
 *
 * Reads the untouched download from `assets-source/` and writes a shipping copy
 * into `public/assets/`: textures resized and re-encoded to WebP, and the glTF
 * rewritten to point at them. The raw files are never modified, so the step is
 * repeatable and the original stays available for re-export.
 */
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

const JOBS = [
  {
    // Active dog: a 35.7 s performance containing sit, roll-over and shake-paw.
    label: 'Animated Dog (LasquetiSpice)',
    active: true,
    source: 'assets-source/animated_dog_sits_rolls_over_shake_paw',
    gltf: 'scene.gltf',
    target: 'public/assets/animals/dog',
    outputGltf: 'dog.gltf',
    textures: {
      'textures/material0_baseColor.png': { maxSize: 1024, quality: 85, alpha: false },
      'textures/material0_normal.png': { maxSize: 1024, quality: 92, alpha: false },
      // Roughness/metalness data is low-frequency; half resolution is invisible.
      'textures/material0_metallicRoughness.png': { maxSize: 512, quality: 80, alpha: false },
    },
  },
  {
    // Spare: fewer triangles, but no roll-over or shake-paw. Flip `active` to
    // swap models, re-run this tool, and update `modelPath` in config/animals.ts.
    label: 'Dog from Lamps',
    active: false,
    source: 'assets-source/dog_from_lamps',
    gltf: 'scene.gltf',
    target: 'public/assets/animals/dog-lamps',
    outputGltf: 'dog.gltf',
    // Per-texture policy: normal maps need higher quality than colour maps,
    // and the fur cards use alpha masking so their alpha channel must survive.
    textures: {
      'textures/Doggo_Base_baseColor.png': { maxSize: 1024, quality: 85, alpha: false },
      'textures/Doggo_Base_normal.png': { maxSize: 1024, quality: 92, alpha: false },
      'textures/Doggo_Fuzzies_baseColor.png': { maxSize: 512, quality: 88, alpha: true },
    },
  },
];

function formatBytes(bytes) {
  return `${(bytes / 1024).toFixed(0)} KB`;
}

for (const job of JOBS) {
  if (!job.active) {
    console.log(`\n${job.label} — skipped (active: false)`);
    continue;
  }
  const sourceDir = join(root, job.source);
  const targetDir = join(root, job.target);
  mkdirSync(join(targetDir, 'textures'), { recursive: true });

  const gltf = JSON.parse(readFileSync(join(sourceDir, job.gltf), 'utf8'));
  let before = 0;
  let after = 0;

  console.log(`\n${job.label}`);

  for (const image of gltf.images ?? []) {
    const policy = job.textures[image.uri];
    if (!policy) {
      copyFileSync(join(sourceDir, image.uri), join(targetDir, image.uri));
      continue;
    }

    const inputPath = join(sourceDir, image.uri);
    const outputUri = image.uri.replace(/\.(png|jpe?g)$/i, '.webp');
    const inputBytes = readFileSync(inputPath).byteLength;

    const pipeline = sharp(inputPath).resize({
      width: policy.maxSize,
      height: policy.maxSize,
      fit: 'inside',
      withoutEnlargement: true,
    });
    const output = await (policy.alpha
      ? pipeline.webp({ quality: policy.quality, alphaQuality: 100 })
      : pipeline.flatten({ background: '#000000' }).webp({ quality: policy.quality })
    ).toBuffer();

    writeFileSync(join(targetDir, outputUri), output);
    image.uri = outputUri;
    before += inputBytes;
    after += output.byteLength;
    console.log(`  ${image.uri.padEnd(38)} ${formatBytes(inputBytes)} -> ${formatBytes(output.byteLength)}`);
  }

  // The binary geometry buffer is already compact; copy it verbatim.
  for (const buffer of gltf.buffers ?? []) {
    if (!buffer.uri || buffer.uri.startsWith('data:')) continue;
    // Not `.bin`: download managers take any file with that ending away from
    // the page and hand back nothing. See `src/config/downloadManagers.test.ts`.
    const outputUri = job.outputGltf.replace(/\.gltf$/, '.geometry');
    copyFileSync(join(sourceDir, buffer.uri), join(targetDir, outputUri));
    before += readFileSync(join(sourceDir, buffer.uri)).byteLength;
    after += readFileSync(join(targetDir, outputUri)).byteLength;
    buffer.uri = outputUri;
  }

  writeFileSync(join(targetDir, job.outputGltf), JSON.stringify(gltf));
  copyFileSync(join(sourceDir, 'license.txt'), join(targetDir, 'LICENSE.txt'));

  console.log(`  total ${formatBytes(before)} -> ${formatBytes(after)}`);
}
