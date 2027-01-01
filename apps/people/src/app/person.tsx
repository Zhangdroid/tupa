import { useNavigate, useRouter } from '@tanstack/react-router';
import { backToApp, stepBack } from '@tupa/app-web/app/back';
import { useSheets } from '@tupa/app-web/form';
import { useTranslations } from '@tupa/app-web/i18n';
import { Living, useSettling } from '@tupa/app-web/moment';
import { Empty, SyncNote } from '@tupa/app-web/parts';
import { useArrived, useRecords } from '@tupa/app-web/records';
import { Button, Grow, Icon, IconButton, toast } from '@tupa/controls';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { removePerson } from '../core/actions';
import { isSunUp, roundDays } from '../core/calendar';
import {
  linesOf,
  notesAbout,
  photosOf,
  soon,
  tripsWith,
  visitTo,
  type LineKind,
  type Person,
} from '../core/model';
import { FaceOf } from './face';
import { LitWindow } from './house';
import { useLibrary } from './library';
import { Fold, GiftLines, KnowLines, Long, Reach, Remind, useLineForm } from './lines';
import { PersonForm } from './person-form';
import { isSoonThere, PhotoChooser, Together } from './together';
import { useWords } from './words';

export function PersonPage({ personId }: { personId: string }) {
  const t = useTranslations();
  const navigate = useNavigate();
  const { library } = useLibrary();
  const arrived = useArrived();
  const person = library.byId.get(personId);
  if (!person && !arrived) return <div className="p-page" aria-busy="true" />;
  if (!person)
    return (
      <div className="p-page">
        <div className="a-main" data-page>
          <Empty
            title={t('person.missing')}
            action={t('common.back')}
            onAction={() => void navigate({ to: '/', replace: true })}
          />
        </div>
      </div>
    );
  return <Page person={person} />;
}

function Page({ person }: { person: Person }) {
  const t = useTranslations();
  const router = useRouter();
  const navigate = useNavigate();
  const show = useSheets();
  const store = useRecords();
  const { library } = useLibrary();
  const has = {
    gift: !person.remembered && linesOf(library, person, 'gift').length > 0,
    day: linesOf(library, person, 'day').length > 0,
    photo: photosOf(library, person).length > 0,
  };
  const isShared = has.photo || tripsWith(library, person).length > 0;
  const isNoted = notesAbout(library, person).length > 0;
  const own = (
    <>
      {has.gift && <Gifts person={person} />}
      {has.day && <Days person={person} />}
    </>
  );
  const back = () => {
    if (!stepBack(router, (href) => /^\/people\/?(\?|$)/.test(href))) void navigate({ to: '/' });
  };
  const remove = async () => {
    // The page goes first. Without its person it would say that nobody is here.
    await new Promise<void>((done) => {
      const stop = router.subscribe('onResolved', () => {
        stop();
        done();
      });
      back();
    });
    const undo = await removePerson(store, library, person);
    toast([t('common.deleted'), person.name].join(' · '), { onUndo: () => void undo() });
  };
  const edit = () =>
    show((sheet) => <PersonForm {...sheet} person={person} onDelete={() => void remove()} />);
  const page = useRef<HTMLDivElement>(null);
  useSettling(page, 'section, .p-columns > *, .p-lines > li, .p-columns button, .a-sync-note');
  return (
    <div className="p-page">
      <Bar title={person.name} onBack={() => backToApp(router) || back()} onEdit={edit} />
      <div className="a-main" data-page ref={page}>
        <Head person={person} onEdit={edit} />
        <div className="p-columns">
          <div>
            <Know person={person} />
            {isShared && own}
          </div>
          {(isShared || isNoted || has.gift || has.day) && (
            <div>
              {/* Without photos and trips, the gifts and days take their place. */}
              {!isShared && own}
              <Together person={person} />
            </div>
          )}
          <Offers person={person} has={has} />
        </div>
        <SyncNote />
      </div>
    </div>
  );
}

