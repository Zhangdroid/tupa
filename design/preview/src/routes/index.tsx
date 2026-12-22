import { createFileRoute, Link } from '@tanstack/react-router';
import {
  AsyncButton,
  type BackdropName,
  Bar,
  Button,
  calm,
  Card,
  Checkbox,
  Chip,
  Dock,
  Droplet,
  HoldButton,
  Icon,
  IconButton,
  Menu,
  Progress,
  RadioGroup,
  SearchField,
  Segmented,
  setScheme,
  Sheet,
  Slider,
  Stage,
  Stepper,
  SwitchRow,
  TextArea,
  TextField,
  toast,
  useField,
  usePrefersDark,
} from '@tupa/controls';
import { type ReactNode, useEffect, useRef, useState } from 'react';
import { useLanguage, useMessages } from '../messages';
import { Notes } from '../notes';

export const Route = createFileRoute('/')({ component: Preview });

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const pages = ['trip', 'kit', 'how'] as const;
type Page = (typeof pages)[number];
const additions = [
  { id: 'flight', icon: 'plane' },
  { id: 'hotel', icon: 'bed' },
  { id: 'place', icon: 'pin' },
  { id: 'cost', icon: 'receipt' },
] as const;
const backdrops: BackdropName[] = ['mist', 'sand', 'lake'];

function Preview() {
  const t = useMessages();
  const [backdrop, setBackdrop] = useState<BackdropName>('mist');
  const [photo, setPhoto] = useState<HTMLCanvasElement | null>(null);
  const [page, setPage] = useCurrentPage();
  return (
    <Stage
      className="page"
      backdrop={backdrop}
      photo={photo}
      dock={
        <Dock
          pages={pages.map((value) => ({ value, label: t.pages[value] }))}
          value={page}
          onValueChange={setPage}
          add={{
            title: t.add.title,
            items: additions.map((item) => ({ ...item, label: t.add[item.id] })),
            onSelect: (id) => {
              const item = additions.find((addition) => addition.id === id);
              if (item) {
                toast(t.add.added(t.add[item.id]), { onUndo: () => toast(t.undone) });
              }
            },
          }}
          labels={{ navigation: t.navigation, add: t.add.button, close: t.close, undo: t.undo }}
        />
      }
    >
      <Trip>
        <BackdropPicker
          chosen={photo ? null : backdrop}
          onChoose={(name) => {
            setPhoto(null);
            setBackdrop(name);
          }}
          onPhoto={setPhoto}
        />
      </Trip>
      <Controls />
      <Notes />
    </Stage>
  );
}

/** The section on screen. Choosing one scrolls to it. */
const useCurrentPage = () => {
  const [page, setPage] = useState<Page>('trip');
  const ignoreScrollUntil = useRef(0);
  useEffect(() => {
    const onScroll = () => {
      if (performance.now() < ignoreScrollUntil.current) return;
      const middle = innerHeight * 0.45;
      const passed = pages.filter((value) => {
        const section = document.getElementById(value);
        return section && section.getBoundingClientRect().top < middle;
      });
      setPage(passed.at(-1) ?? 'trip');
    };
    addEventListener('scroll', onScroll, { passive: true });
    return () => removeEventListener('scroll', onScroll);
  }, []);
  const choose = (next: Page) => {
    ignoreScrollUntil.current = performance.now() + 900;
    setPage(next);
    document.getElementById(next)?.scrollIntoView({ behavior: calm() ? 'auto' : 'smooth' });
  };
  return [page, choose] as const;
};

