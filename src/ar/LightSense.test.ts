import { describe, expect, it } from 'vitest';
import { EventBus } from '@/core/EventBus';
import { Logger, LogLevel, MemorySink } from '@/core/Logger';
import type { GameEvents } from '@/core/events/GameEvents';
import { LightSense } from './LightSense';

const silent = (): Logger => Logger.create(LogLevel.Silent, new MemorySink());

/** A session and frames that report whatever the test says the room is. */
function makeRoom() {
  const probe = {};
  const session = { requestLightProbe: () => Promise.resolve(probe) } as unknown as XRSession;
  let estimate: unknown = undefined;
  const frame = {
    getLightEstimate: () => estimate,
  } as unknown as XRFrame;

  return {
    session,
    frame,
    lit(intensity: number, direction?: { x: number; y: number; z: number }) {
      estimate = {
        primaryLightIntensity: { x: intensity, y: intensity, z: intensity },
        ...(direction ? { primaryLightDirection: direction } : {}),
      };
    },
  };
}

describe('reading the room light', () => {
  it('reports nothing at all where there is no light estimation', () => {
    const bus = new EventBus<GameEvents>();
    const seen: unknown[] = [];
    bus.on('ar:light-changed', (event) => seen.push(event));
    const sense = new LightSense(bus, silent());

    sense.start({} as unknown as XRSession);
    sense.read({ } as unknown as XRFrame);

    // Light estimation is an optional module most browsers do not ship.
    // Nothing waits on it and the scene keeps the lighting it was built with.
    expect(seen).toEqual([]);
    sense.dispose();
  });

  it('reports which way the light is coming from, not only how bright', () => {
    const bus = new EventBus<GameEvents>();
    const seen: GameEvents['ar:light-changed'][] = [];
    bus.on('ar:light-changed', (event) => seen.push(event));
    const sense = new LightSense(bus, silent());
    const room = makeRoom();

    sense.start(room.session);
    return Promise.resolve().then(() => {
      room.lit(1, { x: 0.6, y: 0.8, z: 0 });
      sense.read(room.frame);

      // The spec gives the direction alongside the intensity and it was going
      // unread, which is why every shadow sat directly under its object.
      expect(seen).toHaveLength(1);
      expect(seen[0]?.direction.x).toBeGreaterThan(0);
      sense.dispose();
    });
  });

  it('says nothing while the room holds still', () => {
    const bus = new EventBus<GameEvents>();
    let count = 0;
    bus.on('ar:light-changed', () => (count += 1));
    const sense = new LightSense(bus, silent());
    const room = makeRoom();

    sense.start(room.session);
    return Promise.resolve().then(() => {
      room.lit(1, { x: 0, y: 1, z: 0 });
      for (let i = 0; i < 120; i++) sense.read(room.frame);

      // The estimate jitters frame to frame as the camera's exposure hunts. A
      // light that flickers every frame is worse than one that is simply
      // wrong, and a shadow that moves every frame worse still.
      expect(count).toBe(1);
      sense.dispose();
    });
  });

  it('notices the light moving across the room', () => {
    const bus = new EventBus<GameEvents>();
    const seen: GameEvents['ar:light-changed'][] = [];
    bus.on('ar:light-changed', (event) => seen.push(event));
    const sense = new LightSense(bus, silent());
    const room = makeRoom();

    sense.start(room.session);
    return Promise.resolve().then(() => {
      room.lit(1, { x: -0.8, y: 0.6, z: 0 });
      sense.read(room.frame);
      room.lit(1, { x: 0.8, y: 0.6, z: 0 });
      for (let i = 0; i < 120; i++) sense.read(room.frame);

      // A child carrying the phone to the other side of a lamp is the one
      // case where the direction has to move, and the brightness need not.
      expect(seen.length).toBeGreaterThan(1);
      expect(seen.at(-1)?.direction.x).toBeGreaterThan(seen[0]?.direction.x ?? 0);
      sense.dispose();
    });
  });
});
