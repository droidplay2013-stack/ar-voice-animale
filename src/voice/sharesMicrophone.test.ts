import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPhone, noisesCanShareMicrophone } from './sharesMicrophone';

const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Redmi Note 10 Pro) Chrome/140.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36';

describe('who can share a microphone', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tells a phone from a laptop', () => {
    expect(isPhone(ANDROID)).toBe(true);
    expect(isPhone(WINDOWS)).toBe(false);
  });

  it('refuses on a phone hearing through the browser, and allows a laptop', () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get');
    agent.mockReturnValue(ANDROID);
    expect(noisesCanShareMicrophone()).toBe(false);
    agent.mockReturnValue(WINDOWS);
    expect(noisesCanShareMicrophone()).toBe(true);
  });
});
