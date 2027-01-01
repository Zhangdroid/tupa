import type { ReactNode } from 'react';

/**
 * The little formatting that models use: paragraphs, lists, bold and links. It never makes HTML from
 * text and never loads a picture, because an address in an answer could carry private words away.
 */
export const RichText = ({ text }: { text: string }) => (
  <>
    {blocks(text).map((block, index) =>
      block.list ? (
        block.list === 'ol' ? (
          <ol key={index} start={block.start}>
            {block.lines.map((line, i) => (
              <li key={i}>{inline(line)}</li>
            ))}
          </ol>
        ) : (
          <ul key={index}>
            {block.lines.map((line, i) => (
              <li key={i}>{inline(line)}</li>
            ))}
          </ul>
        )
      ) : (
        <p key={index}>
          {block.lines.flatMap((line, i) => (i ? [<br key={i} />, ...inline(line)] : inline(line)))}
        </p>
      ),
    )}
  </>
);

interface Block {
  list?: 'ul' | 'ol';
  start?: number;
  lines: string[];
}
export function blocks(text: string): Block[] {
  const found: Block[] = [];
  let open: Block | undefined;
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line) {
      // Models put empty lines between the items of one list.
      if (!open?.list) open = undefined;
      continue;
    }
    // A mark whose words are still on their way.
    if (/^(?:[-*•]|#{1,6}|\d{1,3}[.)])$/.test(line)) continue;
    const item = /^(?:[-*•]|(\d{1,3})[.)])\s+(.*)$/.exec(line);
    const list = item ? (item[1] ? 'ol' : 'ul') : undefined;
    const words = item ? item[2]! : line.replace(/^#{1,6}\s+(.*)$/, '**$1**');
    if (!open || open.list !== list) {
      open = { lines: [], ...(list ? { list, start: Number(item![1] ?? 1) } : {}) };
      found.push(open);
    }
    open.lines.push(words);
  }
  return found;
}

function inline(text: string): ReactNode[] {
  return text
    .split(/(\*\*[^*]+\*\*|`[^`]+`|\[[^\]]+\]\(https:\/\/[^\s)]+\))/)
    .filter(Boolean)
    .map((piece, index) => {
      if (piece.startsWith('**') && piece.length > 4)
        return <strong key={index}>{piece.slice(2, -2)}</strong>;
      if (piece.startsWith('`') && piece.length > 2) return piece.slice(1, -1);
      const link = /^\[([^\]]+)\]\((https:\/\/[^\s)]+)\)$/.exec(piece);
      if (!link || !URL.canParse(link[2]!)) return piece;
      const { host } = new URL(link[2]!);
      return (
        <a key={index} href={link[2]} target="_blank" rel="noreferrer noopener">
          {/* Words can promise another place than the address, so the place is always said. */}
          {link[1] === host ? host : `${link[1]} (${host})`}
        </a>
      );
    });
}
