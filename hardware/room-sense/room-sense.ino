/*
 * room-sense — an Arduino Uno and a KY-038 as the game's ears.
 *
 * Sends one line every 20 ms:
 *
 *     R <level> <zcr> <peak>
 *
 *   level  RMS of the window, 0..1023
 *   zcr    times the signal crossed its own midpoint in the window
 *   peak   largest deviation from the midpoint in the window, 0..1023
 *
 * ---------------------------------------------------------------------------
 * WHAT THIS SKETCH DELIBERATELY DOES NOT DO
 *
 * It does not decide anything. It never reports "a clap" or "a whistle", even
 * though it easily could, because a decision made here is a decision with no
 * tests: this is C on a board in a drawer, and the game's rule is that every
 * threshold gets deliberately broken to prove the test that guards it fails.
 * So the judgement lives in src/audio/boardReadings.ts, where a test can feed
 * it a made-up stream, and this file stays a sensor.
 *
 * The division also means the board is interchangeable. The same three numbers
 * from any board, over any transport, drive the same game.
 *
 * ---------------------------------------------------------------------------
 * WHY THESE THREE NUMBERS
 *
 * The phone's own microphone separates the four noises with an FFT, which an
 * ATmega328P cannot do at audio rates. These three carry the same information
 * in cruder form:
 *
 *   level + peak  A clap lasts a millisecond or two inside a 20 ms window, so
 *                 its peak towers over its own RMS. A shouted syllable fills
 *                 the window. That ratio is how the game tells a hit from
 *                 speech, and without it the first loud word fires a trick.
 *   zcr           How often the waveform crosses the middle stands in for
 *                 brightness: a finger snap's crack crosses far more often
 *                 than the body of two palms meeting. Its steadiness from one
 *                 window to the next stands in for pitch, which is what
 *                 separates a whistle (very nearly a sine, so its count barely
 *                 moves) from a blow (turbulence, so it wanders).
 *
 * ---------------------------------------------------------------------------
 * WIRING
 *
 *   KY-038  +    ->  5V
 *   KY-038  G    ->  GND
 *   KY-038  A0   ->  Arduino A0      <- the analogue output, not the digital one
 *   KY-038  D0   ->  not connected
 *
 * The module's D0 is a comparator against its potentiometer and gives one bit:
 * loud or not. That bit cannot tell a clap from a shout, so it is unused. Turn
 * the potentiometer up until the analogue reading moves with ordinary speech —
 * the KY-038's swing is small against the Uno's 0-5 V range, and it is the
 * single biggest limit on this build.
 */

/*
 * ---------------------------------------------------------------------------
 * SIMULATION
 *
 * Set to 1 and the sketch reads a waveform it generates instead of the pin.
 * Everything downstream is untouched: the same windowing, the same RMS, the
 * same crossing count, the same serial lines.
 *
 * This exists because of a hard limit in the simulator. Wokwi runs an Uno, but
 * its part library has no sound sensor and no microphone of any kind — checked,
 * not assumed. A slide potentiometer on A0 stands in for the module's analogue
 * output and genuinely exercises the ADC path, the window timing and the
 * protocol. What it cannot exercise is the crossing count: a DC level moved by
 * hand crosses the midpoint zero times a window, so the two effects that
 * depend on `zcr` — the snap and the whistle — are invisible to it.
 *
 * Generating the waveform in software removes the sensor from the question
 * entirely and leaves the whole chain testable with no hardware at all. The
 * scene cycles: quiet, a whistle, a clap, a snap, a blow. Watch the serial
 * monitor and the three numbers should tell them apart exactly as the game
 * does — and if they do not, the fault is here and not in the wiring.
 */
#define SIMULATE 0

static const uint8_t MIC_PIN = A0;

/* 20 ms, matching WINDOW_SECONDS in src/audio/boardReadings.ts. */
static const unsigned long WINDOW_MICROS = 20000UL;

/*
 * 10 kHz: 200 samples a window, so crossings resolve up to 5 kHz — comfortably
 * above the 4 kHz top of the whistle band the game looks in.
 *
 * Note that the mapping from crossings to frequency does NOT depend on this
 * rate (a 20 ms window turns n crossings into n * 25 Hz whatever the sampling,
 * as long as it is above Nyquist). The rate only sets the ceiling.
 */
static const unsigned long SAMPLE_MICROS = 100UL;
static const int SAMPLES = (int)(WINDOW_MICROS / SAMPLE_MICROS);

