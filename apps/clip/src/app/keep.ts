import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { toast } from '@tupa/controls';
import { keep } from '../core/actions';
import { useChanges } from './changes';

/** Keeps addresses and says so. One that is there already is opened instead. */
export function useKeep() {
  const t = useTranslations('said');
  const store = useRecords();
  const navigate = useNavigate();
  const { failed, say } = useChanges();
  return async (addresses: readonly string[]) => {
    try {
      const { added, known, undo } = await keep(store, addresses, today());
      if (added.length) say(t('kept', { count: added.length }), undo);
      else if (known[0]) {
        toast(t('known'));
        if (known.length === 1) void navigate({ to: '/$pageId', params: { pageId: known[0].id } });
      }
      return true;
    } catch (error) {
      failed(error);
      return false;
    }
  };
}
