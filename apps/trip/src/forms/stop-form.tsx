import { IconChoice, TextField, toast, useField } from '@tupa/controls';
import { FormSheet } from '@tupa/app-web/form';
import { useState } from 'react';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { useFormats } from '../app/format';
import { kindIcons } from '../app/kinds';
import { stopKinds, type IdeaRecord, type StopRecord, type TripView } from '../core/model';
import { papersOf } from '../core/papers';
import { Papers } from './papers';
import type { FormRequest } from './sheets';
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
  onShow,
}: {
  open: boolean;
  onClose: () => void;
  onReopen?: (() => void) | undefined;
  trip: TripView;
  /** The day that an idea moves to. */
  day?: string | undefined;
  stop?: StopRecord;
  idea?: IdeaRecord;
  onShow?: (request: FormRequest) => void;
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
  const [dayBefore] = useState(stop ? form.values.day : '');

  const save = async () => {
    if (!what.check()) return false;
    const saved = await form.save(what.value);
    if (!saved) return false;
    const { day } = form.values;
    const moves = Boolean(day) && day !== dayBefore;
    // Whoever moves a plan sees where it went.
    const shown = saved.added ?? (moves ? stop?.id : undefined);
    if (shown) showPlan(shown);
    toast(
      stop && saved.opened
        ? t('stop.isIdea')
        : moves
          ? t('ideas.scheduled', { title: what.value.trim(), day: formats.day(day) })
          : t('common.saved'),
      { onUndo: () => void saved.undo() },
    );
    return true;
  };
  const remove = async (id: string) => {
    onClose();
    // Its tickets go and come back with it.
    const ids = [id, ...papersOf(trip, id).map((paper) => paper.id)];
    await store.write(
      trip.zoneId,
      ids.map((id) => ({ kind: 'remove', id })),
    );
    toast(t('common.deleted'), {
      onUndo: async () => {
        await store.write(
          trip.zoneId,
          ids.map((id) => ({ kind: 'restore', id })),
        );
        // Whoever scrolled on sees that it is back.
        showPlan(id);
      },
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
      {/* A plan shows them before its form opens. An idea has no other page. */}
      {idea && onShow && <Papers trip={trip} plan={idea.id} show={onShow} />}
    </FormSheet>
  );
}
