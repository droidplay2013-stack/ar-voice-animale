import { AnimalClip } from '@/animals/Animal';
import { CommandAction } from './Command';

/**
 * Which animation each spoken command asks for.
 *
 * A table rather than a switch, because the interesting fact about each row is
 * what is *missing* from it. `Come`, `Follow` and `Fetch` are journeys — the
 * dog has to walk somewhere and then stop — and walking is only the first half
 * of them. They are mapped to `Walk` here so the dog does something rather than
 * nothing, and the going-somewhere part is still ahead.
 *
 * `Bark` is deliberately absent: on this model it is a sound and a generated
 * jaw movement over whatever pose is held, not a timeline clip, and `playClip`
 * already knows that.
 */
export const CLIP_FOR_COMMAND: Readonly<Partial<Record<CommandAction, AnimalClip>>> =
  Object.freeze({
    [CommandAction.Sit]: AnimalClip.Sit,
    [CommandAction.Stand]: AnimalClip.Stand,
    [CommandAction.Stop]: AnimalClip.Idle,
    [CommandAction.Walk]: AnimalClip.Walk,
    [CommandAction.Run]: AnimalClip.Run,
    [CommandAction.Jump]: AnimalClip.Jump,
    [CommandAction.Dance]: AnimalClip.Dance,
    [CommandAction.Eat]: AnimalClip.Eat,
    [CommandAction.RollOver]: AnimalClip.RollOver,
    [CommandAction.Bark]: AnimalClip.Bark,
    // Journeys, standing in as a walk until there is somewhere to walk to.
    [CommandAction.Come]: AnimalClip.Walk,
    [CommandAction.Follow]: AnimalClip.Walk,
    [CommandAction.Fetch]: AnimalClip.Run,
  });
