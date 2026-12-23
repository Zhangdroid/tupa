import { decide, lengths, rate, spoken, Voice, type Decision, type Spoken } from './decide';
import type { Answer, Question } from './model.worker';

export { decide, rate, spoken, Voice, type Decision, type Spoken };

/** Tells which language a voice speaks. Everything happens in this browser. */
export interface Ear {
  scores(sound: Float32Array): Promise<ArrayLike<number>>;
}

/** The model takes about 60 MB of memory, so it goes when nobody has spoken for a while. */
const idle = 90_000;
let worker: Worker | undefined;
let resting: ReturnType<typeof setTimeout> | undefined;
let count = 0;
const waiting = new Map<number, PromiseWithResolvers<ArrayLike<number>>>();

function stop() {
  clearTimeout(resting);
  worker?.terminate();
  worker = undefined;
  for (const one of waiting.values()) one.reject(Error('spoken_language_unavailable'));
  waiting.clear();
}

function ask(sound: Float32Array) {
  clearTimeout(resting);
  if (!worker) {
    worker = new Worker(new URL('./model.worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = ({ data: { id, scores } }: MessageEvent<Answer>) => {
      const one = waiting.get(id);
      waiting.delete(id);
      if (!waiting.size) resting = setTimeout(stop, idle);
      if (scores) one?.resolve(scores);
      else one?.reject(Error('spoken_language_unavailable'));
    };
    worker.onerror = stop;
  }
  const id = ++count;
  const one = Promise.withResolvers<ArrayLike<number>>();
  waiting.set(id, one);
  worker.postMessage({ id, sound } satisfies Question);
  return one.promise;
}

export const ear: Ear = { scores: ask };

/** Fetches the model ahead, about 20 MB the first time. */
export const warm = () => ask(new Float32Array(lengths[0]!)).then(() => {});

/**
 * Follows someone who speaks. `onLanguage` is called at 1, 1.5, 2 and 3 seconds of speech, as long
 * as the answer is clear enough for that moment.
 */
export class Listener {
  private readonly pieces: Float32Array[] = [];
  private length = 0;
  private readonly voice = new Voice();
  private next = 0;
  private over = false;

  constructor(
    private readonly usual: readonly Spoken[],
    private readonly onLanguage: (decision: Decision) => void,
    private readonly by: Ear = ear,
  ) {}

  hear(piece: Float32Array) {
    if (this.over) return;
    const before = this.voice.start;
    this.voice.hear(piece);
    this.pieces.push(piece);
    this.length += piece.length;
    const { start, end } = this.voice;
    if (start === undefined) return;
    // What was judged before was not the voice.
    if (before !== undefined && start - before > rate / 4) this.next = 0;
    // The longest stretch that is full by now. A slow device skips the shorter ones.
    let ready = -1;
    while (ready + 1 < lengths.length && end - start >= lengths[ready + 1]!) ready++;
    if (ready < this.next) return;
    this.next = ready + 1;
    void this.judge([this.cut(start, lengths[ready]!)], ready < 2 ? 0.8 : 0);
  }

  /** The last word, from everything that was said. Nothing, if nobody spoke or the model is away. */
  async finish(): Promise<Decision | undefined> {
    this.over = true;
    const { start, end } = this.voice;
    if (start === undefined) return undefined;
    const parts: Float32Array[] = [];
    const longest = lengths.at(-1)!;
    for (let at = start; at < end && parts.length < 5; at += longest) {
      const left = end - at;
      const length = lengths.findLast((one) => one <= left);
      if (length) parts.push(this.cut(at, length));
      // A single word is filled up with silence.
      else if (!parts.length) parts.push(this.cut(at, lengths[0]!));
    }
    return this.judge(parts, 0);
  }

  private async judge(parts: Float32Array[], least: number) {
    try {
      const decision = decide(
        await Promise.all(parts.map((part) => this.by.scores(part))),
        this.usual,
      );
      if (decision.sure >= least) this.onLanguage(decision);
      return decision;
    } catch {
      // Without the model the first guess stays.
      return undefined;
    }
  }

  private cut(from: number, length: number) {
    const part = new Float32Array(length);
    let at = 0;
    for (const piece of this.pieces) {
      const skip = Math.max(0, from - at);
      if (skip < piece.length && at + skip < from + length) {
        const to = at + skip - from;
        part.set(piece.subarray(skip, skip + length - to), to);
      }
      at += piece.length;
    }
    return part;
  }
}
