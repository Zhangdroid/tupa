import { execFile } from 'node:child_process';

// An opt-in, local rasterizer. File contents and paths never enter argv or logs.
export async function pdfPage(bytes: ArrayBuffer, page: number) {
  if (!Number.isInteger(page) || page < 1 || page > 64 || bytes.byteLength > 8388608)
    throw Error('invalid_pdf_page');
  return new Promise<string>((resolve, reject) => {
    const child = execFile(
      'pdftoppm',
      [
        '-q',
        '-f',
        String(page),
        '-l',
        String(page),
        '-singlefile',
        '-scale-to',
        '1600',
        '-png',
        '-',
      ],
      {
        encoding: 'buffer',
        timeout: 12000,
        maxBuffer: 10 * 1024 * 1024,
        killSignal: 'SIGKILL',
        env: {
          PATH: process.env.PATH,
          SystemRoot: process.env.SystemRoot,
          LANG: 'C',
        },
      },
      (error, output) => {
        if (
          error ||
          output.length < 33 ||
          !output.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])) ||
          output.readUInt32BE(16) > 1600 ||
          output.readUInt32BE(20) > 1600
        )
          reject(Error('pdf_render_failed'));
        else resolve(output.toString('base64'));
      },
    );
    child.stdin?.on('error', () => {});
    child.stdin?.end(new Uint8Array(bytes));
  });
}
