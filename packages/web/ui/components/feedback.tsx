import { Button, Progress } from '@tupa/controls';
import { useEffect, useState } from 'react';
import './feedback.css';

/** A fast read says nothing. Only show progress that the source actually reported. */
export function Loading({ message, progress }: { message: string; progress?: number | undefined }) {
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const timer = setTimeout(() => setVisible(true), 800);
    return () => clearTimeout(timer);
  }, []);
  return (
    <div role="status" aria-busy={!visible}>
      {visible && (
        <div className="a-feedback">
          <p>{message}</p>
          {progress !== undefined && <Progress aria-label={message} value={progress} />}
        </div>
      )}
    </div>
  );
}

export function LoadFailure({
  title,
  heading: Heading = 'h2',
  detail,
  action,
  retry,
  busy = false,
  loading,
}: {
  title: string;
  heading?: 'h1' | 'h2';
  detail?: string;
  action: string;
  retry: () => void;
  busy?: boolean;
  loading?: string;
}) {
  return (
    <div className="a-feedback">
      <div role="alert">
        <Heading className="t-heading">{title}</Heading>
        {detail && <p>{detail}</p>}
      </div>
      <Button disabled={busy} aria-busy={busy} onClick={retry}>
        <span className="a-feedback-action">
          <span aria-hidden={busy && !!loading}>{action}</span>
          {loading && <span aria-hidden={!busy}>{loading}</span>}
        </span>
      </Button>
    </div>
  );
}
