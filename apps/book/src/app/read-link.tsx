import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { Button } from '@tupa/controls';
import type { Book } from '../core/model';

/** The one thing to do with a book: open it where it was closed. */
export function ReadLink({ book: { id, file, page } }: { book: Book }) {
  const t = useTranslations('book');
  const navigate = useNavigate();
  return (
    <Button
      variant="primary"
      onClick={() => void navigate({ to: '/$bookId/read', params: { bookId: id } })}
    >
      {t(file.done ? 'open' : page ? 'goOn' : 'start')}
    </Button>
  );
}
