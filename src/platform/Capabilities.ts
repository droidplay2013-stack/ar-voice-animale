/**
 * Feature detection, done once at boot.
 *
 * Nothing else in the codebase is allowed to sniff `navigator`; subsystems read
 * this record so unsupported devices degrade with a clear message instead of
 * throwing somewhere deep in a manager.
 */
export interface DeviceCapabilities {
  readonly webgl: boolean;
  readonly webxr: boolean;
  /** `navigator.xr.isSessionSupported('immersive-ar')` — the real gate for AR. */
  readonly immersiveAR: boolean;
  readonly speechRecognition: boolean;
  readonly webAudio: boolean;
  readonly secureContext: boolean;
  readonly touch: boolean;
}

interface SpeechCapableWindow {
  SpeechRecognition?: unknown;
  webkitSpeechRecognition?: unknown;
  AudioContext?: unknown;
  webkitAudioContext?: unknown;
}

function hasWebGL(): boolean {
  try {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('webgl2') ?? canvas.getContext('webgl');
    // Handed straight back: a page may only hold a few, and this one draws nothing.
    (context as WebGLRenderingContext | null)?.getExtension?.('WEBGL_lose_context')?.loseContext();
    return Boolean(context);
  } catch {
    return false;
  }
}

/** Chrome on Android exposes `webkitSpeechRecognition`; the unprefixed name is the standard. */
export function hasSpeechRecognition(win: Window = window): boolean {
  const w = win as unknown as SpeechCapableWindow;
  if (!(w.SpeechRecognition ?? w.webkitSpeechRecognition)) return false;
  // **The constructor existing is not the capability.** Chrome defines it on
  // an insecure origin too, and only refuses when you try to start it — so
  // this reported a working microphone on `http://192.168.x.x`, the status
  // card showed a tick, and every spoken answer was then ignored with no
  // explanation anywhere. `navigator.mediaDevices` is not even defined there,
  // so the shout and the clap die the same death.
  return win.isSecureContext;
}

/**
 * Short Arabic explanation of why the game cannot hear, or `undefined`.
 *
 * Separate from `describeArBlocker` because the two fail independently and a
 * child can have one without the other: the 3D preview runs anywhere, and the
 * microphone needs the secure origin that preview does not.
 */
export function describeVoiceBlocker(caps: DeviceCapabilities): string | undefined {
  if (!caps.secureContext) {
    return 'الميكروفون يحتاج رابطاً آمناً — افتح اللعبة عبر https.';
  }
  if (!caps.speechRecognition) return 'هذا المتصفح لا يدعم التعرّف على الكلام.';
  return undefined;
}

export function hasWebAudio(win: Window = window): boolean {
  const w = win as unknown as SpeechCapableWindow;
  return Boolean(w.AudioContext ?? w.webkitAudioContext);
}

/**
 * How long to wait for the browser to say whether it can do AR.
 *
 * `isSessionSupported` is specified to resolve, but some browsers simply never
 * answer — and the whole interface is built after this call, so an unanswered
 * promise is a permanently blank screen. Assuming "no" after a moment costs a
 * capable device nothing and rescues a broken one entirely.
 */
const SUPPORT_TIMEOUT_MS = 1500;

/**
 * Whether the browser can open an `immersive-ar` session.
 *
 * Never rejects and never hangs: anything other than a clear yes is a no.
 */
export async function supportsImmersiveAR(timeoutMs = SUPPORT_TIMEOUT_MS): Promise<boolean> {
  const xr = typeof navigator !== 'undefined' ? navigator.xr : undefined;
  if (!xr) return false;

  let timer: ReturnType<typeof setTimeout> | undefined;
  const answered = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => resolve(false), timeoutMs);
  });

  try {
    return await Promise.race([
      // Some browsers throw instead of resolving false; treat as unsupported.
      Promise.resolve(xr.isSessionSupported('immersive-ar')).catch(() => false),
      answered,
    ]);
  } catch {
    return false;
  } finally {
    if (timer !== undefined) clearTimeout(timer);
  }
}

export async function detectCapabilities(): Promise<DeviceCapabilities> {
  const webxr = typeof navigator !== 'undefined' && 'xr' in navigator;
  const immersiveAR = webxr ? await supportsImmersiveAR() : false;

  return Object.freeze({
    webgl: hasWebGL(),
    webxr,
    immersiveAR,
    speechRecognition: hasSpeechRecognition(),
    webAudio: hasWebAudio(),
    secureContext: typeof window !== 'undefined' && window.isSecureContext,
    touch: typeof navigator !== 'undefined' && navigator.maxTouchPoints > 0,
  });
}

/** Short Arabic explanation of why AR cannot start, or `undefined` when it can. */
export function describeArBlocker(caps: DeviceCapabilities): string | undefined {
  if (!caps.webgl) return 'متصفحك لا يدعم الرسوم ثلاثية الأبعاد.';
  if (!caps.secureContext) return 'يجب فتح اللعبة عبر رابط آمن (https).';
  if (!caps.webxr) return 'متصفحك لا يدعم الواقع المعزز. جرّب Chrome على أندرويد.';
  if (!caps.immersiveAR) return 'هذا الجهاز لا يدعم الواقع المعزز.';
  return undefined;
}
