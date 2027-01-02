import { Loading, LoadFailure } from '@tupa/app-web/feedback';
import { appOf as placeOf } from '@tupa/app-web/apps';
import {
  Button,
  calm,
  Chip,
  ChipSelect,
  Grow,
  Headline,
  HoldButton,
  Icon,
  IconButton,
  type IconName,
  SearchField,
  Sheet,
  toast,
  Words as Emphasis,
} from '@tupa/controls';
import type { InventoryItem, InventoryQuery, InventoryZone } from '@tupa/schemas/inventory';
import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useAccount } from '@tupa/account/react';
import { emptyBin, moveToBin, takeOut } from '../../core/data/bin';
import { Detail, endAccess, ReaderActions, readerIcons, ReaderLabel } from './detail';
import { fillThumbnails, releasePictures } from '../../core/data/files';
import {
  contentsOf,
  describeType,
  keepKinds,
  kindsIn,
  thingsIn,
  type Kind,
} from '../../core/data/kinds';
import {
  appScopes,
  openKinds,
  openThings,
  reachOf,
  readersOf,
  readersOfNew,
  readersOnce,
  type Reach,
  type Reader,
} from '../../core/data/readers';
import { useStep } from '../../core/data/step';
import { Thumb } from './thumb';
import { type Overview, useList, useOverview, useSteady } from '../../core/data/use-data';
import { meaningOf } from '../../core/data/meaning';
import englishMessages from '../../../shared/messages/en.json';
import kindWords from '../../../shared/kind-words.json';
import { useWords, type Words } from '../../core/data/words';
import { useMessages } from '../../core/messages';
import { useSettling } from '@tupa/app-web/moment';
import { useUploads } from '@tupa/app-web/uploads';
import type { FileType } from '@tupa/app-web/uploads/formats';
import { UploadPanel } from '@tupa/app-web/uploads/panel';
import { pickFiles } from '@tupa/app-web/uploads/pick';
import { isFile, refile } from '@tupa/app-web/uploads/refile';

export type Who = 'all' | 'people' | 'apps';
export interface Filter {
  kind?: string | undefined;
  who?: Who | undefined;
  /** The ID of the one reader that `who` is narrowed to. */
  reader?: string | undefined;
  /** The ID of a zone, to look inside a trip. */
  inside?: string | undefined;
  /** Show what was deleted instead. */
  bin?: true | undefined;
  /** The words in the search. */
  q?: string | undefined;
  /** Show the files that take the most room, or what changed last. */
  by?: 'size' | 'changed' | undefined;
}

