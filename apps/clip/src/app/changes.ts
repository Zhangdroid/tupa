import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { today } from '@tupa/app-web/time';
import { toast } from '@tupa/controls';
import { setLoved, setRead, type Undo } from '../core/actions';
import type { Page } from '../core/model';

/** Changes that need no form. Each says what happened and can be taken back. */
export function useChanges() {
  const t = useTranslations();
  const store = useRecords();
  const failed = (error: unknown) => {
    console.error(error);
    toast(t('common.saveFailed'));
  };
  const say = (message: string, undo: Undo) =>
    toast(message, { onUndo: () => void undo().catch(failed) });
  return {
    failed,
    say,
    finish: async (page: Page, isRead = true) => {
      try {
        const undo = await setRead(store, page, isRead ? today() : '');
        say(t(isRead ? 'said.read' : 'said.back'), undo);
      } catch (error) {
        failed(error);
      }
    },
    love: (page: Page) => void setLoved(store, page, !page.loved).catch(failed),
  };
}
