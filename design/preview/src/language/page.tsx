import {
  AvatarButton,
  Button,
  Card,
  Dock,
  Ground,
  Grow,
  Headline,
  Icon,
  type IconName,
  Niche,
  Segmented,
  setScheme,
  Sheet,
  Stage,
  SwitchRow,
  TextField,
  toast,
  Trail,
  usePrefersDark,
  Words as Emphasis,
} from '@tupa/controls';
import { palettes, Scene } from '@tupa/scenes';
import { type ReactNode, useState } from 'react';
import mark from '../../../brand/tupa.svg';
import markDark from '../../../brand/tupa-dark.svg';
import bridge from './photo-bridge.webp';
import temple from './photo-temple.webp';
import before from './setup-before.webp';
import type { Words } from './words';

/** Every rule of design/language.md as something to look at. Change the rule and this page together. */
export const LanguagePage = ({ t, controls }: { t: Words; controls?: ReactNode }) => (
  <Stage className="l-page" dock={<Corner t={t} />}>
    <Top controls={controls} />
    <Opening t={t} />
    <Setup t={t} />
    <Light t={t} />
    <Standing t={t} />
    <Lines t={t} />
    <Picture t={t} />
    <Photo t={t} />
    <Details t={t} />
    <Moving t={t} />
    <Growing t={t} />
    <Edge t={t} />
    <Frame t={t} />
    <Plainly t={t} />
    <Type t={t} />
    <Strong t={t} />
    <Materials t={t} />
    <footer className="l-foot">
      <Ground stones light="50%" />
      <p className="t-small">{t.footer}</p>
    </footer>
  </Stage>
);

const Mark = () => {
  const dark = usePrefersDark();
  return (
    <span className="l-mark">
      <img src={dark ? markDark : mark} alt="" width="40" height="40" />
      Tupa
    </span>
  );
};

const Top = ({ controls }: { controls?: ReactNode }) => {
  const dark = usePrefersDark();
  return (
    <header className="l-top l-wide">
      <Mark />
      <span className="l-end">
        {controls}
        <button
          type="button"
          className="l-scheme"
          aria-label={dark ? 'Light' : 'Dark'}
          onClick={() => setScheme(dark ? 'light' : 'dark')}
        >
          <Icon name={dark ? 'sun' : 'moon'} />
        </button>
      </span>
    </header>
  );
};

const Opening = ({ t }: { t: Words }) => (
  <section className="l-opening">
    <div className="l-wide">
      <div data-quiet>
        <h1 className="t-display">
          {t.home[0]} <br />
          {t.home[1]}
        </h1>
        <p className="t-lead">{t.homeLead}</p>
      </div>
      <Scene
        scene="arch"
        palette={palettes.forest}
        className="l-arch"
        spill
        quiet="[data-quiet], .l-section"
      />
    </div>
    <Ground stones light="var(--door)" />
  </section>
);

const Setup = ({ t }: { t: Words }) => {
  const [view, setView] = useState('after');
  return (
    <section className="l-wide l-section">
      <div className="l-head">
        <div>
          <h2 className="t-title">{t.setup}</h2>
          <p className="t-lead">{t.setupLead}</p>
        </div>
        <Segmented
          id="setup"
          surface="bar"
          aria-label={t.setup}
          value={view}
          onValueChange={setView}
          items={[
            { value: 'before', label: t.before },
            { value: 'after', label: t.after },
          ]}
        />
      </div>
      <figure className="l-window" data-view={view}>
        {view === 'before' ? <img src={before} alt={t.beforeNote} /> : <SetupPage t={t} />}
      </figure>
      <p className="t-small">{view === 'before' ? t.beforeNote : t.afterNote}</p>
    </section>
  );
};

