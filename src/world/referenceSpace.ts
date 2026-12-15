/**
 * Which floor an XR session will actually give us.
 *
 * `local-floor` is what makes placement trivial — the real floor is y = 0, so
 * an animal at y = 0 stands on it. But a session grants only `viewer` and
 * `local` by itself; `local-floor` has to be requested as a feature, and even
 * then the device may not offer it.
 *
 * Assuming it is the expensive mistake: three.js requests the configured
 * reference space while binding the session to the renderer, so a wrong guess
 * fails the whole bind — *after* the child has already allowed the camera, which
 * is the worst possible moment to discover it. Probing costs one throwaway
 * space and cannot be wrong.
 */
export async function pickReferenceSpace(session: XRSession): Promise<XRReferenceSpaceType> {
  try {
    await session.requestReferenceSpace('local-floor');
    return 'local-floor';
  } catch {
    return 'local';
  }
}
