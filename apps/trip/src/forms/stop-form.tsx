import { IconChoice, TextField, toast, useField } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { stopKinds, type IdeaRecord, type StopRecord, type TripView } from '../core/model';
import { showPlan } from '../plan/day-rail';
import { StopFields, useStop } from './stop-fields';

/** Changes a plan or an idea. New ones come from `AddSheet`. */
export function StopForm({
  open,
  onClose,
  onReopen,
  trip,
  day,
  stop,
  idea,
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  trip: TripView;
  /** The day that an idea moves to. */
  day?: string | undefined;
  stop?: StopRecord;
  idea?: IdeaRecord;
}) {
  const t = useTranslations();
  const formats = useFormats();
  const store = useRecords();
  const what = useField(stop?.payload.title ?? idea?.payload.name ?? '', (value) =>
    value.trim() ? null : t('error.what'),
  );
  const form = useStop({
    trip,
    day,
    stop,
    idea,
    onName: (name) => {
      if (!what.value.trim()) what.setValue(name);
    },
  });
  const { kind } = form.values;
  const existing = stop ?? idea;

  const save = async () => {
    if (!what.check()) return false;
    const saved = await form.save(what.value);
    if (!saved) return false;
    if (saved.added) showPlan(saved.added);
    if (idea && saved.added) {
      const { added } = saved;
      const words = { title: what.value.trim(), day: formats.day(form.values.day) };
      toast(t('ideas.scheduled', words), {
        onUndo: () =>
          void store.write(trip.zoneId, [
            { kind: 'restore', id: idea.id },
            { kind: 'remove', id: added },
          ]),
      });
    }
    if (stop && saved.opened) {
      const { opened } = saved;
      toast(t('stop.isIdea'), {
        onUndo: () =>
          void store.write(trip.zoneId, [
            { kind: 'restore', id: stop.id },
            { kind: 'remove', id: opened },
          ]),
      });
    }
    return true;
  };
  const remove = async (id: string) => {
    onClose();
    await store.write(trip.zoneId, [{ kind: 'remove', id }]);
    toast(t('common.deleted'), {
      onUndo: () => void store.write(trip.zoneId, [{ kind: 'restore', id }]),
    });
  };

  return (
    <FormSheet
      open={open}
      onClose={onClose}
      onReopen={onReopen}
      title={t(stop || day ? 'form.editStop' : 'form.editIdea')}
      locked={trip.readOnly ? t('trip.lookOnly') : undefined}
      onSave={save}
      {...(existing ? { onDelete: () => void remove(existing.id) } : {})}
    >
      <TextField
        label={t('form.what')}
        example={t(`example.${kind}`)}
        autoComplete="off"
        maxLength={300}
        {...what.props}
      />
      <IconChoice
        aria-label={t('form.kind')}
        value={kind}
        onValueChange={(kind) => form.set({ kind })}
        items={stopKinds.map((value) => ({
          value,
          label: t(`kind.${value}`),
          icon: kindIcons[value],
        }))}
      />
      <StopFields form={form} />
    </FormSheet>
  );
}
