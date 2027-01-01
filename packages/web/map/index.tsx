import { usePrefersDark } from '@tupa/controls';
import type { Map as Engine, MapOptions, StyleSpecification } from 'maplibre-gl';
import {
  type ReactNode,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useRef,
  useState,
  type Ref,
} from 'react';
import { createPortal } from 'react-dom';
import 'maplibre-gl/dist/maplibre-gl.css';
import dark from '../../shared/design/map-style/generated/dark.json';
import light from '../../shared/design/map-style/generated/light.json';
import { useLocale } from '../core/i18n';
import { distance, type Point } from '../core/world';
import { type Group, group, inView, nearby } from './group';

export interface MapPlace extends Point {
  id: string;
  label: string;
  /** Places with the same one are on one way, such as those of a day. Without it there is no way. */
  way?: string;
  /** What stands in its sign. */
  sign: ReactNode;
}
export interface MapHandle {
  /** Shows these places, as large as they fit. */
  show: (places: readonly Point[]) => void;
}
export interface Room {
  top: number;
  right: number;
  bottom: number;
  left: number;
}
export interface TupaMapProps {
  places: readonly MapPlace[];
  /** Where to look when there is no place yet. */
  center?: Point | undefined;
  /** Places that are there but do not matter now. */
  quiet?: ReadonlySet<string> | undefined;
  chosen?: string | undefined;
  /** Makes it a map to move around in. Without it, it is a picture. */
  onChoose?: (id: string | undefined) => void;
  /** Names a sign that stands for several places. */
  several: (count: number) => string;
  /** Shows all of them at first, also where they lie on several continents. */
  whole?: boolean;
  /**
   * The signs are pictures of this many pixels, each of another thing. One that stands for several
   * then shows the first of them, with their number at its corner.
   */
  pictures?: number;
  /** Room for what lies over the map. */
  room: Room;
  ref?: Ref<MapHandle>;
}

/** A single place shows its part of the town, not one house. */
const CLOSEST = 14.6;

/** The names of places in the language of the person, as far as the map has them. */
function styleFor(scheme: typeof light, locale: string): StyleSpecification {
  const [language] = locale.split('-');
  const names = [locale, language, ...(locale === 'en' ? ['en'] : [])].map((l) => [
    'get',
    `name:${l}`,
  ]);
  const style = structuredClone(scheme) as unknown as StyleSpecification;
  for (const layer of style.layers)
    if (layer.type === 'symbol' && layer.layout)
      layer.layout['text-field'] = [
        'coalesce',
        ...names,
        ...(layer.layout['text-field'] as unknown[]).slice(1),
      ] as never;
  return style;
}

/**
 * On a phone the world is wider than the window as soon as it is as tall. Here it may be less tall, so
 * that photos from two ends of it are seen together.
 */
const small: Partial<MapOptions> = {
  minZoom: -1,
  transformConstrain: (center, zoom) => ({ center, zoom: Math.min(20, Math.max(-1, zoom)) }),
};

/** The engine is large, so it comes when a map is near. */
const load = () =>
  Promise.all([
    import('maplibre-gl'),
    import('maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url'),
  ]).then(([engine, worker]) => {
    engine.setWorkerUrl(worker.default);
    return engine;
  });

/**
 * A map in our colors with signs on it, and the way from one to the next. The signs are elements of
 * the page, so they are sharp, can be pressed and stay when no map arrives without a connection.
 */