const noApps: never[] = [];
const noZones: readonly InventoryZone[] = [];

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
  // Erasing makes room, so files that wait for it try again.
  const isFull = useRef(false);
  isFull.current = uploads.stopped === 'full';
  useEffect(() => {
    if (edits && isFull.current) queue?.resume();
  }, [edits, queue]);
  const version = useSteady(uploads.changes, 2500) + edits;
  const onChange = useCallback(() => setEdits((count) => count + 1), []);
  const { overview, keptAt, failed, retrying, retry } = useOverview(user, version);
  const words = useWords(overview?.apps ?? noApps);
  const { text } = words;
  const isEmpty = overview?.inventory.zones.every(({ types }) => !types.length);
  const order = !filter.bin && !isEmpty ? filter.by : undefined;
  const latest = order === 'changed';
  const header = useRef<HTMLElement>(null);
  const previousOrder = useRef(order);
  useLayoutEffect(() => {
    if (previousOrder.current === order) return;
    previousOrder.current = order;
    // The control that was pressed has gone. Keep keyboard navigation on its way back.
    header.current
      ?.querySelector<HTMLButtonElement>(order ? '.t-button' : 'button[data-quiet]')
      ?.focus({ preventScroll: true });
  }, [order]);
  const { account } = useAccount();
  const client = account?.client;
  useEffect(() => {
    if (client) return () => releasePictures(client);
  }, [client]);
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
  const place = useMemo(() => {
    const zone = overview?.inventory.zones.find(({ id }) => id === filter.inside);
    return zone && contentsOf(zone);
  }, [filter.inside, overview]);
  const shown = useMemo(
    () => (place ? [place] : (overview?.inventory.zones ?? noZones)),
    [overview, place],
  );
  const found = useMemo(() => kindsIn(shown), [shown]);
  const [previous, setPrevious] = useState({
    found,
    inside: place?.id,
    kinds: found as readonly Kind[],
  });
  if (previous.found !== found) {
    const before = previous.inside === place?.id ? previous.kinds : [];
    setPrevious({ found, inside: place?.id, kinds: keepKinds(found, before) });
  }
  const { kinds } = previous;
  const kind = kinds.find(({ id }) => id === filter.kind);
  const who = filter.who ?? 'all';
  const reader = useMemo(
    () =>
      overview && filter.reader && who !== 'all'
        ? reachOf(overview.inventory.zones, overview.doors).find(
            (one) => one.reader.id === filter.reader,
          )
        : undefined,
    [filter.reader, overview, who],
  );
  const doors = overview?.doors;
  const open = useMemo(
    () =>
      who === 'all' || !doors
        ? undefined
        : openKinds(
            who === 'people' ? sharedWith(shown, reader) : shown,
            reader?.own ?? doors,
            who,
          ),
    [doors, reader, shown, who],
  );
  const choices = useMemo((): KindChoice[] => {
    const total = shown.reduce((sum, zone) => sum + thingsIn(zone), 0);
    return [
      { id: undefined, icon: 'arch', name: text.all, count: total, shown: open?.total ?? total },
      ...kinds
        .map((kind) => ({
          id: kind.id,
          icon: kind.icon,
          name: words.kind(kind),
          count: kind.count,
          shown: open ? (open.kinds.get(kind.id) ?? 0) : kind.count,
        }))
        // Nobody looks for what is not there. What ran out during this visit stays, so that nothing
        // moves when someone deletes the last one, and it is still in its place when they undo it.
        .filter(({ id, count, shown }) => shown || id === filter.kind || (!open && !count)),
    ];
  }, [filter.kind, kinds, open, shown, text, words]);
  const [room, setRoom] = useState(most);
  const [isMoreOpen, setMoreOpen] = useState(false);
  const next = useMemo(() => inRow(choices, room), [choices, room]);
  const [row, setRow] = useState(next);
  // What was just added is counted a moment later. Nothing moves under a finger until the list closes.
  if (!isMoreOpen && row !== next) setRow(next);
  const more = { isOpen: isMoreOpen, onOpen: setMoreOpen };
  return (
    <div className="thd" data-page>
      <header className="thd-head" ref={header}>
        <div className="thd-title">
          <Headline
            as="h1"
            of={latest ? text.latest : order === 'size' ? text.largest : text.title}
          />
          {order && (
            <Button onClick={() => onFilter({ who: filter.who, reader: filter.reader })}>
              {text.leave}
            </Button>
          )}
        </div>
        <Grow>
          <p className="t-lead" role="status">
            {overview ? (
              isEmpty ? (
                <>
                  <b>{text.empty}</b>
                  <br />
                  {text.emptyHint}
                </>
              ) : (
                <Summary
                  overview={overview}
                  keptAt={keptAt}
                  latest={latest}
                  words={words}
                  onEnded={onChange}
                  onFilter={onFilter}
                />
              )
            ) : (
              '\u00a0'
            )}
          </p>
        </Grow>
        {overview && isEmpty && !filter.bin && (
          <div className="thd-ask">
            <Button variant="primary" onClick={() => pickFiles((files) => void queue?.add(files))}>
              {text.add}
            </Button>
            <Button onClick={() => onFilter({ bin: true })}>{text.bin}</Button>
          </div>
        )}
      </header>
      <UploadPanel
        text={words.text}
        bytes={words.bytes}
        tell={(done, added, types) => {
          const readers = overview
            ? readersOfNew(overview.inventory.zones, overview.doors, types)
            : [];
          const names = words.readers(readers);
          return names.length ? words.text.opensNew(done, added, words.list(names)) : done;
        }}
        {...(filter.bin ? {} : { onBin: () => onFilter({ bin: true }) })}
      />
      {overview && filter.bin ? (
        <Bin
          overview={overview}
          version={version}
          words={words}
          onChange={onChange}
          onLeave={() => onFilter({})}
        />
      ) : isEmpty ? null : overview ? (
        <Shelf
          overview={overview}
          version={version}
          words={words}
          place={place}
          shown={shown}
          kind={kind}
          row={row}
          more={more}
          onRoom={setRoom}
          filter={filter}
          reader={reader}
          onFilter={onFilter}
          onChange={onChange}
        />
      ) : (
        <ReadStatus {...{ words, failed, retrying, retry }} />
      )}
    </div>
  );
};

