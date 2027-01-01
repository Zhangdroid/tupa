import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useUploads } from '@tupa/app-web/uploads';
import { formatOf } from '@tupa/app-web/uploads/describe';
import { typeOfFormat } from '@tupa/app-web/uploads/formats';
import { pickFiles, type Picked } from '@tupa/app-web/uploads/pick';
import { toast } from '@tupa/controls';
import { useCallback, useMemo } from 'react';
import { addFiles } from '../core/actions';
import { directory, film } from '../core/model';
import { useAdded } from './library';

/** Adds photos and films: over the queue that survives closing the page, or straight to the samples. */
export function useAddPhotos() {
  const t = useTranslations();
  const store = useRecords();
  const { queue } = useUploads();
  const added = useAdded();
  const add = useCallback(
    async (files: readonly Picked[]) => {
      const types = await Promise.all(
        files.map(async ({ file, name }) => typeOfFormat(await formatOf(file, name))),
      );
      const own = files.filter((_, at) => types[at] === directory || types[at] === film);
      // It would be kept, but nobody would find it here.
      if (own.length < files.length) toast(t('home.others'));
      if (!own.length) return;
      if (queue) return queue.add(own);
      const ids = await addFiles(store, own);
      added(ids);
      toast(t('upload.done', { count: ids.length }));
    },
    [queue, store, added, t],
  );
  return useMemo(
    () => ({
      add,
      pick: (onError: () => void) =>
        pickFiles(
          (files) => void add(files).catch(onError),
          'image/*,image/heic,image/heif,video/*',
        ),
    }),
    [add],
  );
}