/** Only a picture of the page. The fields work, but nothing is sent. */
const SetupPage = ({ t }: { t: Words }) => (
  <div className="l-setup">
    <Mark />
    <div className="l-setup-main">
      <Scene scene="arch" palette={palettes.forest} className="l-setup-arch" />
      <Card>
        <p className="t-small">{t.form.step}</p>
        <h3>{t.form.title}</h3>
        <p className="l-muted">{t.form.intro}</p>
        <TextField label={t.form.name} autoComplete="off" />
        <TextField label={t.form.email} autoComplete="off" />
        <Button variant="primary">{t.form.go}</Button>
        <Button variant="ghost">{t.form.other}</Button>
      </Card>
    </div>
    <Ground stones light="var(--door)" />
    <p className="l-setup-foot t-small">
      <span>my.example.com</span>
      <span>{t.form.about}</span>
    </p>
  </div>
);

const Rule = ({
  t,
  rule,
  yes,
  no,
}: {
  t: Words;
  rule: { title: string; text: string; yes: string; no: string };
  yes: ReactNode;
  no: ReactNode;
}) => (
  <section className="l-wide l-section">
    <h2 className="t-title">{rule.title}</h2>
    <p className="t-lead">{rule.text}</p>
    <div className="l-pair">
      <figure>
        <Card className="l-show">{yes}</Card>
        <figcaption>
          <Icon name="check" />
          <span>
            <b>{t.yes}</b> {rule.yes}
          </span>
        </figcaption>
      </figure>
      <figure data-no="">
        <Card className="l-show">{no}</Card>
        <figcaption>
          <Icon name="close" />
          <span>
            <b>{t.no}</b> {rule.no}
          </span>
        </figcaption>
      </figure>
    </div>
  </section>
);

const placeIcons: IconName[] = ['computer', 'nas', 'server'];
const Light = ({ t }: { t: Words }) => {
  const [chosen, choose] = useState(0);
  return (
    <Rule
      t={t}
      rule={t.rules.light}
      yes={
        <div className="l-places">
          {t.places.map((place, i) => (
            <button key={place} type="button" aria-pressed={i === chosen} onClick={() => choose(i)}>
              <Niche icon={placeIcons[i]!} lit={i === chosen} />
              {place}
            </button>
          ))}
        </div>
      }
      no={
        <div className="l-places">
          {t.places.map((place, i) => (
            <span key={place}>
              <Niche icon={placeIcons[i]!} lit />
              {place}
            </span>
          ))}
        </div>
      }
    />
  );
};

const thingIcons: IconName[] = ['suitcase', 'mail', 'books'];
const Standing = ({ t }: { t: Words }) => {
  const things = t.things.map((thing, i) => (
    <span key={thing}>
      <i>
        <Icon name={thingIcons[i]!} />
      </i>
      <b>{thing}</b>
    </span>
  ));
  return (
    <Rule
      t={t}
      rule={t.rules.ground}
      yes={
        <div className="l-things">
          <div>{things}</div>
          <Ground />
        </div>
      }
      no={
        <div className="l-things l-afloat">
          <div>{things}</div>
        </div>
      }
    />
  );
};

const stepIcons: IconName[] = ['letter', 'talk', 'key'];
const Steps = ({ t }: { t: Words }) =>
  t.steps.map(([title, text], i) => (
    <li key={title}>
      <Niche icon={stepIcons[i]!} lit={i === 0} />
      <h3 className="t-heading">{title}</h3>
      <p className="t-small">{text}</p>
    </li>
  ));
const Lines = ({ t }: { t: Words }) => (
  <Rule
    t={t}
    rule={t.rules.lines}
    yes={
      <Trail>
        <Steps t={t} />
      </Trail>
    }
    no={
      <div className="l-foreign">
        <svg viewBox="0 0 480 240" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 150C90 110 150 190 240 150S390 110 480 150V240H0Z" />
          <path d="M0 185C90 145 150 225 240 185S390 145 480 185V240H0Z" />
        </svg>
        <ol>
          <Steps t={t} />
        </ol>
      </div>
    }
  />
);

