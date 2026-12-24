/** The little of an `AnalyserNode` this needs. */
interface Buffer {
  fftSize: number;
  getFloatTimeDomainData(into: Float32Array<ArrayBuffer>): void;
}

/**
 * The microphone as an unbroken ribbon, cut into windows of equal length.
 *
 * **An analyser only ever answers «what were the last few milliseconds?»**, and
 * asking it that once a frame leaves holes: a phone drawing thirty frames a
 * second and reading twenty-one milliseconds each time never hears the other
 * twelve. A tongue click lasts eight. The simulated board had the same fault
 * from the other side — its timer drifts on a busy page, so windows overlapped
 * or skipped.
 *
 * So the analyser is given a long memory, and this keeps its place in it by the
 * audio clock. Every sample is handed over once: none twice, none missed,
 * however unevenly it is asked.
 */
export class SampleTape {
  private readonly memory: Float32Array<ArrayBuffer>;
  /** Where the next window starts, in samples of the audio clock. */
  private at: number;

  constructor(
    private readonly source: Buffer,
    private readonly rate: number,
    /** The audio clock, in seconds. */
    private readonly clock: () => number,
    private readonly span: number,
  ) {
    this.memory = new Float32Array(source.fftSize);
    this.at = Math.round(clock() * rate);
  }

  /** Hands `take` every whole window recorded since the last call, in order. */
  drain(take: (window: Float32Array) => void): void {
    const head = Math.round(this.clock() * this.rate);
    // A tab that was asleep: what fell off the end of the memory is gone, and
    // hearing half a second of the past now would answer claps nobody just made.
    if (head - this.at > this.memory.length) this.at = head - this.span;
    if (head - this.at < this.span) return;

    this.source.getFloatTimeDomainData(this.memory);
    while (head - this.at >= this.span) {
      const from = this.memory.length - (head - this.at);
      take(this.memory.subarray(from, from + this.span));
      this.at += this.span;
    }
  }
}