export function TupaMap(props: TupaMapProps) {
  const { places, center, quiet, chosen, onChoose, several, pictures, room, ref } = props;
  const box = useRef<HTMLDivElement>(null);
  const signs = useRef<HTMLDivElement>(null);
  const engine = useRef<Engine>(undefined);
  const latest = useRef(props);
  latest.current = props;
  const night = usePrefersDark();
  const locale = useLocale();
  const [groups, setGroups] = useState<Group<MapPlace>[]>([]);
  /** Inside the map, so that a drag or a pinch can begin on a sign. */
  const [ground, setGround] = useState<HTMLElement>();
  const moves = !!onChoose;
  const around = JSON.stringify(room);

  /** Puts every sign at its point. Those that would cover each other share one. */
  const arrange = useRef(() => {});
  arrange.current = () => {
    const map = engine.current;
    if (!map) return;
    const { places, chosen, quiet } = latest.current;
    const next = group(
      places.map((place) => ({
        place,
        first: place.id === chosen,
        quiet: !!quiet?.has(place.id),
        ...map.project([place.longitude, place.latitude]),
      })),
      latest.current.pictures && latest.current.pictures + 6,
    );
    const same = (all: Group<MapPlace>[]) =>
      all.map(({ places }) => places.map(({ id }) => id).join()).join(';');
    setGroups((before) => (same(before) === same(next) ? before : next));
    position(next);
  };
  const position = (all: readonly Group<MapPlace>[]) => {
    for (const { places, x, y } of all) {
      const sign = signs.current?.querySelector<HTMLElement>(`[data-id="${places[0]!.id}"]`);
      if (sign) sign.style.translate = `${x}px ${y}px`;
    }
  };

  const show = useRef((_: readonly Point[], __: boolean) => {});
  show.current = (points, smooth) => {
    const map = engine.current;
    const asked = points.length ? points : center ? [center] : [];
    const near = latest.current.whole ? asked : nearby(asked);
    if (!map || !near.length) return;
    const edge = (key: keyof Point, pick: (...n: number[]) => number) =>
      pick(...near.map((point) => point[key]));
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    map.fitBounds(
      [
        [edge('longitude', Math.min), edge('latitude', Math.min)],
        [edge('longitude', Math.max), edge('latitude', Math.max)],
      ],
      {
        padding: latest.current.room,
        maxZoom: points.length ? CLOSEST : 11,
        animate: smooth && !calm,
        duration: 700,
      },
    );
  };
  /** The map arrives after the page, and a window changes its size, so this can come at any time. */
  const frame = useRef(() => {});
  frame.current = () => show.current(inView(latest.current.places, latest.current.quiet), false);
  useImperativeHandle(ref, () => ({ show: (points) => show.current(points, true) }), []);

  useEffect(() => {
    let gone = false;
    let map: Engine | undefined;
    const start = async () => {
      const engineOf = await load();
      if (gone || !box.current) return;
      map = new engineOf.Map({
        container: box.current,
        style: styleFor(night ? (dark as unknown as typeof light) : light, locale),
        interactive: moves,
        attributionControl: false,
        // The world, until someone says where.
        center: [15, 25],
        zoom: 0.6,
        ...(latest.current.whole ? small : {}),
        dragRotate: false,
        pitchWithRotate: false,
        touchPitch: false,
        fadeDuration: matchMedia('(prefers-reduced-motion: reduce)').matches ? 0 : 200,
      });
      map.touchZoomRotate.disableRotation();
      engine.current = map;
      // Without a connection the paper stays empty, and the signs say enough.
      map.on('error', () => {});
      map.on('move', () => arrange.current());
      map.on('resize', () => frame.current());
      map.on('click', ({ originalEvent: { target } }) => {
        const sign = target instanceof Element && target.closest('.a-map-sign');
        if (!sign) latest.current.onChoose?.(undefined);
      });
      map.on('style.load', () => {
        if (gone) return;
        const ink = night ? '#f3f1e9' : '#274a42';
        const line = {
          type: 'line',
          source: 'way',
          layout: { 'line-cap': 'round', 'line-join': 'round' },
        } as const;
        map!.addSource('way', { type: 'geojson', data: waysOf(latest.current) });
        map!.addLayer(
          {
            ...line,
            id: 'way',
            paint: { 'line-color': ink, 'line-width': 3, 'line-dasharray': [0.01, 2.2] },
          },
          'sea',
        );
      });
      frame.current();
      arrange.current();
      setGround(map.getCanvasContainer());
    };
    // A browser without WebGL shows the paper and what the app says beside it.
    start().catch(() => {});
    return () => {
      gone = true;
      engine.current = undefined;
      setGround(undefined);
      map?.remove();
    };
  }, [night, locale, moves]);

  const where = JSON.stringify(
    places.map(({ id, latitude, longitude }) => [id, latitude, longitude]),
  );
  useEffect(() => {
    frame.current();
  }, [where, around, center?.latitude, center?.longitude]);
  useEffect(() => {
    arrange.current();
    const way = engine.current?.getSource('way');
    if (way && 'setData' in way)
      (way as { setData: (data: unknown) => void }).setData(waysOf(latest.current));
  }, [where, chosen, quiet]);
  // A new sign goes to its place before it is seen.
  useLayoutEffect(() => position(groups), [groups, ground]);

  const marks = (
    <div ref={signs} className="a-map-signs">
      {groups.map(({ places: [first, ...rest] }) => {
        const all = [first!, ...rest];
        const label = rest.length ? several(all.length) : first!.label;
        const content = (
          <>
            <b>{rest.length && first!.id !== chosen && !pictures ? all.length : first!.sign}</b>
            {pictures && rest.length > 0 && <small>{all.length}</small>}
            <i />
          </>
        );
        const shared = {
          className: 'a-map-sign',
          'data-id': first!.id,
          'data-chosen': first!.id === chosen || undefined,
          'data-quiet': all.every(({ id }) => quiet?.has(id)) || undefined,
        };
        if (!onChoose) return <span key={first!.id} {...shared} children={content} />;
        return (
          <button
            key={first!.id}
            type="button"
            {...shared}
            aria-label={label}
            title={label}
            onClick={() => {
              // Several come apart first. When they share one address, each press takes the next.
              const apart = rest.some((place) => distance(first!, place) > 0.04);
              if (apart && first!.id !== chosen) return show.current(all, true);
              onChoose((first!.id === chosen && rest[0]?.id) || first!.id);
            }}
          >
            {content}
          </button>
        );
      })}
    </div>
  );

  return (
    <div className="a-map" data-moves={moves || undefined} data-ready={!!ground || undefined}>
      <div ref={box} className="a-map-ground" />
      {ground ? createPortal(marks, ground) : marks}
      <small className="a-map-credit">
        {moves ? (
          <>
            <a href="https://openfreemap.org" target="_blank" rel="noreferrer">
              OpenFreeMap
            </a>{' '}
            <a href="https://www.openmaptiles.org/" target="_blank" rel="noreferrer">
              © OpenMapTiles
            </a>{' '}
            <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">
              © OpenStreetMap
            </a>
          </>
        ) : (
          '© OpenStreetMap'
        )}
      </small>
    </div>
  );
}

/** The way through each day. Lines from one day to the next would only cross them. */
function waysOf({ places, quiet }: TupaMapProps) {
  const near = nearby(places.filter(({ id, way }) => way && !quiet?.has(id)));
  return {
    type: 'Feature' as const,
    properties: {},
    geometry: {
      type: 'MultiLineString' as const,
      coordinates: [...Map.groupBy(near, ({ way }) => way).values()]
        .filter((way) => way.length > 1 && way[0]!.way !== undefined)
        .map((way) => way.map(({ latitude, longitude }) => [longitude, latitude])),
    },
  };
}