const sceneNames = ['arch', 'tower', 'mountain'] as const;
const Picture = ({ t }: { t: Words }) => {
  const [scene, setScene] = useState<(typeof sceneNames)[number]>('tower');
  const [owner, setOwner] = useState<'forest' | 'dusk'>('dusk');
  const rule = t.rules.picture;
  return (
    <Rule
      t={t}
      rule={rule}
      yes={
        <div className="l-picture">
          <Scene scene={scene} palette={palettes[owner]} className="l-scene" />
          <div>
            <Segmented
              id="scene"
              surface="bar"
              aria-label={rule.yes}
              value={scene}
              onValueChange={(value) => setScene(value as typeof scene)}
              items={sceneNames.map((value) => ({ value, label: rule.scenes[value] }))}
            />
            <Segmented
              id="owner"
              surface="bar"
              aria-label={rule.title}
              value={owner}
              onValueChange={(value) => setOwner(value as typeof owner)}
              items={[
                { value: 'forest', label: rule.tupa },
                { value: 'dusk', label: rule.trip },
              ]}
            />
          </div>
        </div>
      }
      no={
        <div className="l-poster">
          <Scene scene="tower" palette={palettes.dusk} className="l-scene" />
        </div>
      }
    />
  );
};

/** The way each emoji moves. */
const moves: Record<string, string> = {
  '👋': 'wave',
  '☀️': 'turn',
  '❄️': 'turn',
  '🌤️': 'drift',
  '🌙': 'drift',
};
const Emoji = ({ children }: { children: string }) => {
  const [turn, again] = useState(0);
  return (
    <span className="l-emoji" aria-hidden="true" onPointerEnter={() => again(turn + 1)}>
      <i key={turn} data-move={moves[children]}>
        {children}
      </i>
    </span>
  );
};
/** One sentence. *Facts* stand out, a temperature has its color, and the emoji are alive. */
const Moment = ({ children }: { children: string }) => (
  <p className="l-moment">
    {children.split(/(\*[^*]+\*|👋|☀️|❄️|🌤️|🌙)/).map((part, i) => {
      if (moves[part]) return <Emoji key={i}>{part}</Emoji>;
      if (!part.startsWith('*')) return part;
      const fact = part.slice(1, -1);
      const degrees = /^(-?\d+)°C$/.exec(fact)?.[1];
      const warmth = degrees && (+degrees < 18 ? 'cool' : +degrees >= 26 ? 'warm' : undefined);
      return (
        <b key={i} data-warmth={warmth}>
          {fact}
        </b>
      );
    })}
  </p>
);

/* Both are used under the Unsplash License. */
const photos = {
  temple: {
    src: temple,
    by: 'Su San Lee',
    page: 'https://unsplash.com/photos/pagoda-surrounded-by-trees-E_eWwM29wfU',
  },
  bridge: {
    src: bridge,
    by: 'Maarten van den Heuvel',
    page: 'https://unsplash.com/photos/golden-gate-bridge-during-daytime-gZXx8lKAb7Y',
  },
};
const Photo = ({ t }: { t: Words }) => {
  const p = t.photo;
  const [view, setView] = useState<'temple' | 'bridge' | 'none'>('temple');
  const photo = view === 'none' ? undefined : photos[view];
  const trip = p.trips[view === 'bridge' ? 1 : 0]!;
  return (
    <section className="l-wide l-section">
      <div className="l-head">
        <div>
          <h2 className="t-title">{p.title}</h2>
          <p className="t-lead">{p.text}</p>
        </div>
        <Segmented
          id="photo"
          surface="bar"
          aria-label={p.title}
          value={view}
          onValueChange={(value) => setView(value as typeof view)}
          items={[
            { value: 'temple', label: p.dusk },
            { value: 'bridge', label: p.noon },
            { value: 'none', label: p.none },
          ]}
        />
      </div>
      <figure className="l-window">
        <div className="l-trip">
          {photo ? (
            <img key={view} className="l-photo" src={photo.src} alt="" />
          ) : (
            <>
              <Scene scene="tower" palette={palettes.dusk} className="l-trip-scene" />
              <Ground />
            </>
          )}
          <div className="l-trip-words" data-theme={photo && 'dark'}>
            <h3>{trip.name}</h3>
            <Moment key={view}>{trip.moment}</Moment>
            {photo && (
              <p className="t-small">
                {p.by} <a href={photo.page}>{photo.by}</a>, Unsplash
              </p>
            )}
          </div>
          <Card>
            <h4 className="t-heading">{p.day}</h4>
            <ul>
              {trip.plans.map(([time, plan]) => (
                <li key={time}>
                  <span className="l-muted">{time}</span> {plan}
                </li>
              ))}
            </ul>
          </Card>
        </div>
      </figure>
      <p className="t-small">{p.notes[view]}</p>
    </section>
  );
};

