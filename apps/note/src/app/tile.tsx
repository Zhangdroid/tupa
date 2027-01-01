import { Link } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { Icon } from '@tupa/controls';
import type { Node as Doc } from '@tiptap/pm/model';
import { memo, useMemo, type ReactNode } from 'react';
import { parse } from '../core/markdown';
import type { Note } from '../core/model';
import { describe, readTrip } from '../core/things';
import { useLibrary } from './library';
import { shotOf, SmallPicture, TripPicture } from './pictures';
import { useWords } from './words';

/** As much of a note as fits on its page on the wall. */
const few = 9;

type NameOf = (node: Doc) => string;

/** Any of the words that someone looks for. */
const finder = (q: string | undefined) => {
  const parts = q?.trim().split(/\s+/).filter(Boolean);
  return parts?.length
    ? new RegExp(
        `(${parts.map((part) => part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})`,
        'i',
      )
    : undefined;
};
const marked = (words: string, found: RegExp | undefined): ReactNode =>
  found
    ? words.split(found).map((part, at) => (at % 2 ? <mark key={at}>{part}</mark> : part))
    : words;

function line(node: Doc, key: number, nameOf: NameOf, found?: RegExp): ReactNode {
  const parts: ReactNode[] = [];
  node.descendants((inner, at) => {
    if (inner.isText) {
      const words = marked(inner.text!, found);
      const strong = inner.marks.some(({ type }) => type.name === 'bold');
      const gone = inner.marks.some(({ type }) => type.name === 'strike');
      parts.push(
        strong ? (
          <b key={at}>{words}</b>
        ) : gone ? (
          <s key={at}>{words}</s>
        ) : (
          <span key={at}>{words}</span>
        ),
      );
    } else if (inner.type.name === 'hardBreak') parts.push(<br key={at} />);
    else if (inner.type.name === 'word') parts.push(<b key={at}>{marked(nameOf(inner), found)}</b>);
    return true;
  });
  return parts.length ? <span key={key}>{parts}</span> : null;
}

/** The first lines, written small as they stand in the note. */
export function Preview({
  doc,
  without,
  q,
}: {
  doc: Doc;
  without?: string | undefined;
  /** What someone looks for. The first line with it stands on top. */
  q?: string | undefined;
}) {
  const { things } = useLibrary();
  // As it is called today. The name in the note is from the day it was put in.
  const nameOf: NameOf = ({ attrs }) => things.get(attrs.id)?.title || attrs.title;
  const lines: ReactNode[] = [];
  const found = finder(q);
  const most = found ? 300 : few;
  /** The first line in which it is. */
  let first = 0;
  const push = (node: Doc, more: object, inside?: ReactNode) => {
    const key = lines.length;
    if (!first && key && found) {
      let words = node.type.name === 'card' ? nameOf(node) : '';
      node.descendants((inner) => {
        words += inner.isText ? inner.text : inner.type.name === 'word' ? nameOf(inner) : ' ';
      });
      if (words.search(found) >= 0) first = key;
    }
    lines.push(
      <p key={key} {...more}>
        {inside ?? line(node, key, nameOf, found)}
      </p>,
    );
  };
  const add = (node: Doc) => {
    if (lines.length >= most) return;
    const { name } = node.type;
    if (name === 'paragraph' || name === 'foldTitle') {
      if (node.childCount) push(node, {});
    } else if (name === 'heading') push(node, { 'data-heading': '' });
    else if (name === 'card') {
      if (node.attrs.id === without) return;
      push(
        node,
        { 'data-card': '' },
        <>
          <Icon name={describe(node.attrs.type).icon} />
          <b>{marked(nameOf(node), found)}</b>
        </>,
      );
    } else if (/List$/.test(name))
      node.forEach((item, _, at) => {
        if (lines.length >= most || !item.firstChild) return;
        const { checked } = item.attrs;
        push(
          item.firstChild,
          { 'data-item': checked === undefined ? 'point' : checked ? 'done' : 'open' },
          <>
            <i>
              {name === 'orderedList'
                ? `${Number(node.attrs.start) + at}.`
                : checked && <Icon name="check" />}
            </i>
            {line(item.firstChild, at, nameOf, found)}
          </>,
        );
      });
    else if (/^(blockquote|callout|fold)$/.test(name)) node.forEach(add);
    else if (name === 'table')
      node.forEach((row, _, at) => {
        if (lines.length >= most || !row.textContent.trim()) return;
        push(
          row,
          { 'data-row': at ? '' : 'head' },
          row.children
            .slice(0, 3)
            .map((cell, column) => <span key={column}>{line(cell, column, nameOf, found)}</span>),
        );
      });
    else if (name === 'codeBlock') push(node, { 'data-code': '' }, marked(node.textContent, found));
  };
  doc.forEach(add);
  return lines.slice(first, first + few);
}

/** The first thing in a note that has a picture. */
function usePicture({ refs }: Note) {
  const { things } = useLibrary();
  for (const { id } of refs) {
    const thing = things.get(id);
    if (thing && (thing.kind === 'trip' || shotOf(thing))) return thing;
  }
  return undefined;
}

/** A note as a sheet of paper on the wall. */
export const Tile = memo(function Tile({ note, q }: { note: Note; q?: string | undefined }) {
  const t = useTranslations();
  const words = useWords();
  const thing = usePicture(note);
  const doc = useMemo(() => parse(note.content), [note.content]);
  const shot = thing && shotOf(thing);
  return (
    <Link
      to="/$noteId"
      params={{ noteId: note.id }}
      className="n-tile"
      data-note={note.id}
      data-picture={thing ? '' : undefined}
    >
      {thing && (
        <span className="n-band">
          {shot ? <SmallPicture shot={shot} /> : <TripPicture trip={readTrip(thing.record)} />}
        </span>
      )}
      <span className="n-paper">
        {note.named && <b className="n-name">{marked(note.title, finder(q))}</b>}
        {/* All tiles have one height, and the whole note opens with a tap. */}
        <span className="n-words" data-may-cut="" data-alone={note.named ? undefined : ''}>
          <Preview doc={doc} without={thing?.id} q={q} />
        </span>
        <small>
          {note.star && <Icon name="star" />}
          <span>{words.when(note.changed)}</span>
          {note.open > 0 && <span>{t('note.open', { count: note.open })}</span>}
        </small>
      </span>
    </Link>
  );
});
