import { useNavigate } from '@tanstack/react-router';
import { useTranslations } from '@tupa/app-web/i18n';
import { useOriginal, useSmall } from '@tupa/app-web/photo/small';
import { useClient } from '@tupa/app-web/world';
import { Icon, toast } from '@tupa/controls';
import { NodeViewWrapper, ReactNodeViewRenderer, type NodeViewProps } from '@tiptap/react';
import { useEffect, useState, type MouseEvent, type ReactNode } from 'react';
import { RecordCard, RecordWord } from '../core/document';
import { firstWords, readNote, plain } from '../core/model';
import type { Ref } from '../core/refs';
import { describe, readThing, readTrip, type Thing } from '../core/things';
import { rowsOf } from './glide';
import { useApps } from '@tupa/app-web/apps';
import { placeOf, useLibrary, useThing } from './library';
import { shotOf, TripPicture } from './pictures';
import { useWords } from './words';

/** What was just put in. Only that opens with a motion. */
export const justIn = new Set<string>();

/** The address of a record, and how to go there without leaving the app where it is a note. */
function useWay(ref: Ref, thing: Thing | null | undefined) {
  const navigate = useNavigate();
  const apps = useApps();
  const words = useWords();
  const { trips } = useLibrary();
  if (ref.type === 'tupa.note')
    return {
      href: `/note/${ref.id}`,
      onClick(event: MouseEvent) {
        if (event.metaKey || event.ctrlKey || event.shiftKey) return;
        event.preventDefault();
        void navigate({ to: '/$noteId', params: { noteId: ref.id } });
      },
    };
  const start = thing?.record.payload.start;
  const trip = trips.find(({ zoneId }) => zoneId === ref.zoneId);
  const day = typeof start === 'string' ? words.dayOf(Date.parse(start)) : undefined;
  return { href: placeOf(ref, apps, { record: thing?.record, trip, day }) };
}

type Way = ReturnType<typeof useWay>;

function TripCard({ thing, way }: { thing: Thing; way: Way }) {
  const words = useWords();
  const trip = readTrip(thing.record);
  const plans = usePlans(thing);
  const places = thing.facts.flatMap((fact) => ('words' in fact ? fact.words : []));
  const facts = [words.phase(trip), trip.from && words.range(trip.from, trip.to), ...places];
  return (
    <a className="n-card n-trip" {...way}>
      <span className="n-card-picture">
        <TripPicture trip={trip} large />
      </span>
      <span className="n-card-words">
        <b>{thing.title}</b>
        <small>{facts.filter(Boolean).join(' · ')}</small>
        {plans.map((plan) => (
          <span key={plan.id} className="n-plan">
            <span>{plan.title}</span>
            <small>{words.facts(plan)[0]}</small>
          </span>
        ))}
      </span>
    </a>
  );
}