const Trip = ({ children }: { children: ReactNode }) => {
  const t = useMessages();
  const title = useRef<HTMLHeadingElement>(null);
  const [date, setDate] = useState('7');
  const day = t.trip.days.find((item) => item.date === date);
  return (
    <section className="hero" id="trip">
      <div className="topbar">
        <strong>Tupa</strong>
        {children}
      </div>
      <div className="title">
        <h1 ref={title}>{t.trip.title}</h1>
        <p>{t.trip.dates}</p>
      </div>
      <Droplet target={title} aria-label={t.trip.droplet} />
      <div className="days">
        <div className="now" key={date}>
          <b>{day?.place}</b>
          <span>{day?.note}</span>
        </div>
        <Segmented
          id="days"
          size="large"
          surface="bar"
          aria-label={t.trip.chooseDay}
          value={date}
          onValueChange={setDate}
          items={t.trip.days.map((item) => ({
            value: item.date,
            label: (
              <>
                <small>{item.weekday}</small>
                <span className="t-num">{item.date}</span>
              </>
            ),
          }))}
        />
      </div>
    </section>
  );
};

const MAX_PHOTO = 2400;
const readPhoto = async (file: File) => {
  const bitmap = await createImageBitmap(file);
  const ratio = Math.min(1, MAX_PHOTO / Math.max(bitmap.width, bitmap.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(bitmap.width * ratio);
  canvas.height = Math.round(bitmap.height * ratio);
  canvas.getContext('2d')?.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  return canvas;
};

const BackdropPicker = ({
  chosen,
  onChoose,
  onPhoto,
}: {
  chosen: BackdropName | null;
  onChoose: (name: BackdropName) => void;
  onPhoto: (photo: HTMLCanvasElement) => void;
}) => {
  const t = useMessages();
  const chinese = useLanguage() === 'zh-Hans';
  const dark = usePrefersDark();
  return (
    <Bar className="bgs" role="group" aria-label={t.backdrop.label}>
      {backdrops.map((name) => (
        <button
          key={name}
          type="button"
          data-bg={name}
          aria-label={t.backdrop.choose(t.backdrop[name])}
          aria-pressed={name === chosen}
          onClick={() => onChoose(name)}
        />
      ))}
      <label className="ph" title={t.backdrop.photoHint}>
        <Icon name="photo" />
        <input
          type="file"
          accept="image/*"
          aria-label={t.backdrop.photo}
          onChange={({ target }) => {
            const file = target.files?.[0];
            if (file) readPhoto(file).then(onPhoto, () => toast(t.backdrop.photoFailed));
            target.value = '';
          }}
        />
      </label>
      <button
        type="button"
        aria-label={t.backdrop.scheme}
        onClick={() => setScheme(dark ? 'light' : 'dark')}
      >
        <Icon name={dark ? 'sun' : 'moon'} />
      </button>
      <Link
        id="lang"
        to="/"
        search={chinese ? {} : { lang: 'zh-Hans' }}
        replace
        resetScroll={false}
        aria-label={t.otherLanguage}
      >
        {chinese ? 'EN' : '中文'}
      </Link>
    </Bar>
  );
};

const Controls = () => {
  const t = useMessages();
  return (
    <section className="grid" id="kit" aria-label={t.pages.kit}>
      <Card className="w4 full">
        <h2>{t.buttons.heading}</h2>
        <div className="row">
          <Button variant="primary" onClick={() => toast(t.buttons.created)}>
            {t.buttons.create}
          </Button>
          <Button onClick={() => toast(t.buttons.copied)}>{t.buttons.copy}</Button>
          <Button variant="ghost" onClick={() => toast(t.buttons.skipped)}>
            {t.buttons.skip}
          </Button>
          <IconButton
            icon="share"
            label={t.buttons.share}
            onClick={() => toast(t.buttons.shared)}
          />
          <Button disabled>{t.buttons.disabled}</Button>
        </div>
        <div className="row push">
          <AsyncButton
            id="save"
            variant="primary"
            action={() => wait(1300)}
            busy={t.buttons.saving}
            done={t.buttons.saved}
          >
            {t.buttons.save}
          </AsyncButton>
          <HoldButton
            id="hold"
            onConfirm={() => toast(t.buttons.removed, { onUndo: () => toast(t.undone) })}
          >
            {t.buttons.remove}
          </HoldButton>
          <span className="hint">{t.buttons.hint}</span>
        </div>
      </Card>
      <Card>
        <h2>{t.switches.heading}</h2>
        <div>
          <SwitchRow defaultChecked>{t.switches.offline}</SwitchRow>
          <SwitchRow>{t.switches.share}</SwitchRow>
          <SwitchRow defaultChecked>{t.switches.alerts}</SwitchRow>
        </div>
      </Card>
      <Amounts />
      <Card className="w3">
        <h2>{t.choices.heading}</h2>
        <Segmented
          id="seg2"
          aria-label={t.choices.view}
          items={[
            { value: 'plan', label: t.choices.plan },
            { value: 'ideas', label: t.choices.ideas },
            { value: 'costs', label: t.choices.costs },
          ]}
        />
        <div className="row" id="chips">
          <Chip defaultPressed>{t.choices.food}</Chip>
          <Chip defaultPressed>{t.choices.temples}</Chip>
          <Chip>{t.choices.hiking}</Chip>
          <Chip>{t.choices.shopping}</Chip>
        </div>
        <span className="hint push">{t.choices.hint}</span>
      </Card>
      <Fields />
      <Card className="w3">
        <h2>{t.search.heading}</h2>
        <SearchField
          id="search"
          label={t.search.label}
          clearLabel={t.search.clear}
          defaultValue={t.search.value}
        />
        <Menu
          id="sort"
          aria-label={t.search.sort}
          items={[
            { value: 'time', label: t.search.time, icon: 'clock' },
            { value: 'distance', label: t.search.distance, icon: 'pin' },
            { value: 'saved', label: t.search.saved, icon: 'star' },
          ]}
        />
        <span className="hint push">{t.search.hint}</span>
      </Card>
      <Card>
        <h2>{t.checks.heading}</h2>
        <div id="todo">
          <Checkbox strike defaultChecked>
            {t.checks.passport}
          </Checkbox>
          <Checkbox strike>{t.checks.adapter}</Checkbox>
          <Checkbox strike>{t.checks.umbrella}</Checkbox>
        </div>
      </Card>
      <Card>
        <h2>{t.transport.heading}</h2>
        <RadioGroup
          id="rad"
          aria-label={t.transport.label}
          defaultValue="public"
          items={[
            { value: 'public', label: t.transport.public },
            { value: 'car', label: t.transport.car },
            { value: 'walk', label: t.transport.walk },
          ]}
        />
      </Card>
      <Loading />
      <Overlays />
    </section>
  );
};

const Amounts = () => {
  const t = useMessages();
  const [budget, setBudget] = useState(800);
  return (
    <Card className="w3">
      <h2>{t.amounts.heading}</h2>
      <div id="budget">
        <div className="t-row">
          <span>{t.amounts.budget}</span>
          <span className="t-value t-num" id="bud">
            {t.amounts.money(budget)}
          </span>
        </div>
        <Slider
          aria-label={t.amounts.budget}
          max={2000}
          step={50}
          value={budget}
          onValueChange={setBudget}
          format={t.amounts.spoken}
        />
      </div>
      <div className="t-row push" id="people">
        <span>{t.amounts.travelers}</span>
        <Stepper
          defaultValue={2}
          min={1}
          max={12}
          labels={{ value: t.amounts.travelers, less: t.less, more: t.more }}
        />
      </div>
    </Card>
  );
};

const Fields = () => {
  const t = useMessages();
  const mail = useField('lin@example', (value) =>
    /^\S+@\S+\.\S+$/.test(value) ? null : t.fields.mailError,
  );
  return (
    <Card className="w3">
      <h2>{t.fields.heading}</h2>
      <TextField label={t.fields.name} example={t.fields.nameExample} autoComplete="off" />
      <TextField id="fMail" type="email" label={t.fields.mail} autoComplete="off" {...mail.props} />
      <div className="row push">
        <Button
          id="invite"
          onClick={() => {
            if (mail.check()) toast(t.fields.invited);
          }}
        >
          {t.fields.invite}
        </Button>
        <span className="hint">{t.fields.hint}</span>
      </div>
    </Card>
  );
};

const Loading = () => {
  const t = useMessages();
  const [progress, setProgress] = useState(1);
  const [loading, setLoading] = useState(false);
  const latest = useRef(0);
  const reload = async () => {
    const id = ++latest.current;
    setLoading(true);
    setProgress(0);
    for (const value of [0.2, 0.46, 0.8, 1]) {
      await wait(value === 0.2 ? 100 : 420);
      if (id !== latest.current) return;
      setProgress(value);
    }
    await wait(340);
    if (id === latest.current) setLoading(false);
  };
  return (
    <Card>
      <h2>{t.loading.heading}</h2>
      <div className="fl" id="fl" data-off={loading ? '' : undefined}>
        <b className="t-num">{t.loading.flight}</b>
        <span className="hint">{t.loading.route}</span>
      </div>
      <Progress aria-label={t.loading.progress} value={progress} />
      <div className="row push">
        <Button id="reload" onClick={() => void reload()}>
          {t.loading.reload}
        </Button>
      </div>
    </Card>
  );
};

const Overlays = () => {
  const t = useMessages();
  const [sharing, setSharing] = useState(false);
  const [editing, setEditing] = useState(false);
  const message = useRef(0);
  return (
    <Card className="full all">
      <h2>{t.overlays.heading}</h2>
      <div className="row">
        <Button id="oSheet" onClick={() => setSharing(true)}>
          {t.overlays.openSheet}
        </Button>
        <Button id="oForm" onClick={() => setEditing(true)}>
          {t.overlays.openForm}
        </Button>
        <Button
          id="oToast"
          onClick={() => {
            toast(t.overlays.messages[message.current++ % t.overlays.messages.length] ?? '', {
              onUndo: () => toast(t.undone),
            });
          }}
        >
          {t.overlays.showMessage}
        </Button>
        <span className="hint">{t.overlays.hint}</span>
      </div>
      <Sheet
        id="sheet"
        open={sharing}
        onOpenChange={setSharing}
        title={t.overlays.sharing}
        footer={
          <Button variant="primary" onClick={() => setSharing(false)}>
            {t.overlays.done}
          </Button>
        }
      >
        <SwitchRow defaultChecked>{t.overlays.canEdit}</SwitchRow>
        <SwitchRow>{t.overlays.showCosts}</SwitchRow>
      </Sheet>
      <FlightSheet open={editing} onOpenChange={setEditing} />
    </Card>
  );
};

const FlightSheet = ({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const t = useMessages();
  const flight = useField('', (value) => (value.trim() ? null : t.flight.numberError));
  return (
    <Sheet
      id="form"
      open={open}
      onOpenChange={onOpenChange}
      title={t.flight.title}
      footer={
        <Button
          variant="primary"
          onClick={() => {
            if (flight.check()) onOpenChange(false);
          }}
        >
          {t.flight.submit}
        </Button>
      }
    >
      <div className="form">
        <TextField label={t.flight.number} example={t.flight.numberExample} {...flight.props} />
        <TextField label={t.flight.date} type="date" defaultValue="2027-04-05" />
        <TextField label={t.flight.time} type="time" defaultValue="10:05" />
        <Segmented
          aria-label={t.flight.cabin}
          items={[
            { value: 'economy', label: t.flight.economy },
            { value: 'business', label: t.flight.business },
          ]}
        />
        <div className="t-row">
          <span>{t.flight.passengers}</span>
          <Stepper
            defaultValue={3}
            min={1}
            max={9}
            labels={{ value: t.flight.passengers, less: t.less, more: t.more }}
          />
        </div>
        <Menu
          id="seat"
          aria-label={t.flight.seat}
          items={[
            { value: 'any', label: t.flight.anySeat },
            { value: 'window', label: t.flight.window },
            { value: 'aisle', label: t.flight.aisle },
          ]}
        />
        <SwitchRow defaultChecked>{t.flight.alerts}</SwitchRow>
        <SwitchRow>{t.flight.sync}</SwitchRow>
        <TextArea label={t.flight.notes} example={t.flight.notesExample} />
      </div>
    </Sheet>
  );
};