const ReadStatus = ({
  words: { text },
  failed,
  retrying,
  retry,
}: {
  words: Words;
  failed: boolean;
  retrying: boolean;
  retry: () => void;
}) =>
  failed ? (
    <LoadFailure
      title={text.failed}
      detail={text.failedHint}
      action={text.retry}
      retry={retry}
      busy={retrying}
      loading={text.loading}
    />
  ) : (
    <Loading message={text.loading} />
  );

const Nothing = ({ title, hint }: { title: string; hint: string }) => (
  <div className="th-empty">
    <h2 className="t-heading">{title}</h2>
    <p>{hint}</p>
  </div>
);

/** The zones that people were let into, or that this one was. */
const sharedWith = (zones: readonly InventoryZone[], reader: Reach | undefined) =>
  reader ? zones.filter(({ id }) => reader.places.some((place) => place.id === id)) : zones;

/** A trip as one thing of the list, to open it from elsewhere. */
const asItem = ({ header }: InventoryZone): InventoryItem | undefined =>
  header
    ? { record: header, bytes: null, thumbnail: false, occurred: header.createdAt }
    : undefined;

/** How much there is, and who else can open it. */
const Summary = ({
  overview,
  keptAt,
  latest,
  words,
  onEnded,
  onFilter,
}: {
  overview: Overview;
  keptAt: number | undefined;
  latest: boolean;
  words: Words;
  onEnded: () => void;
  onFilter: (next: Filter) => void;
}) => {
  const { text, gap } = words;
  const { settings } = useMessages();
  const navigate = useNavigate();
  const { zones } = overview.inventory;
  const things = zones.reduce((sum, zone) => sum + thingsIn(zone), 0);
  const bytes = zones.reduce((sum, zone) => sum + zone.bytes, 0);
  const { count, readers } = openThings(zones, overview.doors);
  const { account } = useAccount();
  const [ending, setEnding] = useState(false);
  const end = async (reader: Reader, ids: readonly string[]) => {
    setEnding(true);
    try {
      for (const id of ids) await endAccess(account!.client, reader.kind, id);
      toast(text.ended(words.reader(reader)));
    } catch {
      toast(text.notEnded);
    }
    setEnding(false);
    onEnded();
  };
  const names = words.readers(readers);
  const changed = Math.max(...zones.map(({ changedAt }) => changedAt ?? 0));
  const [isOpen, setOpen] = useStep('readers');
  const [, openThing] = useStep('thing');
  const reach = useMemo(() => reachOf(zones, overview.doors), [zones, overview.doors]);
  if (!things) return '\u00a0';
  const who = names.length > 2 ? text.andMore(names[0]!, names.length - 1) : words.list(names);
  const total = bytes ? text.total(things, words.bytes(bytes)) : text.totalOnly(things);
  const when = words.ago(changed);
  const opens = count < things ? text.openTo(who, count) : text.openToAll(who, things);
  return (
    <>
      {/* Another name or number wraps the lines anew, so the sentence comes in again as a whole. */}
      <span key={`${total} ${opens} ${when}`} className="thd-arrive">
        <Emphasis of={total} />
        {gap}
        {count ? (
          // The names lead to all of them, because "4 more" alone makes people ask who they are.
          opens.split('*').map((part, index) =>
            index % 2 && part === who ? (
              <button
                key={index}
                type="button"
                className="thd-all"
                aria-haspopup="dialog"
                onClick={() => setOpen(true)}
              >
                {who}
              </button>
            ) : (
              <Fragment key={index}>{index % 2 ? <strong>{part}</strong> : part}</Fragment>
            ),
          )
        ) : (
          <Emphasis of={text.onlyYou(things)} />
        )}
        {keptAt ? gap + text.noConnection(words.ago(keptAt)) : changed > 0 && gap}
        {!keptAt &&
          changed > 0 &&
          // Whoever reads that something changed wants to see what.
          text
            .lastChange(when)
            .split('*')
            .map((part, index) =>
              index % 2 && !latest ? (
                <button
                  key={index}
                  type="button"
                  className="thd-all"
                  data-quiet
                  aria-description={text.latest}
                  onClick={() => onFilter({ by: 'changed' })}
                >
                  {part}
                </button>
              ) : (
                part
              ),
            )}
      </span>
      {reach.length > 0 && (
        <>
          {/* Someone was invited, but nobody can open anything yet. */}
          {!count && (
            <button
              type="button"
              className="thd-all"
              data-alone
              aria-haspopup="dialog"
              onClick={() => setOpen(true)}
            >
              {text.who}
            </button>
          )}
          <Sheet open={isOpen} onOpenChange={setOpen} title={text.who} focusTitle>
            <div className="thd-detail">
              <ul className="thd-readers">
                {reach.map(({ reader, count, ids, places }) => (
                  <li key={`${reader.kind} ${reader.id}`}>
                    <ReaderLabel
                      icon={readerIcons[reader.kind]}
                      name={words.reader(reader)}
                      filter={
                        !reader.waiting && count > 0
                          ? {
                              label: `${words.reader(reader)}: ${text.kept(count)}`,
                              open: () =>
                                onFilter({
                                  who: ids.length ? 'apps' : 'people',
                                  reader: reader.id,
                                }),
                            }
                          : undefined
                      }
                    >
                      {reader.waiting ? text.notYet : text.kept(count)}
                    </ReaderLabel>
                    {places.length > 0 && (
                      <div className="thd-places">
                        {places.map((zone) => (
                          <button
                            key={zone.id}
                            type="button"
                            className="thd-place-in"
                            disabled={!zone.header}
                            onClick={() => openThing(true, asItem(zone))}
                          >
                            {nameOf(zone, words)}
                            {zone.header && <Icon name="right" />}
                          </button>
                        ))}
                      </div>
                    )}
                    {ids.length > 0 && (
                      <ReaderActions
                        reader={reader}
                        words={words}
                        grant={ids.length === 1 ? ids[0] : undefined}
                        ending={ending}
                        onEnd={() => void end(reader, ids)}
                      />
                    )}
                  </li>
                ))}
              </ul>
              <div className="thd-actions">
                <Button onClick={() => void navigate({ to: '/settings' })}>{settings}</Button>
              </div>
            </div>
          </Sheet>
        </>
      )}
    </>
  );
};

