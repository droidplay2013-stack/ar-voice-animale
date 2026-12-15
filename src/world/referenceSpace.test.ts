import { describe, expect, it, vi } from 'vitest';
import { pickReferenceSpace } from './referenceSpace';

/** The smallest thing that answers `requestReferenceSpace` like a session does. */
function fakeSession(granted: readonly string[]): XRSession {
  return {
    requestReferenceSpace: vi.fn(async (type: string) => {
      if (!granted.includes(type)) {
        throw Object.assign(new Error(`${type} not supported`), { name: 'NotSupportedError' });
      }
      return {} as XRReferenceSpace;
    }),
  } as unknown as XRSession;
}

describe('pickReferenceSpace', () => {
  it('uses the real floor when the session offers one', async () => {
    const session = fakeSession(['viewer', 'local', 'local-floor']);

    await expect(pickReferenceSpace(session)).resolves.toBe('local-floor');
  });

  it('falls back to local rather than failing the whole session', async () => {
    // A session grants only `viewer` and `local` by itself. Asking three.js for
    // `local-floor` anyway rejects while the session is being bound — which
    // killed AR *after* the child had already allowed the camera.
    const session = fakeSession(['viewer', 'local']);

    await expect(pickReferenceSpace(session)).resolves.toBe('local');
  });

  it('asks the session rather than trusting what was requested', async () => {
    const session = fakeSession(['viewer', 'local']);

    await pickReferenceSpace(session);

    expect(session.requestReferenceSpace).toHaveBeenCalledWith('local-floor');
  });
});
