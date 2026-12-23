import { describe, expect, it } from 'vitest';
import { SpeechErrorCode } from '@/voice/SpeechRecognizer';
import { voiceTroubleLine } from './voiceTrouble';

/**
 * What the HUD says when asking out loud cannot work.
 *
 * The line between "say it" and "say nothing" is the whole of this: a code the
 * child can do something about is not a failure, and a code they cannot is not
 * a secret. Getting it wrong in either direction is what four rounds of a
 * reported fault were spent on.
 */
describe('voiceTroubleLine', () => {
  it('names the one failure that looks exactly like working', () => {
    // Chrome sends the audio to Google. A phone that cannot reach that service
    // hears perfectly and transcribes nothing, and nothing anywhere said so.
    expect(voiceTroubleLine(SpeechErrorCode.Network)).toBeTruthy();
  });

  it('does not blame the connection for a service it could not reach', () => {
    // **The line used to say the internet was down.** Somebody testing the
    // deployed game read it on a working connection and went looking at their
    // router: «يقول لا يصل الإنترنت مع أنه شابك إنترنت». Chrome's `network`
    // means it could not reach *Google's recognition service* — which is a
    // different thing, and happens on a connection that is otherwise fine.
    const line = voiceTroubleLine(SpeechErrorCode.Network) ?? '';
    expect(line).not.toMatch(/الإنترنت|الانترنت/);
    // And it names the one thing the reader can actually do about it.
    expect(line).toContain('الخادم');
  });

  it('names a refused microphone', () => {
    expect(voiceTroubleLine(SpeechErrorCode.PermissionDenied)).toBeTruthy();
  });

  it('names a browser that cannot hear at all', () => {
    expect(voiceTroubleLine(SpeechErrorCode.NotSupported)).toBeTruthy();
  });

  it("passes the browser's own word through when it has no name for it", () => {
    // `audio-capture` — another app holding the device — is the common one,
    // and no sentence invented here would say it as precisely.
    expect(voiceTroubleLine(SpeechErrorCode.Unknown, 'audio-capture')).toContain('audio-capture');
  });

  it('still says something when the browser gave no word', () => {
    expect(voiceTroubleLine(SpeechErrorCode.Unknown, '  ')).toBeTruthy();
  });

  it('says nothing about a quiet room', () => {
    // The budget already handles this, and the chip already goes to sleep.
    // A notice here would fire in the ordinary case.
    expect(voiceTroubleLine(SpeechErrorCode.NoSpeech)).toBeUndefined();
  });

  it('says nothing about a session the game ended itself', () => {
    // `aborted` happens every single time the genie opens its mouth.
    expect(voiceTroubleLine(SpeechErrorCode.Aborted)).toBeUndefined();
  });
});
