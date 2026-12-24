import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnimalSound } from '@/animals/Animal';
import { getAnimalDefinition } from './animals';

/**
 * **A program on the PC was taking the dog.**
 *
 * Internet Download Manager sits between the browser and the network and
 * claims every file whose name is on its list. The page is answered «204
 * Intercepted by the IDM Advanced Integration» with nothing in it — so
 * `dog.bin` never arrived, the scene stayed an empty table, and the three
 * barks, fetched as `.mp3`, were silent. Found on the machine the game is
 * written on, where a file asked for by name with `curl` came back whole and
 * the same file asked for by the page came back empty.
 *
 * It is a common program and the game is going to be shown on somebody else's
 * laptop. The bytes are unchanged; only the names are ones nothing claims.
 *
 * This covers what the game fetches **by code**. The genie's 158 lines and the
 * songs are `.mp3` and `.m4a` too, but an `<audio>` element plays those, and
 * that road is left alone — checked in the same browser.
 */

/** Its list as shipped, less the archives nobody would put in a game. */
const CLAIMED = [
  '3gp', '7z', 'aac', 'ace', 'aif', 'apk', 'avi', 'bin', 'exe', 'gz', 'img', 'iso', 'm4a', 'm4v',
  'mkv', 'mov', 'mp3', 'mp4', 'mpa', 'mpeg', 'mpg', 'msi', 'ogg', 'ogv', 'pdf', 'rar', 'tar', 'tif',
  'wav', 'wma', 'wmv', 'zip',
];

const ending = (path: string): string => path.split('.').pop()?.toLowerCase() ?? '';

describe('the files the game fetches for the dog', () => {
  const dog = getAnimalDefinition('dog');
  if (!dog) throw new Error('no dog');

  const folder = `public/${dog.modelPath}`.replace(/[^/]+$/, '');
  const model = JSON.parse(readFileSync(`public/${dog.modelPath}`, 'utf8')) as {
    buffers: { uri: string; byteLength: number }[];
    images: { uri: string }[];
  };
  const bark = dog.sounds?.[AnimalSound.Bark] ?? [];
  const barks = typeof bark === 'string' ? [bark] : bark;
  const files = [
    `public/${dog.modelPath}`,
    ...model.buffers.map(({ uri }) => folder + uri),
    ...model.images.map(({ uri }) => folder + uri),
    ...barks.map((path) => `public/${path}`),
  ];

  it('covers the model, its geometry, its textures and its barks', () => {
    // A list that quietly went empty would pass everything below.
    expect(files.length).toBeGreaterThanOrEqual(8);
  });

  for (const file of files) {
    it(`${file.split('/').pop()} is there, under a name nothing claims`, () => {
      expect(existsSync(file), `${file} is missing`).toBe(true);
      expect(CLAIMED, `a download manager takes «.${ending(file)}» away`).not.toContain(
        ending(file),
      );
    });
  }

  it('kept every byte of the geometry when it was renamed', () => {
    const [buffer] = model.buffers;
    expect(readFileSync(folder + buffer?.uri).byteLength).toBe(buffer?.byteLength);
  });
});
