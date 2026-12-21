import type { CloudRecord } from '@tupa/schemas';
import { digest, type Platform } from '../core/platform';
import { windowText, type Part } from './terms';

const maxPages = 64;
const maxParts = 128;
const maxSize = 8 * 1024 * 1024;
const step = 1100;

function append(parts: Part[], start: number, prefix: string, text: string) {
  for (let i = 0; i < text.length; i += step) {
    if (parts.length - start >= maxParts) return false;
    parts.push({ anchor: prefix + ':' + i / step, excerpt: windowText(text, i, 1200) });
    if (i + 1200 >= text.length) break;
  }
  return true;
}

type Scanner = (bytes: ArrayBuffer, page: number) => Promise<string>;
export async function pdfParts(bytes: ArrayBuffer, parts: Part[], scan?: Scanner) {
  let attempts = 0;
  const recognized: number[] = [];
  const { getDocumentProxy } = await import('unpdf');
  const pdf = await getDocumentProxy(new Uint8Array(scan ? bytes.slice(0) : bytes), {
    disableAutoFetch: true,
    disableRange: true,
    disableStream: true,
    useWorkerFetch: false,
    useWasm: false,
    disableFontFace: true,
    enableXfa: false,
    stopAtErrors: true,
    verbosity: 0,
  });
  const pages = pdf.numPages;
  let processedPages = 0;
  const start = parts.length;
  let skipped: string | undefined;
  try {
    for (let page = 1; page <= Math.min(pages, maxPages); page++) {
      const remaining = maxParts - (parts.length - start);
      if (!remaining) {
        skipped = 'document_limit';
        break;
      }
      const current = await pdf.getPage(page);
      // Only read text operators. Never render, follow links or run actions.
      const reader = current.streamTextContent().getReader();
      let text = '';
      const budget = remaining * step + 100;
      try {
        while (text.length <= budget) {
          const { value, done } = await reader.read();
          if (done) break;
          for (const item of value.items) {
            if (typeof item.str !== 'string') continue;
            text += item.str.slice(0, budget + 1 - text.length) + (item.hasEOL ? '\n' : ' ');
            if (text.length > budget) break;
          }
        }
      } finally {
        await reader.cancel();
        current.cleanup();
      }
      let prefix = 'pdf:' + page;
      if (!text.trim() && scan) {
        if (attempts >= 6) skipped = 'ocr_limit';
        else {
          attempts++;
          try {
            const result = (await scan(bytes, page)).trim();
            if (result) {
              text = result;
              prefix += ':ocr';
              recognized.push(page);
            }
          } catch {
            skipped = 'ocr_unavailable';
          }
        }
      }
      if (!append(parts, start, prefix, text.trim()) || text.length > budget) {
        skipped = 'document_limit';
        break;
      }
      if (!text.trim()) skipped ??= 'no_text';
      processedPages++;
    }
    if (pages > maxPages) skipped = 'document_limit';
    if (!pages) skipped = 'no_text';
    return {
      pages,
      processedPages,
      ...(attempts ? { ocrAttempts: attempts, ocrPages: recognized } : {}),
      ...(skipped ? { skipped } : {}),
    };
  } finally {
    await pdf.loadingTask.destroy();
  }
}

export async function documentParts(
  platform: Platform,
  record: CloudRecord,
  parts: Part[],
  scan?: Scanner,
) {
  if (!['tupa.document', 'tupa.file'].includes(record.type)) return {};
  const { assetId, mime } = record.payload;
  if (typeof assetId !== 'string' || typeof mime !== 'string') return {};
  const format = mime.split(';')[0]!.trim().toLowerCase();
  if (!['application/pdf', 'text/plain', 'text/markdown'].includes(format)) return {};
  const [asset] = await platform.db.all<{ storage_key: string | null; size: number }>(
    'SELECT storage_key,size FROM blobs WHERE zone=? AND hash=?',
    record.zoneId,
    assetId,
  );
  if (!asset) throw Error('missing_asset');
  if (asset.size > maxSize) return { skipped: 'large_asset' };
  const bytes = await platform.storage.get(asset.storage_key ?? record.zoneId + '/' + assetId);
  if (!bytes || bytes.byteLength !== asset.size || (await digest(bytes)) !== assetId)
    throw Error('invalid_asset');
  try {
    if (format === 'application/pdf') return await pdfParts(bytes, parts, scan);
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trim();
    if (!text) return { skipped: 'no_text' };
    return append(parts, parts.length, 'text', text) ? {} : { skipped: 'document_limit' };
  } catch {
    // Malformed, encrypted or unsupported content should not starve other jobs.
    return { skipped: 'unreadable_document' };
  }
}