function Bar({ title, onBack, onEdit }: { title: string; onBack: () => void; onEdit: () => void }) {
  const t = useTranslations('common');
  const bar = useRef<HTMLDivElement>(null);
  const [isScrolled, setScrolled] = useState(false);
  useEffect(() => {
    const read = () => {
      const heading = document.querySelector('.p-page h1')?.getBoundingClientRect();
      setScrolled(Boolean(heading && heading.bottom < bar.current!.offsetHeight));
    };
    read();
    addEventListener('scroll', read, { passive: true });
    return () => removeEventListener('scroll', read);
  }, [title]);
  return (
    <div className="p-bar" ref={bar} data-scrolled={isScrolled || undefined}>
      <button type="button" className="p-round" aria-label={t('back')} onClick={onBack}>
        <Icon name="left" />
      </button>
      <b aria-hidden="true">{title}</b>
      <button type="button" className="p-round" aria-label={t('edit')} onClick={onEdit}>
        <Icon name="edit" />
      </button>
    </div>
  );
}

/** Who it is, when their day comes, and how it is where they are. */
function Head({ person, onEdit }: { person: Person; onEdit: () => void }) {
  const t = useTranslations('person');
  const { library, days, day, now, linked } = useLibrary();
  const words = useWords(day);
  const { relationship, livesIn, birthday, born, remembered } = person;
  const coming = days.find(({ key }) => key === person.id);
  const clock = !remembered && livesIn?.timeZone ? words.clockIn(livesIn.timeZone, now) : undefined;
  const isLight = livesIn && isSunUp(livesIn, now);
  const sentence = coming && { when: words.when(coming.day), rest: words.rest(coming.day) };
  const round = born && !remembered ? roundDays(born, day) : undefined;
  const facts = [
    // Without a year the sentence has said it.
    birthday && (birthday.year || birthday.lunar) && words.yearly(birthday),
    born && birthday?.lunar && words.long(born),
    round && t('round', { count: round.count, when: words.when(round.day) }),
  ].filter(Boolean);
  const visit = visitTo(library, person, day);
  const b = (text: ReactNode) => <b>{text}</b>;
  return (
    <header className="p-head">
      {coming && coming.left <= soon && !remembered ? (
        <LitWindow person={person} />
      ) : (
        <span className="p-big">
          <FaceOf person={person} />
        </span>
      )}
      <div>
        <h1 className="t-title">{person.name}</h1>
        <p>
          {[relationship !== person.name && relationship, livesIn?.name]
            .filter(Boolean)
            .join(' · ')}
        </p>
      </div>
      <div className="p-day">
        {coming ? (
          <p className="t-lead">
            {coming.years
              ? t.rich('turns', { b, years: coming.years, ...sentence })
              : t.rich(remembered ? 'theirDay' : 'birthday', {
                  ...{ b, ...sentence },
                })}
            {!coming.left && !remembered && (
              <>
                {' '}
                <Living emoji="🎂" move="glint" />
              </>
            )}
            {facts.length > 0 && <small>{facts.join(' · ')}</small>}
          </p>
        ) : (
          !remembered && <Button onClick={onEdit}>{t('addBirthday')}</Button>
        )}
        {clock && (
          <p>
            {t('clock', { time: clock, place: livesIn!.name })}{' '}
            {isLight !== undefined && (
              <Living emoji={isLight ? '☀️' : '🌙'} move={isLight ? 'spin' : 'glint'} />
            )}
          </p>
        )}
        {visit && isSoonThere(visit, day) && (
          <p>
            {t.rich(visit.from > day ? 'visit' : 'visiting', {
              ...{ place: livesIn!.name, when: words.when(visit.from) },
              trip: visit.title,
              a: (text) => (linked ? <a href={`/trip/${visit.id}`}>{text}</a> : <b>{text}</b>),
            })}
          </p>
        )}
        <div className="p-actions">
          <Reach person={person} />
        </div>
      </div>
    </header>
  );
}

