import type { RoomSense } from './RoomSense';

/**
 * One microphone, two listeners, one at a time.
 *
 * **On a phone the dog heard either words or noises, never both.** Android will
 * not let the browser's own speech recognition and the noises hold the device
 * together, so with that engine chosen the noises were simply switched off, and
 * the screen sent the child back to the start page to pick the other one:
 * «المؤثرات في الكلب لماذا تطلب تفعيل التعرف السحابي ؟ اجعل الكلب يستجيب
 * للمؤثرات الموجودة سواء بالتعرف السحابي او الكروم».
 *
 * But that engine only listens after a press. The rest of the time nobody was
 * using the microphone at all. So the noises have it by default, a press lends
 * it to the words, and it comes back when the words are over.
 */
export class MicrophoneTurns {
  private talking = false;
  private toneUntil = 0;

  constructor(private readonly room: Pick<RoomSense, 'start' | 'release'>) {}

  /** The ears for words have just opened, or just closed, at `now` in ms. */
  wordsAreHeard(listening: boolean, now: number): void {
    if (listening) {
      this.talking = true;
      this.room.release();
      return;
    }
    if (!this.talking) return;
    this.talking = false;
    this.toneUntil = now + CLOSING_TONE_MS;
    this.open();
  }

  /**
   * Opens the room for noises, unless somebody is talking by the time it opens.
   *
   * Opening takes a few hundred milliseconds, and a press can land inside them.
   * `release()` has nothing to let go of yet at that moment, so without the
   * second look the device would arrive afterwards and be held against the
   * child who is speaking.
   */
  open(): Promise<boolean> {
    return this.room.start().then((open) => {
      if (open && this.talking) this.room.release();
      return open;
    });
  }

  /** Whether the phone may still be playing its «finished listening» tone. */
  hearsTheTone(now: number): boolean {
    return now < this.toneUntil;
  }
}

/**
 * How long after the words end the phone's own tone may still be sounding.
 *
 * Android chimes when it stops listening, and a chime is a pure high note: a
 * whistle, as far as the dog can tell, so he would come running every time.
 */
const CLOSING_TONE_MS = 900;