/** One kind of thing that the list can be narrowed to. Without an ID it is everything. */
interface KindChoice {
  id: string | undefined;
  icon: IconName;
  name: string;
  count: number;
  /** How many of them stand open to the people or apps that were asked for. */
  shown: number;
}

/** So many kinds stand in plain sight, besides everything. More would be a wall of buttons again. */
const most = 5;
interface Row {
  first: readonly KindChoice[];
  /** What `More` holds. */
  rest: readonly KindChoice[];
}
const inRow = (choices: readonly KindChoice[], room: number): Row => ({
  first: choices.slice(0, room + 1),
  rest: choices.slice(room + 1),
});
interface MoreKinds {
  isOpen: boolean;
  onOpen: (isOpen: boolean) => void;
}

/** What the list shows, in plain sight above it: the kind, words, and who else can open it. */
const Filters = ({
  row: { first, rest },
  more,
  onRoom,
  filter,
  reader,
  onFilter,
  search,
  onSearch,
  words: { text, language },
}: {
  row: Row;
  more: MoreKinds;
  /** How many kinds fit in one line besides everything. */
  onRoom: (room: number) => void;
  filter: Filter;
  /** The name of the only one whose things are shown. */
  reader: string | undefined;
  onFilter: (next: Filter) => void;
  search: string;
  onSearch: (search: string) => void;
  words: Words;
}) => {
  const box = useRef<HTMLDivElement>(null);
  const all = [...first, ...rest];
  const total = all.length;
  const selectedIndex = all.findIndex(({ id }) => id === filter.kind);
  const selected = all[selectedIndex];
  const chosen = selected?.id;
  const count = (value: number) => value.toLocaleString(language);
  const labels = all.map(({ name, shown }) => `${name} ${count(shown)}`).join();
  // One line, however long the words are. A copy that nobody sees tells how wide they are.
  useLayoutEffect(() => {
    const line = box.current!;
    const measure = () => {
      // A choice inside More replaces its label. Measure both labels so
      // moving the choice out again cannot start a resize loop.
      const widths = [...line.querySelectorAll<HTMLElement>('[data-ruler] > *')].map(
        (chip) => chip.getBoundingClientRect().width + gap,
      );
      const picked = widths.pop()!;
      const more = widths.pop()!;
      const fits = (room: number) => {
        const used = widths.slice(0, room + 1).reduce((sum, width) => sum + width, 0);
        const end = total <= room + 1 ? 0 : selectedIndex > room ? picked : more;
        return used + end - gap <= line.clientWidth;
      };
      let room = most;
      while (room > 0 && !fits(room)) room--;
      onRoom(room);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(line);
    for (const one of line.querySelectorAll('[data-ruler] > *')) observer.observe(one);
    measure();
    return () => observer.disconnect();
  }, [labels, total, selectedIndex, onRoom]);
  // What is left glides together when a kind has nothing to show.
  useSettling(box, '.thd-chips > .t-chip');
  const isInMore = rest.some(({ id }) => id === chosen);
  return (
    <div className="thd-filters">
      {/* Keep the row and its shared choices in place when access changes. */}
      <div ref={box} role="group" aria-label={text.kinds} className="thd-chips">
        {first.map(({ id, icon, name, shown }) => (
          <Chip
            key={id ?? ''}
            icon={icon}
            pressed={id === chosen}
            onPressedChange={(on) => onFilter({ ...filter, kind: on ? id : undefined })}
          >
            {name}
            {id && (
              <>
                {' '}
                <small>{count(shown)}</small>
              </>
            )}
          </Chip>
        ))}
        {rest.length > 0 && (
          <ChipSelect
            label={text.moreKinds}
            items={rest.map(({ id, icon, name, shown }) => ({
              value: id!,
              icon,
              label: name,
              count: count(shown),
            }))}
            value={isInMore ? chosen : undefined}
            onValueChange={(kind) => onFilter({ ...filter, kind })}
            open={more.isOpen}
            onOpenChange={more.onOpen}
          />
        )}
        <div data-ruler aria-hidden="true">
          {all.slice(0, most + 1).map(({ id, icon, name, shown }) => (
            <span key={id ?? ''} className="t-chip" data-icon>
              <Icon name={icon} />
              <span>
                {name}
                {id && (
                  <>
                    {' '}
                    <small>{count(shown)}</small>
                  </>
                )}
              </span>
            </span>
          ))}
          <span className="t-chip" data-select>
            <span>{text.moreKinds}</span>
            <Icon name="down" className="t-chevron" />
          </span>
          <span className="t-chip" data-select>
            <span>
              {selected?.name} <small>{selected && count(selected.shown)}</small>
            </span>
            <Icon name="down" className="t-chevron" />
          </span>
        </div>
      </div>
      <div className="thd-find" data-searching={search ? '' : undefined}>
        <SearchField
          label={text.search}
          clearLabel={text.clear}
          value={search}
          onValueChange={onSearch}
          onFocus={({ currentTarget }) => {
            // On a phone the keyboard would cover what the words find.
            if (matchMedia('(max-width: 719px)').matches)
              currentTarget
                .closest('.thd-find')
                ?.scrollIntoView({ block: 'start', behavior: calm() ? 'auto' : 'smooth' });
          }}
        />
        <ChipSelect
          label={text.access}
          none="all"
          items={[
            { value: 'all', label: text.anyone },
            { value: 'people', label: text.shared },
            { value: 'apps', label: text.apps },
            ...(reader === undefined ? [] : [{ value: 'one' as const, label: reader }]),
          ]}
          value={reader === undefined ? (filter.who ?? 'all') : 'one'}
          onValueChange={(next) => {
            if (next === 'one') return;
            onFilter({ ...filter, who: next === 'all' ? undefined : next, reader: undefined });
          }}
        />
        <IconButton icon="trash" label={text.bin} onClick={() => onFilter({ bin: true })} />
      </div>
    </div>
  );
};
/** Between two chips, as in the styles. */
const gap = 8;

const Shelf = ({
  overview: { inventory, doors, assistant, apps },
  version,
  words,
  place,
  shown,
  kind,
  row,
  more: moreKinds,
  onRoom,
  filter,
  reader,
  onFilter,
  onChange,
}: {
  overview: Overview;
  version: number;
  words: Words;
  /** The trip that someone looks into, without the record that stands for it. */
  place: InventoryZone | undefined;
  shown: readonly InventoryZone[];
  kind: Kind | undefined;
  row: Row;
  more: MoreKinds;
  onRoom: (room: number) => void;
  filter: Filter;
  /** The only one whose things are shown. */
  reader: Reach | undefined;
  onFilter: (next: Filter) => void;
  /** After something was deleted or an access ended. */
  onChange: () => void;
}) => {
  const { text } = words;
  const { account } = useAccount();
  const [search, setSearch] = useSearch(filter, onFilter);
  const q = useDeferredValue(search.trim());
  const { by } = filter;
  const { kind: nameOfKind, language } = words;
  const meaning = useMemo(() => {
    if (!q) return undefined;
    const named = kindsIn(shown).map((kind) => ({
      names: [
        nameOfKind(kind),
        english[kind.id as keyof typeof english] ?? '',
        // What else people call it, in every language.
        ...(kindWords[kind.id as keyof typeof kindWords] ?? []),
      ].filter(Boolean),
      types: kind.types,
    }));
    return meaningOf(q, named, language);
  }, [language, nameOfKind, q, shown]);
  const zones = useMemo(() => new Map(inventory.zones.map((zone) => [zone.id, zone])), [inventory]);
  const who = filter.who ?? 'all';
  // Whoever looks for words also means what is inside a trip.
  const view = kind || place || q || by ? 'entries' : 'things';
  const query = useMemo((): InventoryQuery => {
    const within =
      who === 'apps'
        ? appScopes(shown, reader?.own ?? doors, view)
        : who === 'people' && reader
          ? sharedWith(shown, reader).map(({ id }) => ({ zoneId: id }))
          : undefined;
    return {
      view,
      ...(kind ? { types: kind.types } : {}),
      ...(q ? { q, similar: true as const, by: 'name' as const } : {}),
      ...(meaning ? { also: meaning.also } : {}),
      ...(by ? { by } : {}),
      ...(who === 'people' ? { shared: true as const } : {}),
      ...(within
        ? { within: place && !within[0]?.zoneId && within.length ? [{ zoneId: place.id }] : within }
        : place
          ? { within: [{ zoneId: place.id }] }
          : {}),
    };
  }, [by, doors, kind, meaning, place, q, reader, shown, view, who]);
  const { list, failed, more, retrying, retry } = useList(query, version);
  // Until the next response arrives, the dates in the old list still mean what they did before.
  const displayed = list && (JSON.parse(list.key) as InventoryQuery);
  const byChange = displayed?.by === 'changed';
  const justAdded = useFresh(version);
  const isWhole = !q && !place && !by && !kind && who === 'all';
  const isFresh = ({ record: { id } }: InventoryItem) =>
    isWhole && justAdded.some(({ record }) => record.id === id);
  // The list knows more about them, such as how large they are.
  const fresh = justAdded.map(
    (item) => list?.items.find(({ record }) => record.id === item.record.id) ?? item,
  );

  const [isOpen, setIsOpen, held] = useStep('thing');
  // The sheet keeps its content while it closes, and a reload opens it again.
  const [last, setOpen] = useState(held as InventoryItem | undefined);
  const chosen = (held as InventoryItem | undefined) ?? last;
  if (chosen !== last) setOpen(chosen);
  const open = list?.items.find(({ record }) => record.id === chosen?.record.id) ?? chosen;
  const openItem = (item: InventoryItem) => {
    setOpen(item);
    setIsOpen(true, item);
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
      if (filter.inside === record.zoneId) onFilter({ who: filter.who, reader: filter.reader });
    } catch {
      toast(text.notMoved);
    }
    onChange();
  };

  const change = async ({ record }: InventoryItem, type: FileType) => {
    if (type === record.type) return;
    setIsOpen(false);
    try {
      const { client } = account!;
      const zone = zones.get(record.zoneId)!;
      // Whoever may read documents now reads this one, which nobody expects who only sorts.
      const [before, after] = [record.type, type].map((type) =>
        words.readers(readersOnce(zone, doors, { id: record.id, type })),
      ) as [string[], string[]];
      const opens = after.filter((name) => !before.includes(name));
      const closes = before.filter((name) => !after.includes(name));
      const moved = await refile(client, record, type);
      const kind = words.kind({ id: describeType(type).kind });
      const name = words.title(record);
      const said = opens.length
        ? text.refiledOpens(name, kind, words.list(opens))
        : closes.length
          ? text.refiledCloses(name, kind, words.list(closes))
          : text.refiled(name, kind);
      const onUndo = () =>
        void refile(client, moved, record.type as FileType).then(onChange, () =>
          toast(text.notRefiled),
        );
      toast(said, { onUndo });
    } catch {
      toast(text.notRefiled);
    }
    onChange();
  };

  const rename = async ({ record }: InventoryItem, title: string) => {
    const { client } = account!;
    const old = words.title(record);
    try {
      await client.update(record.id, { title });
      const onUndo = () =>
        void client.update(record.id, { title: old }).then(onChange, () => toast(text.notRenamed));
      toast(text.renamed(old, title), { onUndo });
      onChange();
      return true;
    } catch {
      toast(text.notRenamed);
      return false;
    }
  };

  return (
    <>
      {place && (
        <div className="thd-place">
          <h2 className="t-heading">{text.insideOf(nameOf(place, words))}</h2>
          <Button onClick={() => onFilter({ who: filter.who, reader: filter.reader })}>
            {text.leave}
          </Button>
        </div>
      )}
      <Filters
        row={row}
        more={moreKinds}
        onRoom={onRoom}
        filter={filter}
        reader={reader && words.reader(reader.reader)}
        onFilter={onFilter}
        search={search}
        onSearch={setSearch}
        words={words}
      />
      {/* The list stays until the next answer is here, so it must not jump when this line goes. */}
      <Grow>
        {meaning && (
          <p className="thd-meaning" role="status">
            {meaning.says.join(' · ')}
          </p>
        )}
        {q && list?.meant && (
          <p className="thd-meaning thd-arrive" role="status">
            {text.meant(displayed?.q ?? q, list.meant)}
          </p>
        )}
      </Grow>
      <Grow>
        {isWhole && fresh.length > 0 && (
          <section className="thd-fresh thd-arrive" aria-label={text.justAdded}>
            <h2 className="t-heading">{text.justAdded}</h2>
            <Items
              items={fresh}
              asWall={false}
              zones={zones}
              inside={undefined}
              readersFor={readersFor}
              onOpen={openItem}
              words={words}
            />
          </section>
        )}
      </Grow>
      <Grow>
        {list ? (
          <section
            key={list.key}
            className="thd-results"
            aria-label={kind ? words.kind(kind) : text.all}
            aria-live="polite"
          >
            {list.items.length ? (
              <Items
                items={list.items.filter(
                  (item) => item.record.id !== place?.header?.id && !isFresh(item),
                )}
                asWall={
                  !byChange &&
                  Boolean(displayed?.types) &&
                  list.items.every(({ record }) => describeType(record.type).kind === 'photos')
                }
                byChange={byChange}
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
            {failed ? (
              <ReadStatus {...{ words, failed, retrying, retry }} />
            ) : (
              list.next && <More onSeen={more} />
            )}
          </section>
        ) : (
          <ReadStatus {...{ words, failed, retrying, retry }} />
        )}
      </Grow>
      <Sheet
        open={isOpen && Boolean(open)}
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
              // Going inside takes the place of the open sheet.
              setSearch('');
              onFilter({ inside: zone.id });
              scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onEnded={onChange}
            onDelete={canDelete ? () => void remove(open) : undefined}
            onRefile={
              canDelete && zone.personal && isFile(open.record)
                ? (type) => void change(open, type)
                : undefined
            }
            onRename={
              canDelete && zone.personal && isFile(open.record)
                ? (title) => rename(open, title)
                : undefined
            }
            words={words}
          />
        )}
      </Sheet>
    </>
  );
};