const Details = ({ t }: { t: Words }) => {
  const rule = t.rules.details;
  const [place, setPlace] = useState('0');
  return (
    <Rule
      t={t}
      rule={rule}
      yes={
        <div className="l-details">
          <Moment key={place}>{rule.moments[+place]!}</Moment>
          <Segmented
            id="place"
            surface="bar"
            aria-label={rule.title}
            value={place}
            onValueChange={setPlace}
            items={rule.places.map((label, i) => ({ value: String(i), label }))}
          />
        </div>
      }
      no={
        <p className="l-moment l-noisy">
          {rule.noise.split(' ').map((word, i) => (
            <span key={i}>{word} </span>
          ))}
        </p>
      }
    />
  );
};

/** Two pages in one box. It repeats the timing of the real page change, which moves whole pages. */
const Rooms = ({ t, cut = false }: { t: Words; cut?: boolean }) => {
  const m = t.rules.motion;
  const [inside, setInside] = useState<boolean>();
  const room = (deep: boolean) => (
    <div className="l-room" key={String(deep)} data-on={deep === !!inside ? '' : undefined}>
      <h3 className="t-heading">{deep ? t.sample : m.trips}</h3>
      <p className="t-small">{deep ? m.dates : t.sample}</p>
      <Button onClick={() => setInside(!deep)}>{deep ? m.back : m.open}</Button>
    </div>
  );
  return (
    <div
      className="l-rooms"
      data-cut={cut ? '' : undefined}
      data-went={inside === undefined ? undefined : inside ? 'in' : 'out'}
    >
      <Mark />
      <div>
        {room(false)}
        {room(true)}
      </div>
      <Ground />
    </div>
  );
};
const Moving = ({ t }: { t: Words }) => (
  <Rule t={t} rule={t.rules.motion} yes={<Rooms t={t} />} no={<Rooms t={t} cut />} />
);

const kinds = ['activity', 'stay', 'flight'] as const;
const Fields = ({ t, cut = false }: { t: Words; cut?: boolean }) => {
  const g = t.rules.grow;
  const [kind, setKind] = useState<(typeof kinds)[number]>('activity');
  const Box = cut ? 'div' : Grow;
  return (
    <div className="l-fields">
      <Segmented
        aria-label={g.title}
        value={kind}
        onValueChange={setKind}
        items={kinds.map((value) => ({ value, label: g.kinds[value] }))}
      />
      <Box>
        <div>
          {kind === 'flight' && <TextField label={g.number} autoComplete="off" />}
          {kind !== 'stay' && <TextField label={g.starts} autoComplete="off" />}
          <TextField label={g.place} autoComplete="off" />
          {kind === 'flight' && <TextField label={g.leave} autoComplete="off" />}
        </div>
      </Box>
      <Ground />
    </div>
  );
};
const Growing = ({ t }: { t: Words }) => (
  <Rule t={t} rule={t.rules.grow} yes={<Fields t={t} />} no={<Fields t={t} cut />} />
);

const Days = ({ t, torn = false }: { t: Words; torn?: boolean }) => (
  <ol
    className="l-days"
    tabIndex={torn ? undefined : 0}
    aria-label={t.rules.edge.title}
    data-torn={torn || undefined}
  >
    {t.rules.edge.days.map((day) => (
      <li key={day}>{day}</li>
    ))}
  </ol>
);
const Edge = ({ t }: { t: Words }) => (
  <Rule t={t} rule={t.rules.edge} yes={<Days t={t} />} no={<Days t={t} torn />} />
);

