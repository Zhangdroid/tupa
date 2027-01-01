import { env, InferenceSession, Tensor } from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import model from './spoken-language.onnx?url';

export interface Question {
  id: number;
  /** One second to three, at 16 kHz. */
  sound: Float32Array;
}
/** Without scores the model could not run. */
export interface Answer {
  id: number;
  scores?: Float32Array;
}

// More threads need a page that is isolated from all others, and one is fast enough.
env.wasm.numThreads = 1;
env.wasm.wasmPaths = { wasm };

let session: Promise<InferenceSession> | undefined;

onmessage = async ({ data: { id, sound } }: MessageEvent<Question>) => {
  try {
    session ??= InferenceSession.create(model);
    const { scores } = await (
      await session
    ).run({ sound: new Tensor('float32', sound, [1, sound.length]) });
    postMessage({ id, scores: scores!.data as Float32Array } satisfies Answer);
  } catch {
    // The next try fetches it again.
    session = undefined;
    postMessage({ id } satisfies Answer);
  }
};
