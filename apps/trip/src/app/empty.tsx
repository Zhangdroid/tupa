import { Button } from '@tupa/controls';

/** Says what belongs here and offers the one thing to do next. */
export function Empty({
  title,
  body,
  action,
  onAction,
}: {
  title: string;
  body: string;
  action?: string;
  onAction?: () => void;
}) {
  return (
    <div className="empty">
      <h2>{title}</h2>
      <p>{body}</p>
      {action && onAction && <Button onClick={onAction}>{action}</Button>}
    </div>
  );
}
