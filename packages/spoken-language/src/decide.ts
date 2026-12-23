/** The languages of Tupa, in the order in which the model gives its scores. */
export const spoken = ['zh', 'en', 'ja', 'ko', 'fr', 'de', 'es'] as const;
export type Spoken = (typeof spoken)[number];

export const rate = 16_000;
/** The model listens to one of these lengths, in samples. */
export const lengths = [1, 1.5, 2, 3].map((seconds) => seconds * rate);

/** Someone rarely speaks a language that they set up nowhere. */
const usually = Math.log(4);

export interface Decision {
  language: Spoken;
  /** From 0 to 1. */
  sure: number;
}

/** Each entry of `scores` holds the logarithms of the chances for one stretch of speech. */
export function decide(scores: ArrayLike<number>[], usual: readonly Spoken[]): Decision {
  const total = spoken.map(
    (language, index) =>
      scores.reduce((sum, one) => sum + one[index]!, 0) + (usual.includes(language) ? usually : 0),
  );
  const top = Math.max(...total);
  const all = total.reduce((sum, one) => sum + Math.exp(one - top), 0);
  return { language: spoken[total.indexOf(top)]!, sure: 1 / all };
}

/** Finds the first words, so that silence, a breath or a rustle before them does not count. */
export class Voice {
  /** In samples from the beginning. It moves when the voice turns out to be louder. */
  start: number | undefined;
  /** Where the last loud part ended. */
  end = 0;
  private readonly powers: number[] = [];
  private quiet = Infinity;
  private loud = 0;

  /** Pieces of one length, of 10 to 100 ms. */
  hear(piece: Float32Array) {
    let power = 0;
    for (const value of piece) power += value * value;
    power /= piece.length || 1;
    this.powers.push(power);
    // Digital silence says nothing about the room.
    if (power > 1e-9) this.quiet = Math.min(this.quiet, power);
    this.loud = Math.max(this.loud, power);
    const speech = (one: number) =>
      one > Math.max(3e-7, Math.min(this.quiet, 1e-3) * 6, this.loud / 50);
    const first = this.powers.findIndex(speech);
    this.start = first < 0 ? undefined : Math.max(0, first * piece.length - rate / 10);
    this.end = (this.powers.findLastIndex(speech) + 1) * piece.length;
  }
}
