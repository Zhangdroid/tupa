import { Link } from '@tanstack/react-router';
import { useSheets } from '@tupa/app-web/form';
import { HomePage, WaitingForRecords } from '@tupa/app-web/home';
import { useTranslations } from '@tupa/app-web/i18n';
import { Living, useSettling } from '@tupa/app-web/moment';
import { useArrived } from '@tupa/app-web/records';
import { SceneSlot } from '@tupa/app-web/scene';
import { Button, Grow, Icon, SearchField } from '@tupa/controls';
import { useDeferredValue, useRef, useState, type ReactNode } from 'react';
import { findPeople, leading, linesOf, newFaces, type Coming, type Person } from '../core/model';
import { BringButton, PeopleSettings } from './bring';
import { FaceOf, FacesOf } from './face';
import { useLibrary } from './library';
import { GiftLines, KnowLines, Reach, Remind, useLineForm } from './lines';
import { NewFaceSheet } from './new-face';
import { PersonForm } from './person-form';
import { useWords } from './words';

/** From here on it is quicker to type a name than to look for it. */
const many = 12;

export function Home() {
  const t = useTranslations();
  const show = useSheets();
  const { library, days, quiet } = useLibrary();
  const { people } = library;
  const isKnown = useArrived(people.length > 0);
  const [q, setQ] = useState('');
  const late = useDeferredValue(q.trim());
  const lead = leading(days);
  const births = lead.filter(({ line }) => !line);
  // Put the next birthdays first. Keep people without a day within reach, too.
  const contacts = new Set([...days.flatMap((day) => day.people), ...people]);
  const others = newFaces(library, quiet).slice(0, 4);
  const page = useRef<HTMLDivElement>(null);
  useSettling(
    page,
    'section, button, .p-contacts > a, .p-rows, .p-rows > li, .t-search',
    people.length > 0,
  );

  return (
    <HomePage
      title={people.length ? t('home.title') : undefined}
      door={!people.length && isKnown}
      settings={PeopleSettings}
    >
      {people.length ? (
        <div className="p-home" ref={page}>
          <header>
            <Greeting lead={lead} />
            <div className="p-ready">
              {births.slice(0, 3).map((coming) => (
                <Ready key={coming.key} coming={coming} isNamed={births.length > 1} />
              ))}
            </div>
            <div className="p-contacts">
              {Array.from(contacts)
                .slice(0, many)
                .map((person) => (
                  <Link key={person.id} to="/$personId" params={{ personId: person.id }}>
                    <FaceOf person={person} />
                    <span>{person.name}</span>
                  </Link>
                ))}
            </div>
          </header>
          {people.length > many && (
            <SearchField
              label={t('home.search')}
              clearLabel={t('home.clear')}
              value={q}
              onValueChange={setQ}
            />
          )}
          <Grow>
            {late ? (
              <Found people={findPeople(library, late)} days={days} q={late} />
            ) : (
              <Ahead days={days.filter((one) => !lead.includes(one))} />
            )}
          </Grow>
          {others.length > 0 && !late && (
            <section className="p-others">
              <h2 className="t-heading">{t('found.title')}</h2>
              <div>
                {others.map((face) => (
                  <button
                    key={face.name}
                    type="button"
                    className="p-suggestion"
                    onClick={() => show((sheet) => <NewFaceSheet {...sheet} face={face} />)}
                  >
                    <Icon name="plus" />
                    <span>{face.name}</span>
                    <small>{face.trip}</small>
                  </button>
                ))}
              </div>
            </section>
          )}
        </div>
      ) : !isKnown ? (
        <WaitingForRecords />
      ) : (
        <div className="none">
          <SceneSlot scene="arch" />
          <div data-quiet>
            <h1 className="t-title">{t('home.empty')}</h1>
            <p>{t('home.emptyBody')}</p>
            <div className="p-actions">
              <Button variant="primary" onClick={() => show((sheet) => <PersonForm {...sheet} />)}>
                {t('form.new')}
              </Button>
              <BringButton>{t('bring.contacts')}</BringButton>
            </div>
          </div>
        </div>
      )}
    </HomePage>
  );
}

/** Whose day comes next, in one sentence. */
function Greeting({ lead }: { lead: readonly Coming[] }) {
  const t = useTranslations('lead');
  const { library, day } = useLibrary();
  const words = useWords(day);
  const b = (text: ReactNode) => <b>{text}</b>;
  const births = lead.filter(({ line }) => !line);
  const [first] = births;
  const at = first && { when: words.when(first.day), rest: words.rest(first.day) };
  /** Their name is the way to them. */
  const linked = (text: ReactNode) => (
    <Link to="/$personId" params={{ personId: first!.people[0]!.id }}>
      <b>{text}</b>
    </Link>
  );
  const names = (people: readonly Person[]) => words.list(people.map(({ name }) => name));
  return (
    <p className="t-title p-greeting">
      {!lead.length && <span>{t.rich('none', { b, count: library.people.length })}</span>}
      {first && (
        <span>
          {births.length > 1
            ? t.rich('birthdays', {
                ...{ b, ...at! },
                names: names(births.flatMap(({ people }) => people)),
              })
            : first.years
              ? t.rich('turns', {
                  a: linked,
                  b,
                  name: first.people[0]!.name,
                  years: first.years,
                  ...at!,
                })
              : t.rich('birthday', { a: linked, b, name: first.people[0]!.name, ...at! })}
          {!first.left && (
            <>
              {' '}
              <Living emoji="🎂" move="glint" />
            </>
          )}
        </span>
      )}
      {lead
        .filter(({ line }) => line)
        .map(({ key, line, people, years, day }) => (
          <span key={key}>
            {first && ' '}
            {t.rich('day', {
              ...{ b, names: names(people), text: line!.text, when: words.when(day) },
              rest: words.rest(day),
              years: years ?? 0,
            })}
          </span>
        ))}
    </p>
  );
}

