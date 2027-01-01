import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import { Checkbox, RadioGroup, toast } from '@tupa/controls';
import { useState } from 'react';
import { takeBreak } from '../core/actions';
import { firstMissed, isResting, type Habit } from '../core/model';
import { useKept } from './keep';
import { useWords } from './words';

/** Nothing is counted for a while, for one habit or for all of them. */
export function BreakSheet({ habit, ...sheet }: OpenSheet & { habit: Habit }) {
  const t = useTranslations('rest');
  const store = useRecords();
  const { house, now } = useKept();
  const words = useWords();
  // Who has been ill for three days thinks of it on the fourth.
  const missed = firstMissed(habit, now);
  const [from, setFrom] = useState(now);
  const [isAll, setAll] = useState(false);
  const others = house.habits.filter((one) => one !== habit && !isResting(one, now));
  const save = async () => {
    const some = isAll ? [habit, ...others] : [habit];
    const undo = await takeBreak(store, some, from);
    toast(t('taken', { count: some.length, title: habit.title }), { onUndo: () => void undo() });
  };
  return (
    <FormSheet {...sheet} title={t('take')} saveLabel={t('take')} onSave={save}>
      <p className="h-note">{t('body')}</p>
      {missed && (
        <RadioGroup
          aria-label={t('from')}
          value={from}
          onValueChange={setFrom}
          items={[
            { value: now, label: t('today') },
            { value: missed, label: t('sinceMissed', { day: words.short(missed) }) },
          ]}
        />
      )}
      {others.length > 0 && (
        <Checkbox checked={isAll} onCheckedChange={setAll}>
          {t('all')}
        </Checkbox>
      )}
    </FormSheet>
  );
}
