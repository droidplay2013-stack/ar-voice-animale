import { afterEach, describe, expect, it, vi } from 'vitest';
import { supportsImmersiveAR , describeVoiceBlocker, hasSpeechRecognition } from './Capabilities';

function installXR(isSessionSupported: unknown): void {
  Object.defineProperty(navigator, 'xr', { value: { isSessionSupported }, configurable: true });
}

describe('supportsImmersiveAR', () => {
  afterEach(() => {
    Reflect.deleteProperty(navigator, 'xr');
    vi.useRealTimers();
  });

  it('is false on a browser with no WebXR at all', async () => {
    await expect(supportsImmersiveAR(50)).resolves.toBe(false);
  });

  it('is true when the browser says so', async () => {
    installXR(async () => true);

    await expect(supportsImmersiveAR(50)).resolves.toBe(true);
  });

  it('is false when the browser throws instead of answering', async () => {
    installXR(() => {
      throw new Error('no device');
    });

    await expect(supportsImmersiveAR(50)).resolves.toBe(false);
  });

  it('gives up rather than hanging when the browser never answers', async () => {
    // Observed in real browsers: the promise is specified to resolve and simply
    // does not. The whole interface is built after this call, so an unanswered
    // promise is a permanently blank screen — the timeout is what turns a dead
    // page into a device that merely has no AR.
    installXR(() => new Promise(() => undefined));

    await expect(supportsImmersiveAR(30)).resolves.toBe(false);
  });
});


describe('whether the game can hear', () => {
  const insecureWindow = {
    SpeechRecognition: class {},
    isSecureContext: false,
  } as unknown as Window;
  const secureWindow = {
    webkitSpeechRecognition: class {},
    isSecureContext: true,
  } as unknown as Window;

  it('does not call an insecure page capable of listening', () => {
    // Chrome defines the constructor on an insecure origin too and only
    // refuses when you try to start it. Reading the constructor therefore
    // reported a working microphone on `http://192.168.x.x`, the status card
    // showed a tick, and every spoken answer was ignored with nothing
    // anywhere explaining why. `navigator.mediaDevices` is not even defined
    // there, so the shout and the clap died the same death.
    expect(hasSpeechRecognition(insecureWindow)).toBe(false);
    expect(hasSpeechRecognition(secureWindow)).toBe(true);
  });

  it('says https is what is missing, not that the microphone is broken', () => {
    const caps = {
      webgl: true,
      webxr: true,
      immersiveAR: true,
      speechRecognition: false,
      webAudio: true,
      secureContext: false,
      touch: true,
    };

    // A cross says something is wrong. It does not say the page has to be
    // opened over https, which is the one thing that would fix it — and a
    // parent told only that the microphone does not work goes looking in their
    // phone's settings instead of the address bar.
    expect(describeVoiceBlocker(caps)).toContain('https');
  });

  it('is silent about a page that can hear perfectly well', () => {
    expect(
      describeVoiceBlocker({
        webgl: true,
        webxr: true,
        immersiveAR: true,
        speechRecognition: true,
        webAudio: true,
        secureContext: true,
        touch: true,
      }),
    ).toBeUndefined();
  });
});