/** What helps now: what to keep in mind, the ideas for a gift, and on the day a way to call. */
function Ready({
  coming,
  isNamed,
}: {
  coming: Coming;
  /** The sentence above names one person, so their name is needed only beside others. */
  isNamed: boolean;
}) {
  const t = useTranslations();
  const { library } = useLibrary();
  const { add } = useLineForm();
  const person = coming.people[0]!;
  const facts = linesOf(library, person, 'know');
  // What must not be forgotten, or else the first line. The rest is on their page.
  const pinned = facts.filter(({ first }) => first);
  const know = pinned.length ? pinned.slice(0, 2) : facts.slice(0, 1);
  const gifts = linesOf(library, person, 'gift').filter(({ given }) => !given);
  return (
    <section>
      {isNamed && (
        <h2 className="p-name">
          <Link to="/$personId" params={{ personId: person.id }}>
            <FaceOf person={person} />
            <span>{person.name}</span>
            <Icon name="right" />
          </Link>
        </h2>
      )}
      {know.length > 0 && <KnowLines lines={know} />}
      {gifts.length > 0 && (
        <>
          <h3>{t('person.gifts')}</h3>
          <GiftLines lines={gifts.slice(0, 3)} />
        </>
      )}
      <div className="p-actions">
        {coming.left === 0 && <Reach person={person} />}
        <Remind person={person} coming={coming} />
        {!gifts.length && coming.left > 0 && (
          <Button onClick={() => add('gift', person)}>{t('line.new.gift')}</Button>
        )}
        {!isNamed && (
          <Link to="/$personId" params={{ personId: person.id }} className="p-fold p-more">
            {person.name}
            <Icon name="right" />
          </Link>
        )}
      </div>
    </section>
  );
}

/** Mum is called so because she is that, and once is enough. */
export const aboutOf = ({ name, relationship }: Person) =>
  relationship === name ? '' : relationship;

/** One line for each day, as on the board of a station. */
function Row({ coming }: { coming: Coming }) {
  const t = useTranslations('home');
  const { day: today } = useLibrary();
  const words = useWords(today);
  const { edit } = useLineForm();
  const { people, line, day, left, years } = coming;
  const [person] = people;
  // The age is what people look for, so it stands first. On a phone it stands alone.
  const age = years && t(line ? 'years' : 'turns', { years });
  const who = line ? words.list(people.map(({ name }) => name)) : aboutOf(person!);
  const inner = (
    <>
      <time dateTime={day}>
        <b>{words.short(day)}</b>
        <small>{words.weekday(day)}</small>
      </time>
      {line ? <FacesOf people={people} /> : <FaceOf person={person!} />}
      <span>
        <b>{line ? line.text : person!.name}</b>
        <small>
          {age}
          {who && <i data-extra={age ? '' : undefined}>{age ? ` · ${who}` : who}</i>}
        </small>
      </span>
      <small className="p-left">{words.left(left)}</small>
    </>
  );
  return (
    <li>
      {line ? (
        <button type="button" className="p-row" data-dated onClick={() => edit(line)}>
          {inner}
        </button>
      ) : (
        <Link to="/$personId" params={{ personId: person!.id }} className="p-row" data-dated>
          {inner}
        </Link>
      )}
    </li>
  );
}
function PersonRow({ person }: { person: Person }) {
  return (
    <li>
      <Link to="/$personId" params={{ personId: person.id }} className="p-row">
        <FaceOf person={person} />
        <span>
          <b>{person.name}</b>
          {aboutOf(person) && <small>{aboutOf(person)}</small>}
        </span>
      </Link>
    </li>
  );
}

/** The days ahead, then those whose day nobody has written down. */
function Ahead({ days }: { days: readonly Coming[] }) {
  const t = useTranslations('home');
  const { library } = useLibrary();
  const without = library.people.filter(({ birthday }) => !birthday);
  if (!days.length && !without.length) return null;
  return (
    <div className="p-ahead">
      {days.length > 0 && (
        <ul className="p-rows">
          {days.map((coming) => (
            <Row key={coming.key} coming={coming} />
          ))}
        </ul>
      )}
      {without.length > 0 && (
        <section>
          <h2 className="t-heading">{t('without')}</h2>
          <ul className="p-rows">
            {without.map((person) => (
              <PersonRow key={person.id} person={person} />
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function Found({
  people,
  days,
  q,
}: {
  people: readonly Person[];
  days: readonly Coming[];
  q: string;
}) {
  const t = useTranslations('home');
  if (!people.length) return <p role="status">{t('nothing', { q })}</p>;
  return (
    <div className="p-ahead">
      <ul className="p-rows">
        {people.map((person) => {
          const own = days.find(({ key }) => key === person.id);
          return own ? (
            <Row key={person.id} coming={own} />
          ) : (
            <PersonRow key={person.id} person={person} />
          );
        })}
      </ul>
    </div>
  );
}
