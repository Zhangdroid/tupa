// Isolate WASM initialization, memory usage and parser failures from the server process.
const { createWorker, OEM } = require('tesseract.js');
const { join } = require('node:path');
async function main() {
  const chunks = [];
  for await (const chunk of process.stdin) chunks.push(chunk);
  const worker = await createWorker(['eng', 'chi_sim'], OEM.LSTM_ONLY, {
    workerPath: join(__dirname, 'engine.cjs'),
    langPath: join(__dirname, 'tessdata'),
    cacheMethod: 'none',
    gzip: true,
    errorHandler: () => process.exit(1),
  });
  try {
    const result = await worker.recognize(Buffer.concat(chunks));
    process.stdout.write(JSON.stringify({ ocr: result.data.text.trim().slice(0, 16000) }));
  } finally {
    await worker.terminate();
  }
}
main().catch(() => process.exit(1));
