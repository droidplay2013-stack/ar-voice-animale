import { describe, expect, it } from 'vitest';
import { studioNeedsTap } from './studioTurn';

describe('whose turn it is in the studio', () => {
  it('asks for a press on the very first turn too, when the ears chime', () => {
    // The first turn used to be free, traded against one tone on the reasoning
    // that nothing had taught the child the chip was a button yet. The trade is
    // off: the two ways of hearing are two systems now, and on the one that
    // chimes the whole point is that a tone only ever follows a press.
    expect(studioNeedsTap({ drewSomething: false, tapped: false, chimes: true })).toBe(true);
  });

  it('never asks for a press when the ears are silent', () => {
    for (const drewSomething of [false, true]) {
      expect(studioNeedsTap({ drewSomething, tapped: false, chimes: false })).toBe(false);
    }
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
