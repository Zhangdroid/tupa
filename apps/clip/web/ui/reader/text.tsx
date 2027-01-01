import { Fragment, memo, type ReactNode } from 'react';
import { Shot } from '../picture';
import type { Picture } from '../../core/model';
import type { Block, Inline } from '../../core/page/markdown';

const Line = ({ of }: { of: readonly Inline[] }): ReactNode =>
  of.map((one, index) => {
    switch (one.kind) {
      case 'text':
        return <Fragment key={index}>{one.text}</Fragment>;
      case 'break':
        return <br key={index} />;
      case 'code':
        return <code key={index}>{one.text}</code>;
      case 'link':
        return (
          <a key={index} href={one.href} target="_blank" rel="noreferrer">
            <Line of={one.children} />
          </a>
        );
      default: {
        const Tag = one.kind;
        return (
          <Tag key={index}>
            <Line of={one.children} />
          </Tag>
        );
      }
    }
  });

/**
 * The text of a page. Its letters are counted to find a place in it again, so nothing else may be
 * written in here: numbers and dots of lists come from the styles.
 */
export const Text = memo(function Text({
  blocks,
  pictures,
}: {
  blocks: readonly Block[];
  pictures: ReadonlyMap<string, Picture>;
}): ReactNode {
  return blocks.map((block, index) => {
    switch (block.kind) {
      case 'heading': {
        const Tag = `h${block.level}` as const;
        return (
          <Tag key={index}>
            <Line of={block.children} />
          </Tag>
        );
      }
      case 'paragraph':
        return (
          <p key={index}>
            <Line of={block.children} />
          </p>
        );
      case 'quote':
        return (
          <blockquote key={index}>
            <Text blocks={block.children} pictures={pictures} />
          </blockquote>
        );
      case 'list': {
        const Tag = block.ordered ? 'ol' : 'ul';
        return (
          <Tag key={index} {...(block.ordered && { start: block.start })}>
            {block.items.map((item, at) => (
              <li key={at}>
                <Text blocks={item} pictures={pictures} />
              </li>
            ))}
          </Tag>
        );
      }
      case 'code':
        return (
          // Long lines are moved inside of it.
          <pre key={index} tabIndex={0}>
            {block.text}
          </pre>
        );
      case 'picture': {
        const picture = pictures.get(block.src);
        // One that did not come leaves no hole, but its words may still say something.
        if (!picture && !block.caption.length) return null;
        return (
          <figure key={index}>
            {picture && <Shot picture={picture} alt={block.alt} />}
            {block.caption.length > 0 && (
              <figcaption>
                <Line of={block.caption} />
              </figcaption>
            )}
          </figure>
        );
      }
      case 'table':
        return (
          <div key={index} className="cl-table" tabIndex={0}>
            <table>
              <thead>
                <tr>
                  {block.head.map((cell, at) => (
                    <th key={at}>
                      <Line of={cell} />
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {block.rows.map((row, at) => (
                  <tr key={at}>
                    {row.map((cell, at) => (
                      <td key={at}>
                        <Line of={cell} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        );
      case 'rule':
        return <hr key={index} />;
    }
  });
});
