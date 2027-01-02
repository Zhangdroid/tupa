import { LoadFailure } from '@tupa/app-web/feedback';
import { connectionsOf, CopyOfAll, useAccount, useRegion } from '@tupa/account/react';
import { useAssistant } from '@tupa/assistant';
import { AsyncButton, Button, Icon, type IconName, Sheet, Slider } from '@tupa/controls';
import { numberFormat } from '@tupa/schemas/formats';
import type { ServerServiceId, ServerStatus } from '@tupa/schemas/server-status';
import { Link } from '@tanstack/react-router';
import { useEffect, useState } from 'react';
import { useWords } from '../../core/data/words';
import { useMessages } from '../../core/messages';
import { useLanguage } from '../../core/preferences';
import { Problems, type ProblemsProps } from './problems';
import { costOf, roomOf, stepFor } from '../../core/server/room';
import { Copies } from '../data/copies';
import { Recovery, useRecovery } from './recovery';
import './server.css';

const icons: Record<ServerServiceId, IconName> = {
  photos: 'photo',
  places: 'pin',
  weather: 'weather',
  landmarks: 'arch',
  rates: 'coin',
  flights: 'plane',
  pages: 'receipt',
  model: 'chip',
  assistants: 'talk',
};
/** What a photo of a phone takes, about. */
const PHOTO = 3e6;

/** How the server is doing. Without a status it did not answer. */
export function ServerPage({
  status,
  onRefresh,
  ...problems
}: ProblemsProps & {
  status: ServerStatus | undefined;
  onRefresh: () => Promise<unknown>;
}) {
  const text = useMessages().server;
  const { text: words } = useWords([]);
  const [retrying, setRetrying] = useState(false);
  return (
    <div className="ths">
      {status ? (
        <Details status={status} onRefresh={onRefresh} {...problems} />
      ) : (
        <div data-page>
          <LoadFailure
            heading="h1"
            title={text.unreachable}
            detail={text.retry}
            action={text.again}
            busy={retrying}
            loading={words.loading}
            retry={() => {
              setRetrying(true);
              // The status hook owns the error and clears it only after a successful read.
              void onRefresh()
                .catch(() => {})
                .finally(() => setRetrying(false));
            }}
          />
        </div>
      )}
    </div>
  );
}

const Again = ({ onRefresh }: { onRefresh: () => Promise<unknown> }) => {
  const { again } = useMessages().server;
  return (
    <AsyncButton variant="primary" action={onRefresh} busy={again} done={again}>
      {again}
    </AsyncButton>
  );
};

const Details = ({
  status,
  onRefresh,
  ...problems
}: ProblemsProps & {
  status: ServerStatus;
  onRefresh: () => Promise<unknown>;
}) => {
  const text = useMessages().server;
  const words = useWords([]);
  const bytes = (size: number) => words.bytes(size);
  const region = useRegion(useLanguage());
  const count = (value: number) => numberFormat(region, {}).format(value);
  const recovery = useRecovery();
  const jobs = recovery.jobs;
  const alert =
    jobs &&
    (['stale', 'unreadable', 'failed'].includes(jobs.backup.state)
      ? 'backup'
      : ['stale', 'unreadable', 'failed'].includes(jobs.drill.state)
        ? 'drill'
        : jobs.backup.state === 'unknown'
          ? 'backup'
          : jobs.drill.state === 'unknown'
            ? 'drill'
            : undefined);
  const [photos, setPhotos] = useState(0);
  const { issues, account } = status;
  const issue = issues[0];
  const away = issues.includes('files_unavailable');
  const room = roomOf(status);
  const fits = Math.floor(room / PHOTO);
  const step = stepFor(fits);
  const most = Math.floor(fits / step) * step;
  const cost = costOf(status);
  // Someone may erase or add files on another device meanwhile.
  const added = Math.min(photos, most);
  const after = (value: number) => text.after(bytes(Math.max(0, room - value * PHOTO)));
  return (
    <>
      <div className="ths-top">
        <header className="ths-head" data-page>
          {away ? (
            <h1 className="t-title">{text.issues.files_unavailable.title}</h1>
          ) : (
            <h1 className="ths-room">
              <span>
                {text.left(
                  issue
                    ? text.issues[issue].title
                    : problems.problems.length
                      ? text.problems.line
                      : text.fine,
                )}
              </span>{' '}
              <strong>
                {bytes(room)
                  .split(/([\d.,\u202f]+)/)
                  .map((part, i) => (i % 2 ? part : part && <em key={i}>{part}</em>))}
              </strong>
            </h1>
          )}
          {issues.map((name) => (
            <div key={name} className="ths-issue">
              {name !== issue && <h2 className="t-heading">{text.issues[name].title}</h2>}
              <p>{text.issues[name].advice}</p>
            </div>
          ))}
          {away && <Again onRefresh={onRefresh} />}
          {cost && !away && (
            <p className="ths-cost">{text[cost](bytes(status.files.included ?? 0))}</p>
          )}
          <div className="ths-actions">
            {jobs && alert && (
              <a href="#ths-recovery" className="ths-link">
                <span>{text.recovery[alert]}</span>
                <span>{text.recovery[jobs[alert].state]}</span>
                <Icon name="right" />
              </a>
            )}
            {(issue === 'account_low' || issue === 'disk_low') && (
              <Link to="/data" search={{ by: 'size' }} className="ths-link">
                {text.openData}
                <Icon name="right" />
              </Link>
            )}
            {!issue && account.used > 0 && (
              <Link to="/data" search={{ by: 'size' }} className="ths-link">
                {words.text.largest}
                <Icon name="right" />
              </Link>
            )}
          </div>
        </header>
        {!away && most > 0 && (
          <div className="ths-try" data-page>
            <div>
              <strong>{added ? text.more(count(added)) : text.fits(count(fits))}</strong>
              <span>{added ? after(added) : text.each(bytes(PHOTO))}</span>
            </div>
            <Slider
              aria-label={text.photosMore}
              value={added}
              max={most}
              step={step}
              onValueChange={setPhotos}
              format={(value) =>
                value ? `${text.more(count(value))}, ${after(value)}` : text.fits(count(fits))
              }
            />
            <div className="ths-limits" aria-hidden="true">
              <span>{count(0)}</span>
              <span>{text.photosMore}</span>
              <span>{count(most)}</span>
            </div>
          </div>
        )}
      </div>
      <Problems {...problems} />
      <Recovery {...recovery} />
      <Copies words={words} />
      <Services services={status.services} />
      <Numbers status={status} />
    </>
  );
};

