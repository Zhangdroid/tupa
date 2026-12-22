import {
  Button,
  Ground,
  Headline,
  HoldButton,
  Icon,
  IconButton,
  Niche,
  SearchField,
  Segmented,
  Sheet,
  toast,
  Words as Emphasis,
} from '@tupa/controls';
import type { InventoryItem, InventoryQuery, InventoryZone } from '@tupa/schemas/inventory';
import {
  type KeyboardEvent,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useAccount } from '@tupa/account/react';
import { emptyBin, moveToBin, takeOut } from './bin';
import { Detail } from './detail';
import { fillThumbnails } from './files';
import { contentsOf, describeType, kindsIn, thingsIn, type Kind } from './kinds';
import { appScopes, openThings, readersOf, type Reader } from './readers';
import { Thumb } from './thumb';
import { type Overview, useList, useOverview, useSteady } from './use-data';
import { useWords, type Words } from './words';
import { useUploads } from '../uploads';
import { UploadPanel } from '../uploads/panel';
import { pickFiles } from '../uploads/pick';

export type Who = 'all' | 'people' | 'apps';
export interface Filter {
  kind?: string | undefined;
  who?: Who | undefined;
  /** The ID of a zone, to look inside a trip. */
  inside?: string | undefined;
  /** Show what was deleted instead. */
  bin?: true | undefined;
}

const noApps: never[] = [];

export const DataPage = ({
  user,
  filter,
  onFilter,
}: {
  user: string;
  filter: Filter;
  onFilter: (next: Filter) => void;
}) => {
  const { queue, uploads } = useUploads();
  const [edits, setEdits] = useState(0);
  const version = useSteady(uploads.changes, 2500) + edits;
  const onChange = useCallback(() => setEdits((count) => count + 1), []);
  const { overview, failed, retry } = useOverview(user, version);
  const words = useWords(overview?.apps ?? noApps);
  const { text } = words;
  const { account } = useAccount();
  const hasPhotos = overview?.inventory.zones.some(({ types }) =>
    types.some(({ type }) => type === 'tupa.photo'),
  );
  useEffect(() => {
    if (!account || !hasPhotos) return;
    const stop = new AbortController();
    // What the person looks at loads first.
    const start = setTimeout(() => {
      fillThumbnails(account.client, stop.signal).catch(() => {});
    }, 3000);
    return () => {
      clearTimeout(start);
      stop.abort();
    };
  }, [account, hasPhotos]);
  const isEmpty = overview?.inventory.zones.every(({ types }) => !types.length);
  return (
    <main className="thd" data-page>
      <header className="thd-head">
        <Headline as="h1" of={text.title} lit />
        <p className="t-lead" role="status">
          {overview ? <Summary overview={overview} words={words} /> : '\u00a0'}
        </p>
      </header>
      <UploadPanel words={words} />
      {overview && filter.bin ? (
        <Bin
          overview={overview}
          version={version}
          words={words}
          onChange={onChange}
          onLeave={() => onFilter({})}
        />
      ) : overview && isEmpty ? (
        !uploads.waiting && (
          <Nothing title={text.empty} hint={text.emptyHint}>
            <Button variant="primary" onClick={() => pickFiles((files) => void queue?.add(files))}>
              {text.add}
            </Button>
            <Button onClick={() => onFilter({ bin: true })}>{text.bin}</Button>
          </Nothing>
        )
      ) : overview ? (
        <Shelf
          overview={overview}
          version={version}
          words={words}
          filter={filter}
          onFilter={onFilter}
          onChange={onChange}
        />
      ) : (
        failed && (
          <Nothing title={text.failed} hint={text.failedHint}>
            <Button onClick={retry}>{text.retry}</Button>
          </Nothing>
        )
      )}
    </main>
  );
};

const Nothing = ({
  title,
  hint,
  children,
}: {
  title: string;
  hint: string;
  children?: React.ReactNode;
}) => (
  <div className="th-empty">
    <h2 className="t-heading">{title}</h2>
    <p>{hint}</p>
    {children}
  </div>
);

