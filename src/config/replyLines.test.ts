import { describe, expect, it } from 'vitest';
import { meansWrong, REPLY_LINES, type ReplyId } from './replyLines';

describe('what a wrong guess is told', () => {
  it('never says «لم أسمعك جيداً» to a child who guessed', () => {
    expect(meansWrong('unclear')).toBe(true);
    expect(meansWrong('notOnOffer')).toBe(true);
    expect(meansWrong('notALetter')).toBe(true);
  });

  it('still answers a child who was asking for something', () => {
    const kept = (Object.keys(REPLY_LINES) as ReplyId[]).filter((id) => !meansWrong(id));
    expect(kept).toEqual(expect.arrayContaining(['wants', 'tired', 'doesNotKnow', 'hello']));
  });
});
