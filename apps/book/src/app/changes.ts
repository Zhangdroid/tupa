import { useTranslations } from '@tupa/app-web/i18n';
import { toast } from '@tupa/controls';
import type { Undo } from '../core/actions';

/** Says what happened to a change, and offers to take it back. */
export function useChanges() {
  const t = useTranslations();
  const failed = (error: unknown) => {
    console.error(error);
    toast(t('common.saveFailed'));
  };
  const say = (message: string, undo: Undo) =>
    toast(message, { onUndo: () => void undo().catch(failed) });
  return { failed, say };
}