/** So many of the things that were just added are shown on their own. */
const freshAtMost = 5;

/**
 * What came with the last files, the newest first. A photo from last year or a list that begins with
 * next week's trip would hide them, and then nobody sees that it worked.
 */
const useFresh = (version: number) => {
  const { account } = useAccount();
  const { uploads } = useUploads();
  const { waiting, fresh } = uploads;
  const ids = waiting ? '' : fresh.slice(-freshAtMost).join();
  const [items, setItems] = useState<InventoryItem[]>([]);
  useEffect(() => {
    if (!account || !ids) return setItems([]);
    let current = true;
    const found = ids.split(',').map((id) => account.client.get(id).catch(() => undefined));
    void Promise.all(found).then((records) => {
      if (!current) return;
      const there = records.filter((record) => record !== undefined && !record.deleted);
      setItems(
        there.reverse().map((record) => ({
          ...{ record: record!, occurred: record!.createdAt },
          ...{ bytes: null, thumbnail: false },
        })),
      );
    });
    return () => {
      current = false;
    };
  }, [account, ids, version]);
  return items;
};

const { kind: english } = englishMessages;

/**
 * The words in the search, also in the address, so that a reload and the way back find them again.
 * They go there a moment later, because a browser allows only so many changes in a while.
 */
const useSearch = (filter: Filter, onFilter: (next: Filter) => void) => {
  const kept = filter.q ?? '';
  const [search, setSearch] = useState(kept);
  const written = useRef(kept);
  useEffect(() => {
    if (kept === written.current) return;
    written.current = kept;
    setSearch(kept);
  }, [kept]);
  const write = useRef(() => {});
  write.current = () => {
    const q = search.trim();
    if (q === kept) return;
    written.current = q;
    onFilter({ ...filter, q: q || undefined });
  };
  useEffect(() => {
    const timer = setTimeout(() => write.current(), 400);
    return () => clearTimeout(timer);
  }, [search]);
  return [search, setSearch] as const;
};