const plansOf = new Map<string, Thing[]>();
/** The next two plans of a trip that is under way or ahead. */
function usePlans({ zoneId, record }: Thing) {
  const client = useClient();
  const [, look] = useState(0);
  const { to } = readTrip(record);
  const isOver = !to || Date.parse(to) + 2 * 86_400_000 < Date.now();
  useEffect(() => {
    if (!client || isOver) return;
    let current = true;
    Promise.all(
      ['tupa.event', 'tupa.booking'].map((type) => client.zoneRecords(zoneId, { type })),
    ).then(
      (pages) => {
        plansOf.set(zoneId, pages.flatMap(({ items }) => items).map(readThing));
        if (current) look((n) => n + 1);
      },
      // Without a connection the card says what it knows.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [client, zoneId, isOver]);
  const startOf = ({ record: { payload } }: Thing) =>
    payload.anytime ? NaN : typeof payload.start === 'string' ? Date.parse(payload.start) : NaN;
  return isOver
    ? []
    : (plansOf.get(zoneId) ?? [])
        .filter((plan) => startOf(plan) >= Date.now())
        .sort((a, b) => startOf(a) - startOf(b))
        .slice(0, 2);
}

function PhotoCard({ thing, way }: { thing: Thing; way: Way }) {
  const words = useWords();
  const shot = shotOf(thing)!;
  const { width, height } = thing.record.payload;
  const small = useSmall(shot);
  const large = useOriginal(shot.isFilm ? undefined : shot);
  const known = typeof width === 'number' && typeof height === 'number' && height > 0;
  const ratio = small?.ratio ?? (known ? width / height : 1.5);
  const facts = words.facts(thing).join(' · ');
  return (
    <a className="n-photo" {...way} style={{ '--ratio': ratio } as React.CSSProperties}>
      <span>
        {small && <img src={small.url} alt={thing.title} />}
        {large && <img src={large} alt="" />}
        {(small === null || shot.isFilm) && <Icon name={shot.isFilm ? 'film' : 'photo'} />}
      </span>
      <small>
        {thing.title && <b>{thing.title}</b>}
        {facts && <span>{facts}</span>}
      </small>
    </a>
  );
}

/** Everything without a picture of its own, also of an app that this one has never heard of. */
function PlainCard({ thing, way }: { thing: Thing; way: Way }) {
  const words = useWords();
  const facts = words.facts(thing);
  const note = thing.kind === 'note' ? readNote(thing.record) : undefined;
  const text = note?.named ? firstWords(plain(note.content), 160) : undefined;
  return (
    <a className="n-card" {...way}>
      <i>
        <Icon name={thing.icon} />
      </i>
      <span className="n-card-words">
        <b>{words.name(thing)}</b>
        <small>{text || [words.kind(thing), ...facts].join(' · ')}</small>
      </span>
    </a>
  );
}

function ThingCard({ node, editor, getPos, deleteNode, selected }: NodeViewProps) {
  const t = useTranslations('note');
  const ref = node.attrs as Ref & { title: string };
  const thing = useThing(ref);
  const way = useWay(ref, thing);
  const [isNew] = useState(() => justIn.delete(ref.id));
  const { kind, icon } = describe(ref.type);
  const takeOut = () => {
    const at = getPos() ?? 0;
    const settle = rowsOf(editor);
    deleteNode();
    settle();
    toast(t(thing && shotOf(thing) ? 'photoOut' : 'out'), {
      onUndo: () => {
        if (editor.isDestroyed) return;
        const settle = rowsOf(editor);
        editor.commands.insertContentAt(Math.min(at, editor.state.doc.content.size), node.toJSON());
        // The card has its height once it is drawn.
        requestAnimationFrame(settle);
      },
    });
  };
  let card: ReactNode;
  if (!thing) {
    card = (
      <span className="n-card" data-gone="">
        <i>
          <Icon name={icon} />
        </i>
        <span className="n-card-words">
          <b>{ref.title || t(`gone`)}</b>
          {thing === null && ref.title && <small>{t('gone')}</small>}
        </span>
      </span>
    );
  } else if (kind === 'trip') card = <TripCard thing={thing} way={way} />;
  else if (shotOf(thing)) card = <PhotoCard thing={thing} way={way} />;
  else card = <PlainCard thing={thing} way={way} />;
  return (
    <NodeViewWrapper
      className="n-thing"
      data-new={isNew ? '' : undefined}
      data-selected={selected || undefined}
      data-drag-handle
    >
      <div>
        {card}
        <button
          type="button"
          className="n-out"
          aria-label={t('takeOut', { name: thing?.title || ref.title })}
          onClick={takeOut}
        >
          <Icon name="close" />
        </button>
      </div>
    </NodeViewWrapper>
  );
}

function ThingWord({ node, selected }: NodeViewProps) {
  const words = useWords();
  const ref = node.attrs as Ref & { title: string };
  const thing = useThing(ref);
  const way = useWay(ref, thing);
  const name = thing ? words.name(thing) : ref.title;
  const inside = (
    <>
      <Icon name={describe(ref.type).icon} />
      <span>{name}</span>
    </>
  );
  return (
    <NodeViewWrapper as="span" className="n-word" data-selected={selected || undefined}>
      {thing ? <a {...way}>{inside}</a> : <span data-gone="">{inside}</span>}
    </NodeViewWrapper>
  );
}

export const CardWithView = RecordCard.extend({
  addNodeView: () => ReactNodeViewRenderer(ThingCard),
});
export const WordWithView = RecordWord.extend({
  addNodeView: () => ReactNodeViewRenderer(ThingWord, { as: 'span' }),
});
