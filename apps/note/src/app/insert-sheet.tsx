import type { OpenSheet } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { Button, Icon, SearchField, Sheet } from '@tupa/controls';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Kind, Thing } from '../core/things';
import { byNearness, Small, useFound } from './found';
import { useWords } from './words';

/** The order of the kinds. What people put into notes most stands first. */
const order: Kind[] = ['trip', 'photo', 'note', 'book', 'plan', 'place', 'person'];
const placeIn = (kind: Kind) => (order.indexOf(kind) + 1 || order.length + 1) - 1;
/** So many of one kind before the button for all of them. */
const few = 3;
const many = 40;

/** Finds anything of this person and hands it over. Without a search it shows the last ones of each kind. */
export function InsertSheet({
  open,
  onClose,
  onPick,
  onPhoto,
  onTable,
  onLine,
  onNote,
  without,
}: OpenSheet & {
  /** Chooses a photo that is not in Tupa yet. */
  onPhoto: () => void;
  onTable: () => void;
  onLine: () => void;
  /** Begins another note, whose card then stands in this one. */
  onNote: () => void;
  onPick: (thing: Thing) => void;
  /** The note that is open can't hold itself. */
  without?: string | undefined;
}) {
  const t = useTranslations('insert');
  const short = useTranslations();
  const [q, setQ] = useState('');
  const [kind, setKind] = useState<Kind>();
  const { late, found } = useFound(q, without);
  const kinds = useMemo(
    () =>
      [...Map.groupBy(found, (thing) => thing.kind)]
        .map(([kind, some]) => ({ kind, some }))
        .sort((a, b) => placeIn(a.kind) - placeIn(b.kind)),
    [found],
  );
  const [drawn, setDrawn] = useState(many);
  useEffect(() => setDrawn(many), [kind, late]);
  const pick = (thing: Thing) => {
    onPick(thing);
    onClose();
  };
  const isSearch = Boolean(late.trim());
  const flat = isSearch ? found : kind && found.filter((thing) => thing.kind === kind);
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={kind && !isSearch ? t(`all.${kind}`) : t('title')}
    >
      <div className="n-insert">
        <SearchField
          label={t('search')}
          clearLabel={t('clear')}
          value={q}
          onValueChange={setQ}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && isSearch && found[0] && !event.nativeEvent.isComposing)
              pick(found[0]);
          }}
        />
        {!flat && (
          <div className="n-makes">
            {(
              [
                [short('slash.photo'), 'camera', onPhoto, t('photo')],
                [short('slash.table'), 'table', onTable, t('table')],
                [short('slash.line'), 'minus', onLine],
                [short('note.new'), 'notebook', onNote],
              ] as const
            ).map(([name, icon, make, full]) => (
              <button
                key={name}
                type="button"
                className="n-device"
                aria-label={full}
                onClick={make}
              >
                <span className="n-small">
                  <Icon name={icon} />
                </span>
                <b>{name}</b>
              </button>
            ))}
          </div>
        )}
        {flat ? (
          <>
            {kind && !isSearch && (
              <Button onClick={() => setKind(undefined)}>
                <Icon name="left" />
                {t('everything')}
              </Button>
            )}
            {flat.length ? (
              <>
                <List things={flat.slice(0, drawn)} withKind={isSearch} onPick={pick} />
                <End
                  key={drawn}
                  isOver={drawn >= flat.length}
                  onSeen={() => setDrawn(drawn + many)}
                />
              </>
            ) : (
              <p className="n-none" role="status">
                {t('nothing', { q: late.trim() })}
              </p>
            )}
          </>
        ) : (
          kinds.map(({ kind, some }) => (
            <section key={kind}>
              <header>
                <h3 className="t-heading">{t(`all.${kind}`)}</h3>
                {some.length > few && (
                  <button
                    type="button"
                    aria-label={`${t(`all.${kind}`)}, ${t('more', { count: some.length })}`}
                    onClick={() => setKind(kind)}
                  >
                    {t('more', { count: some.length })}
                    <Icon name="right" />
                  </button>
                )}
              </header>
              <List
                things={(kind === 'trip' ? byNearness(some) : some).slice(0, few)}
                withKind={false}
                onPick={pick}
              />
            </section>
          ))
        )}
        {!flat && !kinds.length && <p className="n-none">{t('empty')}</p>}
        <span className="a-unseen" role="status">
          {isSearch && found.length ? t('found', { count: found.length }) : ''}
        </span>
      </div>
    </Sheet>
  );
}

function List({
  things,
  withKind,
  onPick,
}: {
  things: readonly Thing[];
  /** Things of several kinds stand together, so each says what it is. */
  withKind: boolean;
  onPick: (thing: Thing) => void;
}) {
  const words = useWords();
  return (
    <ul>
      {things.map((thing) => {
        return (
          <li key={thing.id}>
            <button type="button" onClick={() => onPick(thing)}>
              <Small thing={thing} />
              <span>
                <b>{words.name(thing)}</b>
                <small>
                  {(withKind
                    ? [words.kind(thing), ...words.facts(thing)]
                    : words.facts(thing)
                  ).join(' · ') || words.changed(thing)}
                </small>
              </span>
            </button>
          </li>
        );
      })}
    </ul>
  );
}

/** Draws the next ones before someone reaches the end. */
function End({ isOver, onSeen }: { isOver: boolean; onSeen: () => void }) {
  const end = useRef<HTMLDivElement>(null);
  const seen = useRef(onSeen);
  useEffect(() => {
    if (isOver) return;
    const watch = new IntersectionObserver(([entry]) => entry!.isIntersecting && seen.current());
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [isOver]);
  return <div ref={end} />;
}