/** What was deleted, until it is brought back or erased. */
const Bin = ({
  overview: { inventory, doors },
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
  const { list, failed, more, retrying, retry } = useList('bin', version);
  const [isOpen, setIsOpen, held] = useStep('thing');
  const [open, setOpen] = useState(held as InventoryItem | undefined);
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
      <Grow>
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
                    setIsOpen(true, item);
                  }}
                  words={words}
                />
              </>
            ) : (
              <Nothing title={text.binEmpty} hint={text.binEmptyHint} />
            )}
            {failed ? (
              <ReadStatus {...{ words, failed, retrying, retry }} />
            ) : (
              list.next && <More onSeen={more} />
            )}
          </section>
        ) : (
          <ReadStatus {...{ words, failed, retrying, retry }} />
        )}
      </Grow>
      <Sheet
        open={isOpen && Boolean(open)}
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
            // Who can open it once it is back, said before and not after.
            readers={readersOnce(zone, doors, open.record)}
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
  const trip = zone?.header?.type === 'tupa.trip' ? zone.header.id : undefined;
  const { path, href } = placeOf(item.record, item.record.id === trip ? undefined : trip);
  const app = apps.find((one) => one.path === path);
  return app && { ...app, href };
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
  byChange = false,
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
  /** Says how long ago each was changed instead of its day. */
  byChange?: boolean;
  words: Words;
}) => {
  const { text } = words;
  const whenOf = (item: InventoryItem) =>
    byChange ? words.ago(Date.parse(item.occurred)).replaceAll(' ', '\u00a0') : words.dayOf(item);
  if (asWall)
    return (
      <ul className="thd-photos">
        {items.map((item) => {
          const readers = readersFor?.(item) ?? [];
          const name = `${words.title(item.record)}, ${whenOf(item)}`;
          return (
            <li key={item.record.zoneId + item.record.id}>
              <button type="button" aria-label={name} onClick={() => onOpen(item)}>
                <Thumb item={item} icon="photo" />
                <small>
                  {whenOf(item)}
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
        const days = words.daysOf(record);
        const about = [
          typeName !== title && typeName,
          days,
          isWhole && zone
            ? text.entries(contentsOf(zone).types.reduce((sum, { count }) => sum + count, 0))
            : readersFor && zone && !zone.personal && zone.id !== inside && nameOf(zone, words),
          bytes !== null && words.bytes(bytes),
        ].filter(Boolean);
        return (
          <li key={record.zoneId + record.id}>
            <button type="button" onClick={() => onOpen(item)}>
              <time dateTime={occurred}>{whenOf(item)}</time>
              <Thumb item={item} icon={describeType(record.type).icon} />
              <span className="thd-name">
                <b>{title}</b>
                <small>
                  {about.join(' · ')}
                  {!days && (
                    <span className="thd-when">
                      {about.length > 0 && ' · '}
                      {whenOf(item)}
                    </span>
                  )}
                </small>
              </span>
              {readersFor && (
                <span className="thd-who" data-open={names.length ? '' : undefined}>
                  <Icon name="arch" />
                  {names.length
                    ? names.slice(0, 2).join(words.comma) +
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