/*
 * The midpoint, tracked rather than assumed.
 *
 * The module is AC-coupled around a bias that is nominally half the supply but
 * is not: it drifts with temperature, with the potentiometer, and between two
 * modules out of the same bag. A fixed 512 would make every window look like a
 * waveform sitting entirely above or below zero, giving no crossings at all.
 * A slow average is the midpoint, by definition.
 */
static long midpoint = 512L << 6; /* 6 bits of fraction */

void setup() {
  Serial.begin(115200);

  /*
   * ADC prescaler 16 instead of the default 128: a conversion takes about
   * 19 us rather than 112, which is what makes a true 10 kHz pace possible
   * with time left over. Accuracy suffers slightly at 1 MHz ADC clock, and
   * for an envelope and a crossing count that does not matter.
   */
  ADCSRA = (ADCSRA & ~0x07) | 0x04;

  /* Let the bias settle before the first window is reported. */
  for (int i = 0; i < 2000; i++) {
    midpoint = (midpoint * 63 + ((long)analogRead(MIC_PIN) << 6)) / 64;
  }
}

#if SIMULATE
/*
 * A room, in software: five scenes of a second and a half each.
 *
 * The amplitudes and frequencies are chosen to be what the real thing is, not
 * what makes the test pass — a snap is a brief, bright crack, a clap is a brief
 * thump with a body, breath is broadband noise, a whistle is nearly a sine.
 */
static unsigned long simulationStart = 0;

static int simulatedSample(int indexInWindow) {
  if (simulationStart == 0) simulationStart = millis();
  unsigned long elapsed = millis() - simulationStart;
  int scene = (int)((elapsed / 1500UL) % 5UL);
  unsigned long inScene = elapsed % 1500UL;

  /* Sample index since the sketch started, for a continuous phase. */
  float t = (float)(elapsed % 1000UL) / 1000.0f +
            (float)indexInWindow * (float)SAMPLE_MICROS / 1000000.0f;

  switch (scene) {
    case 0: /* quiet: just the noise floor */
      return 512 + (int)(random(-3, 4));

    case 1: { /* a whistle: one tone, about 1.4 kHz, held steady */
      float value = sin(2.0f * 3.14159265f * 1400.0f * t);
      return 512 + (int)(value * 180.0f) + (int)random(-2, 3);
    }

    case 2: { /* a clap: a 3 ms thump near the start of the scene */
      if (inScene > 3) return 512 + (int)random(-3, 4);
      float decay = 1.0f - (float)inScene / 3.0f;
      /* Low-ish content: two palms have a body. */
      float value = sin(2.0f * 3.14159265f * 450.0f * t);
      return 512 + (int)(value * 420.0f * decay);
    }

    case 3: { /* a snap: a 1 ms crack, bright */
      if (inScene > 1) return 512 + (int)random(-3, 4);
      float value = sin(2.0f * 3.14159265f * 2600.0f * t);
      return 512 + (int)(value * 430.0f);
    }

    default: /* a blow: broadband turbulence, no pitch at all */
      return 512 + (int)random(-170, 171);
  }
}
#endif

void loop() {
  unsigned long windowStart = micros();
  unsigned long nextSample = windowStart;

  unsigned long sumSquares = 0;
  int peak = 0;
  int crossings = 0;
  int previousSign = 0;

  for (int i = 0; i < SAMPLES; i++) {
    while ((long)(micros() - nextSample) < 0) { /* hold the pace */ }
    nextSample += SAMPLE_MICROS;

#if SIMULATE
    int raw = simulatedSample(i);
#else
    int raw = analogRead(MIC_PIN);
#endif
    long centre = midpoint >> 6;
    int deviation = raw - (int)centre;

    /* Track the bias slowly, so a loud passage does not drag it along. */
    midpoint = (midpoint * 1023 + ((long)raw << 6)) / 1024;

    int magnitude = deviation < 0 ? -deviation : deviation;
    if (magnitude > peak) peak = magnitude;
    sumSquares += (unsigned long)magnitude * (unsigned long)magnitude;

    /*
     * A crossing, with a small dead band around the middle. Without it the
     * noise floor crosses on nearly every sample and silence reports as the
     * brightest sound in the room — which the game would read as a snap.
     */
    int sign = deviation > 2 ? 1 : (deviation < -2 ? -1 : 0);
    if (sign != 0) {
      if (previousSign != 0 && sign != previousSign) crossings++;
      previousSign = sign;
    }
  }

  unsigned long meanSquare = sumSquares / (unsigned long)SAMPLES;
  int level = (int)sqrt((double)meanSquare);

  Serial.print('R');
  Serial.print(' ');
  Serial.print(level);
  Serial.print(' ');
  Serial.print(crossings);
  Serial.print(' ');
  Serial.println(peak);
}