/** The names of the assistants that this person let in. */
const useConnected = () => {
  const { account } = useAccount();
  const [names, setNames] = useState<string[]>([]);
  useEffect(() => {
    let current = true;
    account?.client.authorizations().then(
      (value) => current && setNames(connectionsOf(value).map(({ name }) => name)),
      // The line then says that one can be connected, which is true as well.
      () => {},
    );
    return () => {
      current = false;
    };
  }, [account]);
  return names;
};

/** Who provides what, readable without a tap. What is missing comes last. */
const Services = ({ services }: Pick<ServerStatus, 'services'>) => {
  const all = useMessages();
  const text = all.server;
  const [chosen, setChosen] = useState<ServerServiceId>();
  const [open, setOpen] = useState(false);
  const connected = useConnected();
  const assistants = connected.length ? connected.join(', ') : text.canConnect;
  const prompt = chosen && text.ask(text.services[chosen], location.origin);
  // Whoever brought a model of their own needs none from the server.
  const own = useAssistant()?.ownModel;
  const shown = services.map((one) =>
    one.id === 'model' && !one.on && own ? { ...one, on: true, name: own } : one,
  );
  return (
    <section className="ths-services" aria-labelledby="ths-services" data-page>
      <h2 className="t-heading" id="ths-services">
        {text.connected}
      </h2>
      <ul>
        {shown
          .toSorted((a, b) => Number(b.on) - Number(a.on))
          .map(({ id, name, on }) => (
            <li key={id} data-on={on ? '' : undefined}>
              <Icon name={icons[id]} />
              <strong>{text.services[id]}</strong>
              <small>{text.about[id]}</small>
              {on ? (
                // A model is named with its maker and path.
                <b>{id === 'assistants' ? assistants : name?.split('/').at(-1)}</b>
              ) : (
                <Button
                  aria-label={text.setUpTitle(text.services[id])}
                  onClick={() => {
                    setChosen(id);
                    setOpen(true);
                  }}
                >
                  {text.setUp}
                </Button>
              )}
            </li>
          ))}
      </ul>
      <Sheet
        open={open}
        onOpenChange={setOpen}
        title={chosen ? text.setUpTitle(text.services[chosen]) : ''}
      >
        {prompt && (
          <div className="th-steps">
            <p>{text.setUpHow}</p>
            <blockquote>{prompt}</blockquote>
            <AsyncButton
              variant="primary"
              action={() => navigator.clipboard.writeText(prompt)}
              busy={all.copy}
              done={all.copied}
            >
              {all.copy}
            </AsyncButton>
          </div>
        )}
      </Sheet>
    </section>
  );
};

const Numbers = ({ status }: { status: ServerStatus }) => {
  const text = useMessages().server;
  const words = useWords([]);
  const bytes = (size: number) => words.bytes(size);
  const { place, records, files, disk, account } = status;
  const kept = (size: number, name: string | null, included: number | null) => (
    <dd>
      {name ? text.keptIn(bytes(size), name) : bytes(size)}
      {included !== null && <small>{text.included(bytes(included))}</small>}
    </dd>
  );
  return (
    <section className="ths-numbers" aria-labelledby="ths-numbers" data-page>
      <h2 className="t-heading" id="ths-numbers">
        {text.numbers}
      </h2>
      <dl>
        <div>
          <dt>{text.runs}</dt>
          <dd>{place in text.places ? text.places[place as keyof typeof text.places] : place}</dd>
        </div>
        <div>
          <dt>{text.yourFiles}</dt>
          <dd>{text.used(bytes(account.used), bytes(account.quota))}</dd>
        </div>
        <div>
          <dt>{text.allFiles}</dt>
          {kept(files.bytes, files.name, files.included)}
        </div>
        {records.bytes !== null && (
          <div>
            <dt>{text.records}</dt>
            {kept(records.bytes, records.name, records.included)}
          </div>
        )}
        {disk && (
          <div>
            <dt>{text.disk}</dt>
            <dd>{text.free(bytes(disk.free), bytes(disk.total))}</dd>
          </div>
        )}
      </dl>
      <CopyOfAll />
    </section>
  );
};
