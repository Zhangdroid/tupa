import { test, expect } from 'vite-plus/test';
import { createModels } from '../ai/service';
import { capabilityTask } from '../ai/capabilities';
import { memoryConfig } from './engine';
import { pdfParts } from './documents';
import type { Part } from './terms';

function blankPages(n: number) {
  const pages = Array.from({ length: n }, (_, i) => i + 3);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Count ${n} /Kids [${pages.map((i) => i + ' 0 R').join(' ')}] >>`,
    ...pages.map(() => '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 100 100] /Resources << >> >>'),
  ];
  let s = '%PDF-1.4\n';
  const offsets = ['0000000000 65535 f '];
  for (const [i, obj] of objects.entries()) {
    offsets.push(String(s.length).padStart(10, '0') + ' 00000 n ');
    s += `${i + 1} 0 obj\n${obj}\nendobj\n`;
  }
  s += `xref\n0 ${offsets.length}\n${offsets.join('\n')}\ntrailer\n<< /Size ${offsets.length} /Root 1 0 R >>\nstartxref\n${s.length}\n%%EOF\n`;
  return new TextEncoder().encode(s).buffer;
}
test('scans bounded blank pages, retaining valid excerpts after a local renderer failure', async () => {
  expect(await pdfParts(blankPages(1), [])).toMatchObject({ skipped: 'no_text' });
  const parts: Part[] = [];
  const scan = async (data: ArrayBuffer, n: number) => {
    if (!data.byteLength || n === 1) throw Error('failed');
    return 'recognized ' + n;
  };
  expect(await pdfParts(blankPages(2), parts, scan)).toMatchObject({
    skipped: 'ocr_unavailable',
    ocrPages: [2],
  });
  expect(parts).toEqual([{ anchor: 'pdf:2:ocr:0', excerpt: 'recognized 2' }]);
  expect(await pdfParts(blankPages(7), [], scan)).toMatchObject({
    skipped: 'ocr_limit',
    ocrAttempts: 6,
    ocrPages: [2, 3, 4, 5, 6],
  });
});
test('PDF OCR requires the selected local in-process route and the zone model policy', () => {
  const media = {
    metadata: async () => ({}),
    frames: async () => [],
    audio: async () => undefined,
    pdfPage: async () => 'AAAA',
  };
  for (const endpoint of [undefined, 'http://127.0.0.1:8123/service']) {
    const models = createModels({
      adapters: [
        {
          version: 1,
          id: 'tesseract',
          transport: endpoint ? 'http' : 'in-process',
          tasks: [capabilityTask('ocr', async () => ({ ocr: 'example' }))],
        },
      ],
      profiles: [
        {
          version: 1,
          id: 'ocr',
          protocol: 'tesseract',
          model: 'mock',
          tasks: ['ocr'],
          ...(endpoint ? { endpoint } : {}),
        },
      ],
    });
    expect(memoryConfig({}, models, media).forZone('test', true).scan).toBeUndefined();
    const engine = memoryConfig({ TUPA_MEMORY_MODELS: 'auto' }, models, media);
    expect(engine.forZone('test', false).scan).toBeUndefined();
    expect(Boolean(engine.forZone('test', true).scan)).toBe(!endpoint);
  }
});