/** How much there is, and who else can open it. */
const Summary = ({ overview, words }: { overview: Overview; words: Words }) => {
  const { text, gap } = words;
  const { zones } = overview.inventory;
  const things = zones.reduce((sum, zone) => sum + thingsIn(zone), 0);
  const bytes = zones.reduce((sum, zone) => sum + zone.bytes, 0);
  const { count, readers } = openThings(zones, overview.doors);
  // Links come last, where their words stand inside the sentence.
  const links = readers.some(({ kind }) => kind === 'link');
  const known = readers.filter(({ kind }) => kind !== 'link').map(words.reader);
  const link = known.length ? text.link.charAt(0).toLowerCase() + text.link.slice(1) : text.link;
  const names = [...new Set(known), ...(links ? [link] : [])];
  const changed = Math.max(...zones.map(({ changedAt }) => changedAt ?? 0));
  if (!things) return '\u00a0';
  return (
    <>
      <Emphasis of={text.total(things, words.bytes(bytes))} />
      {gap}
      <Emphasis
        of={
          count
            ? text.openTo(
                names.length > 2 ? text.andMore(names[0]!, names.length - 1) : words.list(names),
                count,
              )
            : text.onlyYou
        }
      />
      {changed > 0 && gap + text.lastChange(words.ago(changed))}
    </>
  );
};

