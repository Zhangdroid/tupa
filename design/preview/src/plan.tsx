import {
  Button,
  DateField,
  DateRangeField,
  IconChoice,
  SelectField,
  Sheet,
  SuggestField,
  type Suggestion,
  SuggestListField,
  TextField,
  TimeField,
} from '@tupa/controls';
import { useEffect, useState } from 'react';
import { useLanguage, useMessages } from './messages';

const kinds = [
  { value: 'activity', icon: 'ticket' },
  { value: 'food', icon: 'bowl' },
  { value: 'stay', icon: 'bed' },
  { value: 'flight', icon: 'plane' },
  { value: 'train', icon: 'train' },
  { value: 'transport', icon: 'car' },
] as const;
const tripDays = Array.from(
  { length: 7 },
  (_, index) => `2027-04-${String(5 + index).padStart(2, '0')}`,
);

/** Stands in for a server that answers after a moment. */
const useSearch = (query: string, places: readonly Suggestion[]) => {
  const [items, setItems] = useState<Suggestion[]>([]);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const text = query.trim().toLowerCase();
    setBusy(Boolean(text));
    const timer = setTimeout(
      () => {
        setItems(text ? places.filter(({ title }) => title.toLowerCase().includes(text)) : []);
        setBusy(false);
      },
      text ? 260 : 0,
    );
    return () => clearTimeout(timer);
  }, [places, query]);
  return { items, busy };
};

/** The fields of a travel plan. They work the same on a page and in a sheet. */
export const PlanFields = () => {
  const t = useMessages().plan;
  const locale = useLanguage();
  const [places, setPlaces] = useState<Suggestion[]>(() => t.places.slice(0, 2));
  const [query, setQuery] = useState('');
  const [place, setPlace] = useState('');
  const [kind, setKind] = useState<(typeof kinds)[number]['value']>('activity');
  const [start, setStart] = useState('10:00');
  const list = useSearch(query, t.places);
  const single = useSearch(place, t.places);
  return (
    <>
      <SuggestListField
        label={t.where}
        example={t.whereExample}
        values={places}
        onValuesChange={setPlaces}
        query={query}
        onQueryChange={setQuery}
        removeLabel={t.remove}
        {...list}
        {...(list.items.length ? { note: t.source } : {})}
      />
      <DateRangeField
        startLabel={t.start}
        endLabel={t.end}
        locale={locale}
        defaultValue={{ start: '2027-04-05', end: '2027-04-11' }}
        clearLabel={t.clear}
        summary={(from, to) => t.nights(Math.round((Date.parse(to) - Date.parse(from)) / 864e5))}
      />
      <IconChoice
        aria-label={t.kind}
        value={kind}
        onValueChange={setKind}
        items={kinds.map((kind) => ({ ...kind, label: t.kinds[kind.value] }))}
      />
      <DateField
        label={t.day}
        locale={locale}
        defaultValue="2027-04-06"
        marked={tripDays}
        clearLabel={t.clear}
      />
      {(kind === 'flight' || kind === 'train') && <TextField label={t.number} autoComplete="off" />}
      {kind !== 'stay' && (
        <div className="pair">
          <TimeField
            label={t.starts}
            locale={locale}
            value={start}
            onValueChange={setStart}
            clearLabel={t.clear}
          />
          <TimeField
            label={t.ends}
            locale={locale}
            from={start || undefined}
            defaultValue="11:30"
            clearLabel={t.clear}
          />
        </div>
      )}
      <SuggestField
        label={t.place}
        icon="pin"
        value={place}
        onValueChange={setPlace}
        onPick={(item) => setPlace(item.title)}
        {...single}
      />
      <div className="pair">
        <SelectField
          label={t.money}
          defaultValue="JPY"
          items={['JPY', 'CNY', 'USD', 'EUR', 'GBP', 'AUD', 'KRW', 'THB'].map((value) => ({
            value,
            label: value,
            detail: new Intl.DisplayNames(locale, { type: 'currency' }).of(value) ?? value,
          }))}
        />
        <TextField label={t.budget} inputMode="decimal" autoComplete="off" />
      </div>
    </>
  );
};

export const PlanSheet = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const t = useMessages();
  return (
    <Sheet
      id="plan"
      open={open}
      onOpenChange={onOpenChange}
      title={t.plan.title}
      footer={
        <Button variant="primary" onClick={() => onOpenChange(false)}>
          {t.plan.save}
        </Button>
      }
    >
      <div className="form">
        <PlanFields />
      </div>
    </Sheet>
  );
};