/** A part of the page with its own way to add to it. An empty one is a single quiet line. */
function Part({
  title,
  kind,
  person,
  isEmpty,
  children,
}: {
  title: string;
  kind: LineKind;
  person: Person;
  isEmpty: boolean;
  children: ReactNode;
}) {
  const t = useTranslations('line');
  const { add } = useLineForm();
  return (
    <section>
      <header className="p-part">
        <h2 className="t-heading">{title}</h2>
        <IconButton icon="plus" label={t(`new.${kind}`)} onClick={() => add(kind, person)} />
      </header>
      {isEmpty ? (
        <button type="button" className="p-first" onClick={() => add(kind, person)}>
          {t(`first.${kind}`)}
        </button>
      ) : (
        children
      )}
    </section>
  );
}

function Know({ person }: { person: Person }) {
  const t = useTranslations('person');
  const { library } = useLibrary();
  const lines = linesOf(library, person, 'know');
  return (
    <Part
      title={t(person.remembered ? 'memories' : 'know')}
      kind="know"
      person={person}
      isEmpty={!lines.length && !person.note}
    >
      {/* What another app or an assistant wrote. */}
      {person.note && <p className="p-note">{person.note}</p>}
      <Long items={lines}>{(some) => <KnowLines lines={some} />}</Long>
    </Part>
  );
}

function Gifts({ person }: { person: Person }) {
  const t = useTranslations();
  const { library, days } = useLibrary();
  const [isOpen, setOpen] = useState(false);
  const all = linesOf(library, person, 'gift');
  const ideas = all.filter(({ given }) => !given);
  const given = all.filter(({ given }) => given).sort((a, b) => b.given!.localeCompare(a.given!));
  const coming = days.find(({ key }) => key === person.id);
  return (
    <Part title={t('person.gifts')} kind="gift" person={person} isEmpty={!all.length}>
      <Long items={ideas}>{(some) => <GiftLines lines={some} />}</Long>
      {coming && ideas.length > 0 && <Remind person={person} coming={coming} />}
      {given.length > 0 && (
        <Grow>
          <Fold isOpen={isOpen} onOpen={setOpen}>
            {t('gift.before', { count: given.length })}
          </Fold>
          {isOpen && <GiftLines lines={given} />}
        </Grow>
      )}
    </Part>
  );
}

/** What is not here yet takes one row, and no heading above nothing. */
function Offers({
  person,
  has,
}: {
  person: Person;
  has: { gift: boolean; day: boolean; photo: boolean };
}) {
  const t = useTranslations();
  const show = useSheets();
  const { add } = useLineForm();
  const offers = [
    !has.gift && !person.remembered && ['line.new.gift', () => add('gift', person)],
    !has.day && ['line.new.day', () => add('day', person)],
    !has.photo && [
      'together.choose',
      () => show((sheet) => <PhotoChooser {...sheet} person={person} />),
    ],
  ].filter((one) => one !== false) as ['line.new.gift', () => void][];
  if (!offers.length) return null;
  return (
    <div className="p-actions p-offers">
      {offers.map(([label, onClick]) => (
        <Button key={label} onClick={onClick}>
          <Icon name="plus" />
          {t(label)}
        </Button>
      ))}
    </div>
  );
}

/** Other days of the year with this person. */
function Days({ person }: { person: Person }) {
  const t = useTranslations();
  const { days, day } = useLibrary();
  const words = useWords(day);
  const { edit } = useLineForm();
  const some = days.filter(({ line, people }) => line && people.includes(person));
  return (
    <Part title={t('person.days')} kind="day" person={person} isEmpty={!some.length}>
      <ul className="p-lines">
        {some.map(({ key, line, people, years, day }) => (
          <li key={key}>
            <button
              type="button"
              className="p-words"
              aria-label={t('line.open', { text: line!.text })}
              onClick={() => edit(line!)}
            >
              {line!.text}
              <small>
                {[
                  ...people.filter((one) => one !== person).map(({ name }) => name),
                  words.dateAndLeft(day),
                  ...(years ? [t('home.years', { years })] : []),
                ].join(' · ')}
              </small>
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}