/** One opening in the wall for each kind of thing. The light is on in the chosen one. */
const Kinds = ({
  kinds,
  total,
  chosen,
  onChoose,
  words,
}: {
  kinds: readonly Kind[];
  total: number;
  chosen: string | undefined;
  onChoose: (kind: string | undefined) => void;
  words: Words;
}) => {
  const wall = useRef<HTMLDivElement>(null);
  const [light, setLight] = useState<number>();
  const items = [
    { id: undefined, icon: 'arch' as const, name: words.text.all, count: total },
    ...kinds.map((kind) => ({ ...kind, name: words.kind(kind) })),
  ];
  const at = Math.max(
    0,
    items.findIndex(({ id }) => id === chosen),
  );
  useEffect(() => {
    const element = wall.current!;
    const measure = () => {
      const button = element.querySelector<HTMLElement>('[aria-checked="true"]');
      if (button) setLight(button.offsetLeft + button.offsetWidth / 2);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [at, items.length]);
  const onKeyDown = (event: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[event.key];
    if (!step) return;
    event.preventDefault();
    const next = (at + step + items.length) % items.length;
    onChoose(items[next]!.id);
    wall.current!.querySelectorAll<HTMLElement>('button')[next]?.focus();
  };
  return (
    <div className="thd-wall">
      <div
        ref={wall}
        role="radiogroup"
        aria-label={words.text.kinds}
        className="thd-kinds"
        onKeyDown={onKeyDown}
      >
        {items.map(({ id, icon, name, count }, index) => (
          <button
            key={id ?? ''}
            type="button"
            role="radio"
            aria-checked={index === at}
            tabIndex={index === at ? 0 : -1}
            onClick={() => onChoose(id)}
          >
            <Niche icon={icon} lit={index === at} />
            <span>
              {name}
              <small>{count.toLocaleString(words.language)}</small>
            </span>
          </button>
        ))}
      </div>
      <Ground {...(light === undefined ? {} : { light: `${light}px` })} />
    </div>
  );
};

const Shelf = ({
  overview: { inventory, doors, assistant, apps },
  version,
  words,
  filter,
  onFilter,
  onChange,
}: {
  overview: Overview;
  version: number;
  words: Words;
  filter: Filter;
  onFilter: (next: Filter) => void;
  /** After something was deleted or an access ended. */
  onChange: () => void;
}) => {
  const { text } = words;
  const { account } = useAccount();
  const [search, setSearch] = useState('');
  const q = useDeferredValue(search.trim());
  const zones = useMemo(() => new Map(inventory.zones.map((zone) => [zone.id, zone])), [inventory]);
  const place = useMemo(() => {
    const zone = filter.inside ? zones.get(filter.inside) : undefined;
    return zone && contentsOf(zone);
  }, [filter.inside, zones]);
  const shown = useMemo(() => (place ? [place] : inventory.zones), [inventory, place]);
  const kinds = useMemo(() => kindsIn(shown), [shown]);
  const kind = kinds.find(({ id }) => id === filter.kind);
  const who = filter.who ?? 'all';
  const total = place
    ? place.types.reduce((sum, { count }) => sum + count, 0)
    : shown.reduce((sum, zone) => sum + thingsIn(zone), 0);

  const view = kind || place ? 'entries' : 'things';
  const query = useMemo((): InventoryQuery => {
    const within = who === 'apps' ? appScopes(shown, doors, view) : undefined;
    return {
      view,
      ...(kind ? { types: kind.types } : {}),
      ...(q ? { q } : {}),
      ...(who === 'people' ? { shared: true as const } : {}),
      ...(within
        ? { within: place && !within[0]?.zoneId && within.length ? [{ zoneId: place.id }] : within }
        : place
          ? { within: [{ zoneId: place.id }] }
          : {}),
    };
  }, [doors, kind, place, q, shown, view, who]);
  const { list, failed, more, retry } = useList(query, version);

  // The sheet keeps its content while it closes.
  const [open, setOpen] = useState<InventoryItem>();
  const [isOpen, setIsOpen] = useState(false);
  const openItem = (item: InventoryItem) => {
    setOpen(item);
    setIsOpen(true);
  };
  const readersFor = ({ record }: InventoryItem) => {
    const zone = zones.get(record.zoneId);
    if (!zone) return [];
    return readersOf(zone, doors, zone.header?.id === record.id ? undefined : record);
  };
  const zone = open && zones.get(open.record.zoneId);
  const standsForAll = Boolean(open && zone?.header?.id === open.record.id);
  const app = open && appFor(open, zone, apps);
  // What is inside a trip is deleted in its app, which knows what else hangs on it.
  const canDelete =
    zone && (zone.personal ? open?.record.type !== 'tupa.relation' : standsForAll) && account;
  const remove = async ({ record }: InventoryItem) => {
    const { client } = account!;
    const name = words.title(record);
    setIsOpen(false);
    try {
      await moveToBin(client, record, standsForAll);
      const onUndo = () => void takeOut(client, record).then(onChange, () => toast(text.notBack));
      toast(text.movedToBin(name), { onUndo });
      if (filter.inside === record.zoneId) onFilter({ who: filter.who });
    } catch {
      toast(text.notMoved);
    }
    onChange();
  };

  return (
    <>
      <Kinds
        kinds={kinds}
        total={total}
        chosen={kind?.id}
        onChoose={(next) => onFilter({ ...filter, kind: next })}
        words={words}
      />
      <div className="thd-tools">
        <Segmented
          aria-label={text.who}
          surface="bar"
          value={who}
          onValueChange={(next) => onFilter({ ...filter, who: next === 'all' ? undefined : next })}
          items={[
            { value: 'all', label: text.anyone },
            { value: 'people', label: text.shared },
            { value: 'apps', label: text.apps },
          ]}
        />
        <div className="thd-find">
          <SearchField
            label={text.search}
            clearLabel={text.clear}
            value={search}
            onValueChange={setSearch}
          />
          <IconButton icon="trash" label={text.bin} onClick={() => onFilter({ bin: true })} />
        </div>
      </div>
      {place && (
        <div className="thd-place">
          <h2 className="t-heading">{text.insideOf(nameOf(place, words))}</h2>
          <Button onClick={() => onFilter({ who: filter.who })}>{text.leave}</Button>
        </div>
      )}
      {list ? (
        <section key={list.key} className="thd-arrive" aria-live="polite">
          {list.items.length ? (
            <Items
              items={list.items.filter(({ record }) => record.id !== place?.header?.id)}
              asWall={kind?.id === 'photos'}
              zones={zones}
              inside={place?.id}
              readersFor={readersFor}
              onOpen={openItem}
              words={words}
            />
          ) : q ? (
            <Nothing title={text.notFound} hint={text.notFoundHint} />
          ) : who === 'people' ? (
            <Nothing title={text.nobody} hint={text.nobodyHint} />
          ) : who === 'apps' ? (
            <Nothing title={text.noApps} hint={text.noAppsHint} />
          ) : (
            <Nothing title={text.empty} hint={text.emptyHint} />
          )}
          {list.next && <More onSeen={more} />}
        </section>
      ) : (
        failed && (
          <Nothing title={text.failed} hint={text.failedHint}>
            <Button onClick={retry}>{text.retry}</Button>
          </Nothing>
        )
      )}
      <Sheet
        open={isOpen}
        onOpenChange={setIsOpen}
        title={open ? words.title(open.record) : ''}
        footer={
          app && (
            <Button variant="primary" onClick={() => location.assign(app.href)}>
              {text.openIn(app.names?.[words.language] ?? app.name)}
            </Button>
          )
        }
      >
        {open && zone && (
          <Detail
            key={open.record.id}
            item={open}
            zone={zone}
            readers={readersFor(open)}
            assistant={assistant}
            inside={standsForAll ? kindsIn([contentsOf(zone)]) : undefined}
            onInside={() => {
              setIsOpen(false);
              setSearch('');
              onFilter({ inside: zone.id });
              scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onEnded={onChange}
            onDelete={canDelete ? () => void remove(open) : undefined}
            words={words}
          />
        )}
      </Sheet>
    </>
  );
};

/** What was deleted, until it is brought back or erased. */
const Bin = ({
  overview: { inventory },
  version,
  words,
  onChange,
  onLeave,
}: {
  overview: Overview;
  version: number;
  words: Words;
  onChange: () => void;
  onLeave: () => void;
}) => {
  const { text } = words;
  const { account } = useAccount();
  const zones = useMemo(() => new Map(inventory.zones.map((zone) => [zone.id, zone])), [inventory]);
  const { list, failed, more, retry } = useList('bin', version);
  const [open, setOpen] = useState<InventoryItem>();
  const [isOpen, setIsOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const zone = open && zones.get(open.record.zoneId);
  const run = async (work: () => Promise<void>, done: string, problem: string) => {
    setBusy(true);
    try {
      await work();
      setIsOpen(false);
      toast(done);
    } catch {
      toast(problem);
    } finally {
      setBusy(false);
      onChange();
    }
  };
  const client = account?.client;
  return (
    <>
      <div className="thd-place">
        <h2 className="t-heading">{text.bin}</h2>
        <Button onClick={onLeave}>{text.leave}</Button>
      </div>
      {list ? (
        <section className="thd-arrive" aria-live="polite">
          {list.items.length ? (
            <>
              <div className="thd-place">
                <p className="th-hint">{text.binLead}</p>
                <HoldButton
                  disabled={busy || !client}
                  onConfirm={() => void run(() => emptyBin(client!), text.erased, text.notErased)}
                >
                  {busy ? text.erasing : text.holdToEmpty}
                </HoldButton>
              </div>
              <Items
                items={list.items}
                asWall={false}
                zones={zones}
                inside={undefined}
                readersFor={undefined}
                onOpen={(item) => {
                  setOpen(item);
                  setIsOpen(true);
                }}
                words={words}
              />
            </>
          ) : (
            <Nothing title={text.binEmpty} hint={text.binEmptyHint} />
          )}
          {list.next && <More onSeen={more} />}
        </section>
      ) : (
        failed && (
          <Nothing title={text.failed} hint={text.failedHint}>
            <Button onClick={retry}>{text.retry}</Button>
          </Nothing>
        )
      )}
      <Sheet
        open={isOpen}
        onOpenChange={setIsOpen}
        title={open ? words.title(open.record) : ''}
        footer={
          open &&
          client && (
            <div className="thd-foot">
              <HoldButton
                disabled={busy}
                onConfirm={() =>
                  void run(
                    () => client.erase({ zoneId: open.record.zoneId, id: open.record.id }),
                    text.erased,
                    text.notErased,
                  )
                }
              >
                {text.holdToErase}
              </HoldButton>
              <Button
                variant="primary"
                disabled={busy}
                onClick={() =>
                  void run(
                    () => takeOut(client, open.record),
                    text.isBack(words.title(open.record)),
                    text.notBack,
                  )
                }
              >
                {text.bringBack}
              </Button>
            </div>
          )
        }
      >
        {open && zone && (
          <Detail
            key={open.record.id}
            item={open}
            zone={zone}
            readers={[]}
            assistant={undefined}
            inside={undefined}
            onInside={() => {}}
            onEnded={onChange}
            onDelete={undefined}
            isDeleted
            words={words}
          />
        )}
      </Sheet>
    </>
  );
};

const nameOf = (zone: InventoryZone, words: Words) =>
  zone.header ? words.title(zone.header) : zone.name;

/** The installed app that shows this, and where. */
function appFor(item: InventoryItem, zone: InventoryZone | undefined, apps: Overview['apps']) {
  const { type } = item.record;
  const main = zone?.header ?? item.record;
  const path = main.type === 'tupa.trip' ? 'trip' : /^app\.([a-z][a-z0-9-]*)\./.exec(type)?.[1];
  const app = apps.find((one) => one.path === path);
  if (!app) return;
  return { ...app, href: path === 'trip' ? `/trip/${main.id}` : `/${path}/` };
}

/** Loads the next page a little before the end of the list is in view. */
const More = ({ onSeen }: { onSeen: () => void }) => {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const seen = new IntersectionObserver(([entry]) => entry!.isIntersecting && onSeen(), {
      rootMargin: '600px',
    });
    seen.observe(ref.current!);
    return () => seen.disconnect();
  }, [onSeen]);
  return <div ref={ref} className="thd-more" />;
};

const Items = ({
  items,
  asWall,
  zones,
  inside,
  readersFor,
  onOpen,
  words,
}: {
  items: readonly InventoryItem[];
  /** Photos are recognized by sight, so they stand side by side. */
  asWall: boolean;
  zones: ReadonlyMap<string, InventoryZone>;
  inside: string | undefined;
  /** Missing in the bin, where nobody opens anything. */
  readersFor: ((item: InventoryItem) => Reader[]) | undefined;
  onOpen: (item: InventoryItem) => void;
  words: Words;
}) => {
  const { text } = words;
  if (asWall)
    return (
      <ul className="thd-photos">
        {items.map((item) => {
          const readers = readersFor?.(item) ?? [];
          const name = `${words.title(item.record)}, ${words.dayOf(item)}`;
          return (
            <li key={item.record.zoneId + item.record.id}>
              <button type="button" aria-label={name} onClick={() => onOpen(item)}>
                <Thumb item={item} icon="photo" />
                <small>
                  {words.dayOf(item)}
                  {readers.length > 0 && <Icon name="arch" />}
                </small>
              </button>
            </li>
          );
        })}
      </ul>
    );
  return (
    <ul className="thd-list">
      {items.map((item) => {
        const { record, occurred, bytes } = item;
        const zone = zones.get(record.zoneId);
        const isWhole = zone?.header?.id === record.id;
        const readers = readersFor?.(item) ?? [];
        const names = [...new Set(readers.map(words.reader))];
        const title = words.title(record);
        const typeName = words.typeName(record.type);
        const about = [
          typeName !== title && typeName,
          isWhole && zone
            ? text.entries(contentsOf(zone).types.reduce((sum, { count }) => sum + count, 0))
            : readersFor && zone && !zone.personal && zone.id !== inside && nameOf(zone, words),
          bytes !== null && words.bytes(bytes),
        ].filter(Boolean);
        return (
          <li key={record.zoneId + record.id}>
            <button type="button" onClick={() => onOpen(item)}>
              <time dateTime={occurred}>{words.dayOf(item)}</time>
              <Thumb item={item} icon={describeType(record.type).icon} />
              <span className="thd-name">
                <strong>{title}</strong>
                <small>
                  {about.join(' · ')}
                  <span className="thd-when">
                    {about.length > 0 && ' · '}
                    {words.dayOf(item)}
                  </span>
                </small>
              </span>
              {readersFor && (
                <span className="thd-who" data-open={names.length ? '' : undefined}>
                  <Icon name="arch" />
                  {names.length
                    ? names.slice(0, 2).join(', ') +
                      (names.length > 2 ? ` +${names.length - 2}` : '')
                    : text.you}
                </span>
              )}
            </button>
          </li>
        );
      })}
    </ul>
  );
};
