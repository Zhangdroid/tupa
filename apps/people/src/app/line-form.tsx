import { FormSheet, type OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useRecords } from '@tupa/app-web/records';
import {
  Checkbox,
  Segmented,
  SuggestListField,
  TextArea,
  toast,
  type Suggestion,
} from '@tupa/controls';
import { useRef, useState } from 'react';
import { addLine, changeLine, longest, removeLine } from '../core/actions';
import { nextTime } from '../core/calendar';
import { findPeople, type Line, type LineKind, type Person } from '../core/model';
import { useLibrary } from './library';
import { useWords } from './words';
import { useYearly, YearlyField } from './yearly-field';

const asItem = ({ id, name }: Person): Suggestion => ({ id, title: name });

/**
 * One form for whatever is written about someone. The place where someone opens it says what kind it
 * is, so there is nothing to choose.
 */
export function LineForm({
  kind: first,
  line,
  person,
  ...sheet
}: OpenSheet & {
  kind: LineKind;
  line?: Line;
  /** Whom a new one is about. */
  person?: Person;
}) {
  const t = useTranslations();
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  const [kind, setKind] = useState(first);
  const [text, setText] = useState(line?.text ?? '');
  const [error, setError] = useState<string | null>(null);
  const [who, setWho] = useState<Suggestion[]>(() =>
    line
      ? line.people.flatMap((id) => library.byId.get(id) ?? []).map(asItem)
      : person
        ? [asItem(person)]
        : [],
  );
  const [query, setQuery] = useState('');
  const [whoError, setWhoError] = useState<string | null>(null);
  const [pinned, setPinned] = useState(line?.first ?? false);
  const yearly = useYearly(line?.day);
  const field = useRef<HTMLTextAreaElement>(null);
  const chosen = new Set(who.map(({ id }) => id));

  const save = async () => {
    const isSaid = Boolean(text.trim());
    if (!isSaid) {
      setError(t(`error.${kind}`));
      field.current?.focus();
    }
    if (!who.length) setWhoError(t('error.who'));
    if (!isSaid || !who.length || (kind === 'day' && !yearly.check(true))) return false;
    const input = {
      ...{ kind, text, first: pinned, given: line?.given, day: yearly.value },
      people: who.map(({ id }) => id),
    };
    if (line) await changeLine(store, line, input);
    else await addLine(store, input);
    return true;
  };
  const remove = async () => {
    sheet.onClose();
    const undo = await removeLine(store, line!);
    toast(t('common.deleted'), { onUndo: () => void undo() });
  };
  const next = yearly.value && nextTime(yearly.value, day);

  return (
    <FormSheet
      {...sheet}
      title={t(line ? 'line.edit' : `line.new.${kind}`)}
      onSave={save}
      {...(line && { onDelete: () => void remove() })}
    >
      {line && kind !== 'day' && (
        <Segmented
          aria-label={t('line.kind')}
          value={kind}
          items={[
            { value: 'know', label: t('person.know') },
            { value: 'gift', label: t('person.gifts') },
          ]}
          onValueChange={setKind}
        />
      )}
      <TextArea
        ref={field}
        label={t(`line.text.${kind}`)}
        example={t(`line.example.${kind}`)}
        rows={1}
        maxLength={longest.text}
        autoComplete="off"
        value={text}
        error={error}
        onChange={(event) => {
          setText(event.target.value);
          setError(null);
        }}
      />
      {kind === 'day' && (
        <YearlyField label={t('line.when')} field={yearly} isWhole>
          {next &&
            (next.years
              ? t('line.years', { years: next.years, when: words.when(next.day) })
              : t('birthday.next', { day: words.date(next.day) }))}
        </YearlyField>
      )}
      {kind === 'day' && (
        <SuggestListField
          label={t('line.who')}
          error={whoError}
          values={who}
          onValuesChange={(values) => {
            setWho(values);
            setWhoError(null);
          }}
          query={query}
          onQueryChange={setQuery}
          items={(query.trim() ? findPeople(library, query) : [])
            .filter(({ id }) => !chosen.has(id))
            .slice(0, 6)
            .map(asItem)}
          removeLabel={(name) => t('line.without', { name })}
        />
      )}
      {kind === 'know' && (
        <Checkbox checked={pinned} onCheckedChange={setPinned}>
          {t('line.pin')}
        </Checkbox>
      )}
    </FormSheet>
  );
}
