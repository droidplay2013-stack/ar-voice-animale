import { afterEach, describe, expect, it, vi } from 'vitest';
import { isPhone, mustTakeTurns } from './sharesMicrophone';

const ANDROID = 'Mozilla/5.0 (Linux; Android 13; Redmi Note 10 Pro) Chrome/140.0 Mobile Safari/537.36';
const WINDOWS = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0 Safari/537.36';

describe('who can share a microphone', () => {
  afterEach(() => vi.restoreAllMocks());

  it('tells a phone from a laptop', () => {
    expect(isPhone(ANDROID)).toBe(true);
    expect(isPhone(WINDOWS)).toBe(false);
  });

  it('takes turns on a phone hearing through the browser, and nowhere else', () => {
    const agent = vi.spyOn(navigator, 'userAgent', 'get');
    agent.mockReturnValue(ANDROID);
    expect(mustTakeTurns({ chimes: true })).toBe(true);
    expect(mustTakeTurns({ chimes: false }), 'the server’s ears share it').toBe(false);
    agent.mockReturnValue(WINDOWS);
    expect(mustTakeTurns({ chimes: true })).toBe(false);
  });
});