/** The plus of this page is the real one. */
const Corner = ({ t }: { t: Words }) => {
  const f = t.rules.frame;
  const icons = ['ticket', 'idea', 'receipt'] as const;
  return (
    <Dock
      add={{
        title: f.add,
        items: icons.map((icon, i) => ({ id: icon, icon, label: f.items[i]! })),
        onSelect: () => toast(f.added),
      }}
      labels={{ navigation: t.title, add: f.add, close: f.close, undo: f.undo }}
    />
  );
};

const Frame = ({ t }: { t: Words }) => {
  const f = t.rules.frame;
  const [open, setOpen] = useState(false);
  const dark = usePrefersDark();
  const words = (
    <div>
      <h3 className="t-heading">{t.rules.motion.trips}</h3>
      <p className="t-small">{t.rules.motion.dates}</p>
    </div>
  );
  return (
    <>
      <Rule
        t={t}
        rule={f}
        yes={
          <div className="l-frame">
            <header>
              <Mark />
              <AvatarButton name={f.person} label={f.settings} onClick={() => setOpen(true)} />
            </header>
            {words}
            <span className="l-plus" aria-hidden="true">
              <Icon name="plus" />
            </span>
          </div>
        }
        no={
          <div className="l-frame">
            <header>
              <Mark />
            </header>
            {words}
            <p className="l-tabs" aria-hidden="true">
              <span>{t.rules.motion.trips}</span>
              <span>{f.settings}</span>
            </p>
          </div>
        }
      />
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={f.settings}
        footer={
          <Button variant="primary" onClick={() => setOpen(false)}>
            {f.done}
          </Button>
        }
      >
        <SwitchRow checked={dark} onCheckedChange={(on) => setScheme(on ? 'dark' : 'light')}>
          {f.dark}
        </SwitchRow>
      </Sheet>
    </>
  );
};

const Plainly = ({ t }: { t: Words }) => {
  const rule = t.rules.words;
  return (
    <Rule
      t={t}
      rule={{ ...rule, yes: rule.yesNote, no: rule.noNote }}
      yes={<p className="l-quote">{rule.yes}</p>}
      no={<p className="l-quote">{rule.no}</p>}
    />
  );
};

const sizeClasses = ['t-display', 't-title', 't-heading', 'l-text', 't-small'];
const Type = ({ t }: { t: Words }) => (
  <section className="l-wide l-section">
    <h2 className="t-title">{t.type}</h2>
    <p className="t-lead">{t.typeLead}</p>
    <dl className="l-type">
      {t.sizes.map((size, i) => (
        <div key={size}>
          <dt>
            <b>{size}</b> <span className="t-small">{t.sizeUse[i]}</span>
          </dt>
          <dd className={sizeClasses[i]}>{t.sample}</dd>
        </div>
      ))}
    </dl>
  </section>
);

const Strong = ({ t }: { t: Words }) => {
  const s = t.strong;
  const plain = (text: string) => text.replaceAll('*', '');
  return (
    <section className="l-wide l-section">
      <Headline lit of={s.title} />
      <p className="t-lead">
        <Emphasis of={s.lead} />
      </p>
      <div className="l-pair">
        <figure>
          <Card className="l-show l-strong">
            <Headline as="h3" of={s.lines} />
          </Card>
          <figcaption>
            <Icon name="check" />
            <span>
              <b>{t.yes}</b> {s.yes}
            </span>
          </figcaption>
        </figure>
        <figure data-no="">
          <Card className="l-show l-strong">
            <Headline as="h3" of={s.lines.map(plain)} />
          </Card>
          <figcaption>
            <Icon name="close" />
            <span>
              <b>{t.no}</b> {s.no}
            </span>
          </figcaption>
        </figure>
      </div>
    </section>
  );
};

const Materials = ({ t }: { t: Words }) => (
  <section className="l-wide l-section">
    <h2 className="t-title">{t.materials}</h2>
    <p className="t-lead">{t.materialsLead}</p>
    <ul className="l-materials">
      {(['page', 'ink', 'stone', 'lit'] as const).map((name, i) => (
        <li key={name}>
          <i data-color={name} />
          <b>{t.colors[i]}</b>
          <code>{`--t-${name}`}</code>
        </li>
      ))}
    </ul>
    <Ground />
  </section>
);
