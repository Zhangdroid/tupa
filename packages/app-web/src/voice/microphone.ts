import { rate } from '@tupa/spoken-language';

/** What someone says, live and again from the beginning. */
export interface Microphone {
  /** What is said from now on. */
  live(): MediaStreamTrack;
  /**
   * Everything since the beginning, at the speed of speech, and then what follows. Recognizers lose
   * words when it runs faster. `over` comes after `rest`, once all of it was played.
   */
  again(): { track: MediaStreamTrack; over: Promise<void> };
  /** Nobody speaks any more. The microphone goes off, and what still plays goes on. */
  rest(): void;
  close(): void;
}

const plays = 4;

// Runs on the audio thread. It keeps every block and plays it back on as many outputs as asked for.
const tape = `registerProcessor('tupa-tape', class extends AudioWorkletProcessor {
  blocks = []; at = []; on = true; piece = new Float32Array(1024); filled = 0;
  constructor() {
    super();
    this.port.onmessage = ({ data }) => {
      if (data === 'rest') this.on = false;
      else if (data === 'close') { this.on = false; this.blocks = undefined; }
      else this.at[data] = 0;
    };
  }
  process([[sound]], outputs) {
    if (!this.blocks) return false;
    if (this.on && sound) {
      this.blocks.push(sound.slice());
      this.piece.set(sound, this.filled);
      this.filled += sound.length;
      if (this.filled === this.piece.length) { this.port.postMessage(this.piece.slice()); this.filled = 0; }
    }
    this.at.forEach((at, index) => {
      const block = this.blocks[at];
      if (block) { outputs[index][0].set(block); this.at[index]++; }
      else if (!this.on && at !== undefined) { this.port.postMessage(index); delete this.at[index]; }
    });
    return true;
  }
})`;

/** Asks for the microphone. `onPiece` gets the sound in pieces of 64 ms at 16 kHz. */
export async function openMicrophone(onPiece: (piece: Float32Array) => void): Promise<Microphone> {
  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1 } });
  return record(stream, onPiece);
}

export async function record(
  stream: MediaStream,
  onPiece: (piece: Float32Array) => void,
): Promise<Microphone> {
  const [source] = stream.getAudioTracks();
  const context = new AudioContext({ sampleRate: rate });
  const copies: MediaStreamTrack[] = [];
  const close = () => {
    for (const track of [source!, ...copies]) track.stop();
    if (context.state !== 'closed') void context.close();
  };
  try {
    const code = URL.createObjectURL(new Blob([tape], { type: 'text/javascript' }));
    await context.audioWorklet.addModule(code).finally(() => URL.revokeObjectURL(code));
    await context.resume();
    const node = new AudioWorkletNode(context, 'tupa-tape', {
      numberOfOutputs: plays,
      outputChannelCount: Array.from({ length: plays }, () => 1),
      channelCount: 1,
      channelCountMode: 'explicit',
    });
    const ends = new Map<number, () => void>();
    node.port.onmessage = ({ data }: MessageEvent<Float32Array | number>) => {
      if (typeof data === 'number') ends.get(data)?.();
      else onPiece(data);
    };
    context.createMediaStreamSource(stream).connect(node);
    let used = 0;
    return {
      live() {
        const copy = source!.clone();
        copies.push(copy);
        return copy;
      },
      again() {
        const index = used++ % plays;
        const out = context.createMediaStreamDestination();
        node.connect(out, index);
        const over = new Promise<void>((done) => ends.set(index, done));
        node.port.postMessage(index);
        const track = out.stream.getAudioTracks()[0]!;
        copies.push(track);
        return { track, over };
      },
      rest() {
        node.port.postMessage('rest');
        source!.stop();
      },
      close() {
        node.port.postMessage('close');
        close();
      },
    };
  } catch (error) {
    close();
    throw error;
  }
}
