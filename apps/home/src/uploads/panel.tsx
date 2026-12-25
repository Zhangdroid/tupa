import { Button, Card, Grow, toast, Words as Emphasis } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import type { Reader } from '../data/readers';
import type { Words } from '../data/words';
import { useUploads } from '.';
import { droppedFiles } from './pick';
import type { Uploads } from './queue';

const hasFiles = (event: DragEvent) => event.dataTransfer?.types.includes('Files');

/** Takes files that are dropped anywhere on the page. */
function useDrop(onDrop: (data: DataTransfer) => void) {
  const [isOver, setIsOver] = useState(false);
  const latest = useRef(onDrop);
  latest.current = onDrop;
  useEffect(() => {
    const stop = new AbortController();
    const { signal } = stop;
    addEventListener(
      'dragover',
      (event) => {
        if (!hasFiles(event)) return;
        // Without this the browser would open the file instead.
        event.preventDefault();
        setIsOver(true);
      },
      { signal },
    );
    addEventListener(
      'dragleave',
      (event) => {
        if (!event.relatedTarget) setIsOver(false);
      },
      { signal },
    );
    addEventListener(
      'drop',
      (event) => {
        if (!hasFiles(event)) return;
        event.preventDefault();
        setIsOver(false);
        latest.current(event.dataTransfer!);
      },
      { signal },
    );
    return () => stop.abort();
  }, []);
  return isOver;
}

/** How far the files are, and what became of those that did not make it. */
export const UploadPanel = ({
  words,
  onBin,
  opens,
}: {
  words: Words;
  onBin?: () => void;
  /** Who else can open new things of these types. */
  opens: (types: readonly string[]) => readonly Reader[];
}) => {
  const { text } = words;
  const { queue, uploads } = useUploads();
  const isOver = useDrop((data) => {
    void droppedFiles(data).then((files) => {
      if (files.length) void queue?.add(files);
    });
  });
  const { waiting, added, known, knownName, fresh, types, failures } = uploads;
  const others = useRef(opens);
  others.current = opens;
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !waiting && added + known) {
      const onUndo = () => void queue?.undo(fresh).catch(() => toast(text.notMoved));
      const names = words.readers(others.current(types));
      // One file says which it is, so that nobody looks for it.
      const done =
        known === 1 && !added && knownName
          ? text.wasHere(knownName)
          : text.addedToast(added, known);
      const said = names.length ? text.opensNew(done, added, words.list(names)) : done;
      toast(said, fresh.length ? { onUndo } : {});
    }
    wasBusy.current = waiting > 0;
  }, [added, fresh, known, knownName, queue, text, types, waiting, words]);
  return (
    <div className="thd-panel">
      <Grow>
        {(isOver || waiting > 0 || failures.length > 0) && (
          <Card as="section" className="thd-adding thd-arrive">
            {isOver ? (
              <h2 className="t-heading">{text.letGo}</h2>
            ) : (
              waiting > 0 && (
                <div role="status">
                  <Under uploads={uploads} words={words} />
                </div>
              )
            )}
            {uploads.stopped === 'full' && (
              <div className="thd-actions">
                {onBin && <Button onClick={onBin}>{text.bin}</Button>}
                <Button onClick={queue?.resume}>{text.retry}</Button>
              </div>
            )}
            {failures.length > 0 && (
              <>
                <h2 className="t-heading" role="alert">
                  <Emphasis of={text.notAdded(failures.length)} />
                </h2>
                <ul>
                  {failures.map(({ id, name, reason }) => (
                    <li key={id}>
                      {name}
                      <small>{text.reason[reason](words.bytes(uploads.limit))}</small>
                    </li>
                  ))}
                </ul>
                <div className="thd-actions">
                  {failures.some(({ reason }) => reason === 'refused') && (
                    <Button onClick={queue?.retry}>{text.retry}</Button>
                  )}
                  <Button onClick={queue?.dismiss}>{text.skip}</Button>
                </div>
              </>
            )}
          </Card>
        )}
      </Grow>
    </div>
  );
};

const Under = ({ uploads, words: { text, bytes, gap } }: { uploads: Uploads; words: Words }) => {
  const { waiting, added, known, stopped, fragile } = uploads;
  const keep = fragile ? text.stayOpen : text.mayClose;
  const [title, hint] =
    stopped === 'offline'
      ? [text.waitsOffline(waiting), fragile ? text.stayOpen : text.waitsHint]
      : stopped === 'full'
        ? [text.isFull, text.fullHint(waiting) + gap + text.binToo]
        : stopped === 'signed-out'
          ? [text.signedOut, text.waitsHint]
          : [
              text.adding(added + known + 1, added + known + waiting),
              text.left(bytes(uploads.bytes)) + gap + keep,
            ];
  return (
    <>
      <h2 className="t-heading">
        <Emphasis of={title} />
      </h2>
      <p>{hint}</p>
    </>
  );
};
