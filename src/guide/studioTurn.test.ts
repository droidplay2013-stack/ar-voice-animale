import { describe, expect, it } from 'vitest';
import { studioNeedsTap } from './studioTurn';

describe('whose turn it is in the studio', () => {
  it('opens the first turn by itself, before anything has been drawn', () => {
    // Nothing has taught the child that the chip is a button yet, and a mode
    // that is silent until pressed is a mode that looks broken.
    expect(studioNeedsTap({ drewSomething: false, tapped: false, chimes: true })).toBe(false);
  });

  it('waits for a tap after a shape, when the ears chime', () => {
    expect(studioNeedsTap({ drewSomething: true, tapped: false, chimes: true })).toBe(true);
  });

  it('keeps listening after a shape when the ears are silent', () => {
    // The reported fault: «اضغط للتكلم لا اريدها ان تتفعل طالما لا يوجد
    // طنطنة». There is no tone to save, so the hold saves nothing and costs a
    // press.
    expect(studioNeedsTap({ drewSomething: true, tapped: false, chimes: false })).toBe(false);
  });

  it('spends the tap when one has been taken', () => {
    expect(studioNeedsTap({ drewSomething: true, tapped: true, chimes: true })).toBe(false);
  });
});
