import {
  Button,
  Card,
  Ground,
  Icon,
  type IconName,
  Niche,
  Segmented,
  setScheme,
  Stage,
  TextField,
  Trail,
  usePrefersDark,
} from '@tupa/controls';
import { palettes, Scene } from '@tupa/scenes';
import { type ReactNode, useState } from 'react';
import mark from '../../../brand/tupa.svg';
import markDark from '../../../brand/tupa-dark.svg';
import before from './setup-before.webp';
import type { Words } from './words';

/** Every rule of design/language.md as something to look at. Change the rule and this page together. */
export const LanguagePage = ({ t, controls }: { t: Words; controls?: ReactNode }) => (
  <Stage className="l-page">
    <Top controls={controls} />
    <Opening t={t} />
    <Setup t={t} />
    <Light t={t} />
    <Standing t={t} />
    <Lines t={t} />
    <Picture t={t} />
    <Moving t={t} />
    <Plainly t={t} />
    <Type t={t} />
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
