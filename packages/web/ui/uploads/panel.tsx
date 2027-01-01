import { Button, Card, Grow, toast, Words as Emphasis } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { useUploads } from '../../core/uploads';
import { droppedFiles, type Picked } from '../../core/uploads/pick';
import type { Reason, Uploads } from '../../core/uploads/queue';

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

/** What it says. An app takes the shared words from `useUploadWords`. */
export interface UploadTexts {
  /** Between two sentences. There is none in Chinese and Japanese. */
  gap: string;
  letGo: string;
  adding: (at: number, all: number) => string;
  left: (size: string) => string;
  mayClose: string;
  stayOpen: string;
  waitsOffline: (count: number) => string;
  waitsHint: string;
  isFull: string;
  fullHint: (count: number) => string;
  binToo: string;
  signedOut: string;
  addedToast: (added: number, known: number) => string;
  wasHere: (name: string) => string;
  notAdded: (count: number) => string;
  notMoved: string;
  reason: Record<Reason, (size: string) => string>;
  bin: string;
  retry: string;
  skip: string;
}
interface Parts {
  text: UploadTexts;
  /** A size such as 3 MB. */
  bytes: (count: number) => string;
}

/** How far the files are, and what became of those that did not make it. */
export const UploadPanel = ({
  text,
  bytes,
  onBin,
  onDrop,
  tell = (done) => done,
}: Parts & {
  onBin?: () => void;
  /** Takes the files instead of the queue, for an app that does not take all of them. */
  onDrop?: (files: Picked[]) => void;
  /** Adds to the message what the app knows about new things of these types. */
  tell?: (done: string, added: number, types: readonly string[]) => string;
}) => {
  const { queue, uploads } = useUploads();
  const isOver = useDrop((data) => {
    void droppedFiles(data).then((files) => {
      if (!files.length) return;
      if (onDrop) onDrop(files);
      else void queue?.add(files);
    });
  });
  const { waiting, added, known, knownName, fresh, types, failures } = uploads;
  const say = useRef(tell);
  say.current = tell;
  const wasBusy = useRef(false);
  useEffect(() => {
    if (wasBusy.current && !waiting && added + known) {
      const onUndo = () => void queue?.undo(fresh).catch(() => toast(text.notMoved));
      // One file says which it is, so that nobody looks for it.
      const done =
        known === 1 && !added && knownName
          ? text.wasHere(knownName)
          : text.addedToast(added, known);
      toast(say.current(done, added, types), fresh.length ? { onUndo } : {});
    }
    wasBusy.current = waiting > 0;
  }, [added, fresh, known, knownName, queue, text, types, waiting]);
  return (
    <div className="a-adding-place">
      <Grow>
        {(isOver || waiting > 0 || failures.length > 0) && (
          <Card as="section" className="a-adding">
            {isOver ? (
              <h2 className="t-heading">{text.letGo}</h2>
            ) : (
              waiting > 0 && (
                <div role="status">
                  <Under uploads={uploads} text={text} bytes={bytes} />
                </div>
              )
            )}
            {uploads.stopped === 'full' && (
              <div className="a-adding-actions">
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
                      <small>{text.reason[reason](bytes(uploads.limit))}</small>
                    </li>
                  ))}
                </ul>
                <div className="a-adding-actions">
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

const Under = ({ uploads, text, bytes }: Parts & { uploads: Uploads }) => {
  const { gap } = text;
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
