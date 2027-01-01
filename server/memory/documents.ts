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

// Read timed text as inert UTF-8. Never execute markup, load tracks or follow
// links. Bound malformed input separately from the normal passage budget.
const cueTime = /^(?:(\d{2,6}):)?([0-5]\d):([0-5]\d)([.,])(\d{3})$/;
function milliseconds(value: string, vtt: boolean) {
  const match = cueTime.exec(value);
  if (!match || (vtt ? match[4] !== '.' : match[4] !== ',' || !match[1])) return;
  return (
    ((Number(match[1] ?? 0) * 60 + Number(match[2])) * 60 + Number(match[3])) * 1000 +
    Number(match[5])
  );
}
function subtitles(text: string, vtt: boolean, parts: Part[]) {
  const start = parts.length;
  const maxChars = 512 * 1024;
  const maxBlocks = 512;
  const groups = text
    .slice(0, maxChars)
    .replace(/\r\n?/gu, '\n')
    .split(/\n[ \t]*\n/u, maxBlocks + 1);
  const clipped = text.length > maxChars || groups.length > maxBlocks;
  if (clipped) groups.pop();
  if (vtt && !/^WEBVTT(?:[ \t\n]|$)/u.test(groups.shift() ?? ''))
    return { skipped: 'unreadable_document' };
  let cues = 0;
  let skipped = clipped ? 'document_limit' : undefined;
  for (const group of groups) {
    const block = group.trim();
    if (!block || (vtt && /^(NOTE|STYLE|REGION)(?:[ \t\n]|$)/u.test(block))) continue;
    let timing = block;
    const first = block.indexOf('\n');
    if (first >= 0 && !block.slice(0, first).includes('-->')) timing = block.slice(first + 1);
    const separator = timing.indexOf('\n');
    const [a, arrow, b] = timing
      .slice(0, separator)
      .trim()
      .split(/[ \t]+/u, 3);
    const from = milliseconds(a ?? '', vtt),
      to = milliseconds(b ?? '', vtt);
    const body = timing.slice(separator + 1).trim();
    if (
      separator < 0 ||
      arrow !== '-->' ||
      from === undefined ||
      to === undefined ||
      from >= to ||
      !body
    ) {
      skipped ??= 'invalid_cue';
      continue;
    }
    if (!append(parts, start, 'text:cue:' + from + ':' + to + ':' + cues, body)) {
      skipped = 'document_limit';
      break;
    }
    cues++;
  }
  if (!cues) skipped ??= 'no_text';
  return { subtitleCues: cues, ...(skipped ? { skipped } : {}) };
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
  // A bookmark may hold the text of its page.
  if (!['tupa.document', 'tupa.file', 'tupa.bookmark'].includes(record.type)) return {};
  const { assetId, mime } = record.payload;
  if (typeof assetId !== 'string' || typeof mime !== 'string') return {};
  const format = mime.split(';')[0]!.trim().toLowerCase();
  const timed = format === 'text/vtt' || format === 'application/x-subrip';
  if (!timed && !['application/pdf', 'text/plain', 'text/markdown'].includes(format)) return {};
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
    if (timed) return subtitles(text, format === 'text/vtt', parts);
    return append(parts, parts.length, 'text', text) ? {} : { skipped: 'document_limit' };
  } catch {
    // Malformed, encrypted or unsupported content should not starve other jobs.
    return { skipped: 'unreadable_document' };
  }
}
