import type { OpenSheet } from '@tupa/app-web/form';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { useOriginal, useSmall } from '@tupa/app-web/photo/small';
import { whenTaken } from '@tupa/app-web/photo/taken';
import { TripPicture } from '@tupa/app-web/photo/trip';
import { useRecords } from '@tupa/app-web/records';
import { addDays } from '@tupa/app-web/time';
import { sniff } from '@tupa/app-web/uploads/sniff';
import { AsyncButton, Button, Icon, IconButton, Sheet, toast } from '@tupa/controls';
import { useEffect, useRef, useState } from 'react';
import { addPhoto, leaveTrip, linkPhotos } from '../core/actions';
import { notesAbout, photosOf, tripsWith, type Person, type Photo, type Trip } from '../core/model';
import { useLibrary } from './library';
import { Fold, Long } from './lines';
import { useWords } from './words';

/** The small copy of a photo. */
function Small({ photo }: { photo: Photo }) {
  const small = useSmall(photo);
  if (small) return <img src={small.url} alt="" />;
  return small === null ? <Icon name="photo" /> : null;
}

/** What the two did: the photos, the trips and the notes that name this person. */
export function Together({ person }: { person: Person }) {
  const t = useTranslations('together');
  const show = useSheets();
  const { library, day, linked } = useLibrary();
  const words = useWords(day);
  const trips = tripsWith(library, person);
  const photos = photosOf(library, person);
  const notes = notesAbout(library, person);
  // Somebody else can have the same name.
  const [isAsked, setAsked] = useState(false);
  const choose = () => show((sheet) => <PhotoChooser {...sheet} person={person} />);
  return (
    <>
      {photos.length > 0 && (
        <section>
          <header className="p-part">
            <h2 className="t-heading">{t('photos')}</h2>
            <IconButton icon="plus" label={t('choose')} onClick={choose} />
          </header>
          <Long items={photos}>
            {(some) => (
              <ul className="p-photos">
                {some.map((photo) => (
                  <li key={photo.id}>
                    <button
                      type="button"
                      aria-label={t('open', { day: words.long(photo.order.slice(0, 10)) })}
                      onClick={() =>
                        show((sheet) => <PhotoSheet {...sheet} person={person} photo={photo} />)
                      }
                    >
                      <Small photo={photo} />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Long>
        </section>
      )}
      {trips.length > 0 && (
        <section>
          <h2 className="t-heading">{t('trips')}</h2>
          <Long items={trips} first={3}>
            {(some) => (
              <ul className="p-trips">
                {some.map((trip) => (
                  <TripRow key={trip.id} trip={trip} person={person} isAsked={isAsked} />
                ))}
              </ul>
            )}
          </Long>
          <Fold isOpen={isAsked} onOpen={setAsked}>
            {t('wrong', { name: person.name })}
          </Fold>
        </section>
      )}
      {notes.length > 0 && (
        <section>
          <h2 className="t-heading">{t('notes')}</h2>
          <Long items={notes} first={3}>
            {(some) => (
              <ul className="p-rows">
                {some.map(({ id, title, changed }) => {
                  const inner = (
                    <>
                      <Icon name="notebook" />
                      <span>
                        <b>{title}</b>
                        <small>{words.long(new Date(changed || Date.now()).toISOString())}</small>
                      </span>
                    </>
                  );
                  return (
                    <li key={id}>
                      {linked ? (
                        <a className="p-row" href={`/note/${id}`}>
                          {inner}
                        </a>
                      ) : (
                        <span className="p-row">{inner}</span>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </Long>
        </section>
      )}
    </>
  );
}

/** A trip with this person. A wrong one, of somebody with the same name, goes with one tap. */
function TripRow({ trip, person, isAsked }: { trip: Trip; person: Person; isAsked: boolean }) {
  const t = useTranslations('together');
  const store = useRecords();
  const { day, linked } = useLibrary();
  const words = useWords(day);
  const inner = (
    <>
      <span className="p-shot">
        <TripPicture trip={trip} />
      </span>
      <span>
        <b>{trip.title}</b>
        {trip.from && (
          <small>{trip.from > day ? words.dateAndLeft(trip.from) : words.long(trip.from)}</small>
        )}
      </span>
    </>
  );
  return (
    <li>
      {linked ? (
        <a className="p-row" href={`/trip/${trip.id}`}>
          {inner}
        </a>
      ) : (
        <span className="p-row">{inner}</span>
      )}
      {isAsked && (
        <button
          type="button"
          className="p-not"
          aria-label={t('notThis', { name: person.name, trip: trip.title })}
          onClick={() =>
            void leaveTrip(store, person, trip.id).then((undo) =>
              toast(t('left', { name: person.name, trip: trip.title }), {
                onUndo: () => void undo(),
              }),
            )
          }
        >
          <Icon name="close" />
        </button>
      )}
    </li>
  );
}

/** One photo, large. */
function PhotoSheet({
  open,
  onClose,
  person,
  photo,
}: OpenSheet & { person: Person; photo: Photo }) {
  const t = useTranslations('together');
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  const small = useSmall(photo);
  const original = useOriginal(photo);
  const without = async () => {
    onClose();
    const links = library.photos.filter(({ id }) => id === photo.id);
    await linkPhotos(store, person, links, new Set());
    toast(t('without', { name: person.name }), {
      onUndo: () => void linkPhotos(store, person, [{ ...photo, people: [] }], new Set([photo.id])),
    });
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={words.long(photo.order.slice(0, 10))}
      footer={
        <div className="a-form-actions">
          <div>
            <Button onClick={() => void without()}>{t('notIn', { name: person.name })}</Button>
          </div>
        </div>
      }
    >
      <div className="p-large" style={{ aspectRatio: small?.ratio ?? 1.5 }}>
        {(original ?? small) && <img src={original ?? small!.url} alt={photo.title} />}
      </div>
    </Sheet>
  );
}

const page = 60;

/** All photos in the house. Whoever is in one gets marked with a tap. */
export function PhotoChooser({ open, onClose, person }: OpenSheet & { person: Person }) {
  const t = useTranslations('together');
  const common = useTranslations('common');
  const store = useRecords();
  const { library, day } = useLibrary();
  const words = useWords(day);
  const { photos } = library;
  const [chosen, setChosen] = useState<ReadonlySet<string>>(
    () =>
      new Set(
        photos
          .filter(({ people }) => people.some((one) => one.person === person.id))
          .map(({ id }) => id),
      ),
  );
  const [count, setCount] = useState(page);
  const files = useRef<HTMLInputElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const hasMore = photos.length > count;
  useEffect(() => {
    if (!hasMore) return;
    const watch = new IntersectionObserver(
      ([entry]) => entry!.isIntersecting && setCount((now) => now + page),
    );
    watch.observe(end.current!);
    return () => watch.disconnect();
  }, [hasMore, count]);
  const add = async (list: File[]) => {
    for (const file of list)
      try {
        const type = sniff(new Uint8Array(await file.slice(0, 64).arrayBuffer())) ?? file.type;
        if (!type.startsWith('image/')) throw Error('not_a_picture');
        const id = await addPhoto(
          store,
          person,
          new File([file], file.name, { type }),
          await whenTaken(file),
        );
        setChosen((now) => new Set([...now, id]));
      } catch (error) {
        console.error(error);
        toast(t('unreadable'));
      }
  };
  return (
    <Sheet
      open={open}
      onOpenChange={(next) => !next && onClose()}
      title={t('who', { name: person.name })}
      footer={
        <div className="a-form-actions">
          <div>
            <AsyncButton
              variant="primary"
              action={async () => {
                await linkPhotos(store, person, photos, chosen);
                onClose();
              }}
              busy={common('saving')}
              done={common('saved')}
              onError={() => toast(common('saveFailed'))}
            >
              {common('save')}
            </AsyncButton>
          </div>
        </div>
      }
    >
      <div className="p-chooser">
        <Button onClick={() => files.current?.click()}>
          <Icon name="camera" />
          {t('device')}
        </Button>
        <input
          ref={files}
          type="file"
          accept="image/*,.heic"
          multiple
          hidden
          onChange={(event) => {
            void add([...(event.target.files ?? [])]);
            event.target.value = '';
          }}
        />
        {photos.length > 0 ? (
          <ul className="p-photos">
            {photos.slice(0, count).map((photo) => (
              <li key={photo.id}>
                <button
                  type="button"
                  aria-pressed={chosen.has(photo.id)}
                  aria-label={t('open', { day: words.long(photo.order.slice(0, 10)) })}
                  onClick={() => {
                    const next = new Set(chosen);
                    if (!next.delete(photo.id)) next.add(photo.id);
                    setChosen(next);
                  }}
                >
                  <Small photo={photo} />
                  <i>
                    <Icon name="check" />
                  </i>
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p>{t('noPhotos')}</p>
        )}
        <div ref={end} />
      </div>
    </Sheet>
  );
}

/** So long before a trip begins it is worth a word on the page of who lives there. */
export const isSoonThere = (trip: Trip, day: string) => trip.from <= addDays(day, 120);
